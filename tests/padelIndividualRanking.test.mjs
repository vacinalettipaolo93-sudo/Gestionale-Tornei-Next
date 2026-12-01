import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const repoRoot = process.cwd();
const tempDir = mkdtempSync(path.join(os.tmpdir(), 'padel-individual-ranking-'));

execFileSync('npx', [
  'tsc',
  '--outDir', tempDir,
  '--module', 'ESNext',
  '--target', 'ES2022',
  '--moduleResolution', 'bundler',
  '--allowJs',
  '--skipLibCheck',
  '--lib', 'ES2022,DOM,DOM.Iterable',
  'types.ts',
  'utils/summerRanking.ts',
  'utils/padelIndividualRanking.ts',
], { cwd: repoRoot, stdio: 'pipe' });

for (const relativePath of ['utils/summerRanking.js', 'utils/padelIndividualRanking.js']) {
  const absolutePath = path.join(tempDir, relativePath);
  const source = readFileSync(absolutePath, 'utf8').replaceAll("'../types'", "'../types.js'").replaceAll("'./summerRanking'", "'./summerRanking.js'");
  writeFileSync(absolutePath, source);
}

const padelModuleUrl = pathToFileURL(path.join(tempDir, 'utils/padelIndividualRanking.js')).href;

const {
  calculatePadelIndividualMatchBreakdowns,
  calculatePadelIndividualRanking,
  createPadelIndividualMasterData,
  getPadelIndividualAutoQualifiedPlayerIds,
  getPadelIndividualPlayerHistory,
  getPadelIndividualVisibleMatches,
  resetPadelIndividualMatchResult,
  normalizePadelIndividualRulesConfig,
} = await import(padelModuleUrl);

const createPlayer = (id, start) => ({
  id,
  name: id.toUpperCase(),
  phone: '',
  avatar: '',
  status: 'confirmed',
  summerRankingStartPoints: start,
});

const createMatch = ({ id = 'match-1', team1, team2, score1, score2, completedAt, monthKey = typeof completedAt === 'string' ? completedAt.slice(0, 7) : undefined }) => ({
  id,
  player1Id: team1[0],
  player2Id: team2[0],
  team1PlayerIds: team1,
  team2PlayerIds: team2,
  score1,
  score2,
  status: 'completed',
  completedAt,
  monthKey,
});

const getPlayerBreakdown = (breakdown, playerId) => breakdown.players.find(player => player.playerId === playerId);

const getParticipationBonusInTimezone = ({ tz, players, matches, playerId = 'a' }) => {
  const output = execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `const { calculatePadelIndividualRanking } = await import(${JSON.stringify(padelModuleUrl)});
       const players = JSON.parse(process.env.TEST_PLAYERS);
       const matches = JSON.parse(process.env.TEST_MATCHES);
       const ranking = calculatePadelIndividualRanking(players, matches);
       process.stdout.write(String(ranking.find(entry => entry.player.id === process.env.TEST_PLAYER_ID)?.participationBonus ?? 'NaN'));`,
    ],
    {
      cwd: repoRoot,
      env: {
        ...process.env,
        TZ: tz,
        TEST_PLAYERS: JSON.stringify(players),
        TEST_MATCHES: JSON.stringify(matches),
        TEST_PLAYER_ID: playerId,
      },
      stdio: 'pipe',
    },
  ).toString();

  return Number(output);
};

test('balanced band awards +20/-20 to every player on the winning/losing pair', () => {
  const players = ['a', 'b', 'c', 'd'].map(id => createPlayer(id, 1000));
  const breakdown = calculatePadelIndividualMatchBreakdowns(players, [
    createMatch({ team1: ['a', 'b'], team2: ['c', 'd'], score1: 6, score2: 4, completedAt: '2026-01-10T10:00' }),
  ]).get('match-1');

  assert.equal(breakdown.band, 'balanced');
  assert.equal(getPlayerBreakdown(breakdown, 'a').resultPoints, 20);
  assert.equal(getPlayerBreakdown(breakdown, 'c').resultPoints, -20);
});

test('match tabs include all four players and expose other bookings only in the all tab', () => {
  const ownBooking = { ...createMatch({ id: 'own-booking', team1: ['a', 'b'], team2: ['c', 'd'], score1: null, score2: null }), status: 'scheduled', scheduledTime: '2035-02-01T10:00:00Z' };
  const otherBooking = { ...ownBooking, id: 'other-booking', team1PlayerIds: ['e', 'f'], team2PlayerIds: ['g', 'h'], player1Id: 'e', player2Id: 'g' };
  const completed = createMatch({ id: 'completed', team1: ['a', 'b'], team2: ['c', 'd'], score1: 6, score2: 3, completedAt: '2026-01-01T10:00' });
  const singlesMatch = { id: 'singles', player1Id: 'b', player2Id: 'c', score1: 6, score2: 3, status: 'completed' };
  const pending = { ...ownBooking, id: 'pending', status: 'pending' };
  const matches = [ownBooking, otherBooking, completed, singlesMatch, pending];
  for (const id of ['a', 'b', 'c', 'd']) {
    assert.deepEqual(getPadelIndividualVisibleMatches(matches, 'booked', false, id).map(match => match.id), ['own-booking']);
    assert.deepEqual(getPadelIndividualVisibleMatches(matches, 'completed_mine', false, id).map(match => match.id), ['completed']);
  }
  assert.equal(getPadelIndividualVisibleMatches(matches, 'booked', true).length, 2);
  assert.equal(getPadelIndividualVisibleMatches(matches, 'booked', false).length, 0);
  assert.deepEqual(new Set(getPadelIndividualVisibleMatches(matches, 'all', false, 'b').map(match => match.id)), new Set(['own-booking', 'other-booking', 'completed', 'pending']));
});

test('removing a padel result keeps all four players and any existing booking without counting points', () => {
  const players = ['a', 'b', 'c', 'd'].map(id => createPlayer(id, 1000));
  const completed = createMatch({ team1: ['a', 'b'], team2: ['c', 'd'], score1: 6, score2: 4, completedAt: '2026-01-10T10:00' });
  for (const metadata of [{}, { scheduledTime: '2026-01-10T09:00:00Z', location: 'Paitone Arena', field: 'Campo 1' }, { slotId: 'legacy-slot' }]) {
    const original = { ...completed, ...metadata };
    const reset = resetPadelIndividualMatchResult(original);
    assert.equal(reset.status, metadata.scheduledTime || metadata.slotId ? 'scheduled' : 'pending');
    assert.deepEqual(reset.team1PlayerIds, ['a', 'b']);
    assert.deepEqual(reset.team2PlayerIds, ['c', 'd']);
    assert.equal(reset.score1, null);
    assert.equal(reset.score2, null);
    assert.equal(reset.completedAt, undefined);
    assert.equal(reset.monthKey, undefined);
    for (const [key, value] of Object.entries(metadata)) assert.equal(reset[key], value);
    assert.equal(original.score1, 6);
    const ranking = calculatePadelIndividualRanking(players, [reset]);
    assert.ok(ranking.every(entry => entry.matchesPlayed === 0 && entry.points === 1000));
    assert.equal(getPadelIndividualVisibleMatches([reset], 'all', false, 'b').length, 1);
  }
});

test('player profile progression follows ranking order and includes partner and opponent points', () => {
  const players = ['a', 'b', 'c', 'd'].map(id => createPlayer(id, 1000));
  const matches = [
    createMatch({ id: 'later', team1: ['c', 'b'], team2: ['a', 'd'], score1: 4, score2: 6, completedAt: '2026-01-02T10:00' }),
    createMatch({ id: 'first-b', team1: ['a', 'b'], team2: ['c', 'd'], score1: 6, score2: 4, completedAt: '2026-01-01T10:00' }),
    createMatch({ id: 'first-a', team1: ['a', 'c'], team2: ['b', 'd'], score1: 6, score2: 4, completedAt: '2026-01-01T10:00' }),
    { ...createMatch({ id: 'booking', team1: ['a', 'b'], team2: ['c', 'd'], score1: null, score2: null }), status: 'scheduled', scheduledTime: '2035-01-01T10:00' },
  ];
  const breakdowns = calculatePadelIndividualMatchBreakdowns(players, matches);
  const ranking = calculatePadelIndividualRanking(players, matches);
  for (const player of players) {
    const history = getPadelIndividualPlayerHistory(matches, breakdowns, player.id, 1000);
    assert.deepEqual(history.map(item => item.match.id), ['first-a', 'first-b', 'later']);
    assert.equal(history[0].pointsBefore, 1000);
    assert.equal(history.at(-1).pointsAfter, ranking.find(entry => entry.player.id === player.id).points);
    assert.ok(history.every(item => item.pointsAfter - item.pointsBefore === item.breakdown.totalPoints));
  }
  const history = getPadelIndividualPlayerHistory(matches, breakdowns, 'b', 1000);
  assert.equal(history[0].breakdown.partnerId, 'd');
  assert.equal(history[0].breakdown.outcome, 'loss');
  assert.equal(history[1].breakdown.partnerId, 'a');
  assert.deepEqual(getPadelIndividualPlayerHistory(matches, breakdowns, 'absent', 500), []);
});

test('medium-difference favorite win and underdog loss follow the requested values', () => {
  const players = [createPlayer('a', 1100), createPlayer('b', 1050), createPlayer('c', 1000), createPlayer('d', 1000)];
  const breakdown = calculatePadelIndividualMatchBreakdowns(players, [
    createMatch({ team1: ['a', 'b'], team2: ['c', 'd'], score1: 6, score2: 3, completedAt: '2026-01-11T10:00' }),
  ]).get('match-1');

  assert.equal(breakdown.band, 'medium');
  assert.equal(getPlayerBreakdown(breakdown, 'a').resultPoints, 15);
  assert.equal(getPlayerBreakdown(breakdown, 'c').resultPoints, -15);
});

test('medium-difference underdog win and favorite loss follow the requested values', () => {
  const players = [createPlayer('a', 1100), createPlayer('b', 1050), createPlayer('c', 1000), createPlayer('d', 1000)];
  const breakdown = calculatePadelIndividualMatchBreakdowns(players, [
    createMatch({ team1: ['a', 'b'], team2: ['c', 'd'], score1: 3, score2: 6, completedAt: '2026-01-12T10:00' }),
  ]).get('match-1');

  assert.equal(breakdown.band, 'medium');
  assert.equal(getPlayerBreakdown(breakdown, 'c').resultPoints, 25);
  assert.equal(getPlayerBreakdown(breakdown, 'a').resultPoints, -25);
});

test('high-difference underdog loss keeps the requested positive +10', () => {
  const players = [createPlayer('a', 1400), createPlayer('b', 1200), createPlayer('c', 900), createPlayer('d', 800)];
  const breakdown = calculatePadelIndividualMatchBreakdowns(players, [
    createMatch({ team1: ['a', 'b'], team2: ['c', 'd'], score1: 6, score2: 1, completedAt: '2026-01-13T10:00' }),
  ]).get('match-1');

  assert.equal(breakdown.band, 'high');
  assert.equal(getPlayerBreakdown(breakdown, 'a').resultPoints, 10);
  assert.equal(getPlayerBreakdown(breakdown, 'c').resultPoints, 10);
});

test('monthly participation bonus uses stable calendar months and caps at +20 per month', () => {
  const players = ['a', 'b', 'c', 'd'].map(id => createPlayer(id, 1000));
  const ranking = calculatePadelIndividualRanking(players, [
    createMatch({ id: 'm1', team1: ['a', 'b'], team2: ['c', 'd'], score1: 6, score2: 4, completedAt: '2026-02-01T10:00' }),
    createMatch({ id: 'm2', team1: ['a', 'b'], team2: ['c', 'd'], score1: 6, score2: 4, completedAt: '2026-02-10T10:00' }),
    createMatch({ id: 'm3', team1: ['a', 'b'], team2: ['c', 'd'], score1: 6, score2: 4, completedAt: '2026-02-20T10:00' }),
    createMatch({ id: 'm4', team1: ['a', 'b'], team2: ['c', 'd'], score1: 6, score2: 4, completedAt: '2026-02-28T23:30' }),
    createMatch({ id: 'm5', team1: ['a', 'b'], team2: ['c', 'd'], score1: 6, score2: 4, completedAt: '2026-03-01T00:15' }),
  ]);

  assert.equal(ranking.find(entry => entry.player.id === 'a').participationBonus, 25);
  assert.equal(ranking.find(entry => entry.player.id === 'c').participationBonus, 25);
});

test('monthly participation bonus stays deterministic across different runtime timezones', () => {
  const players = ['a', 'b', 'c', 'd'].map(id => createPlayer(id, 1000));
  const matches = [
    createMatch({ id: 'm1', team1: ['a', 'b'], team2: ['c', 'd'], score1: 6, score2: 4, completedAt: '2026-02-01T10:00' }),
    createMatch({ id: 'm2', team1: ['a', 'b'], team2: ['c', 'd'], score1: 6, score2: 4, completedAt: '2026-02-10T10:00' }),
    createMatch({ id: 'm3', team1: ['a', 'b'], team2: ['c', 'd'], score1: 6, score2: 4, completedAt: '2026-02-20T10:00' }),
    createMatch({ id: 'm4', team1: ['a', 'b'], team2: ['c', 'd'], score1: 6, score2: 4, completedAt: '2026-02-28T23:30' }),
    createMatch({ id: 'm5', team1: ['a', 'b'], team2: ['c', 'd'], score1: 6, score2: 4, completedAt: '2026-03-01T00:15' }),
  ];
  const bonusUtc = getParticipationBonusInTimezone({ tz: 'UTC', players, matches });
  const bonusRome = getParticipationBonusInTimezone({ tz: 'Europe/Rome', players, matches });

  assert.equal(bonusUtc, 25);
  assert.equal(bonusRome, 25);
});

test('won-games bonus is capped at +5 per player and per match', () => {
  const players = ['a', 'b', 'c', 'd'].map(id => createPlayer(id, 1000));
  const ranking = calculatePadelIndividualRanking(players, [
    createMatch({ team1: ['a', 'b'], team2: ['c', 'd'], score1: 7, score2: 6, completedAt: '2026-03-10T10:00' }),
  ]);

  assert.equal(ranking.find(entry => entry.player.id === 'a').wonGamesBonus, 5);
  assert.equal(ranking.find(entry => entry.player.id === 'c').wonGamesBonus, 5);
});

test('custom diff bands and points are consumed instead of hard-coded defaults', () => {
  const players = [createPlayer('a', 1100), createPlayer('b', 1050), createPlayer('c', 1000), createPlayer('d', 1000)];
  const config = normalizePadelIndividualRulesConfig({
    diffBandLowMax: 150,
    diffBandMediumMax: 249,
    favoriteWinLow: 12,
    favoriteLossLow: -12,
    underdogWinLow: 18,
    underdogLossLow: -8,
  });
  const breakdown = calculatePadelIndividualMatchBreakdowns(players, [
    createMatch({ team1: ['a', 'b'], team2: ['c', 'd'], score1: 6, score2: 4, completedAt: '2026-03-11T10:00' }),
  ], config).get('match-1');

  assert.equal(breakdown.band, 'balanced');
  assert.equal(getPlayerBreakdown(breakdown, 'a').resultPoints, 12);
  assert.equal(getPlayerBreakdown(breakdown, 'c').resultPoints, -8);
});

test('custom participation and won-games caps are applied deterministically', () => {
  const players = ['a', 'b', 'c', 'd'].map(id => createPlayer(id, 1000));
  const config = normalizePadelIndividualRulesConfig({
    participationBase: 7,
    participationMonthlyCap: 14,
    wonGamesMultiplier: 2,
    wonGamesCap: 8,
  });
  const ranking = calculatePadelIndividualRanking(players, [
    createMatch({ id: 'm1', team1: ['a', 'b'], team2: ['c', 'd'], score1: 6, score2: 4, completedAt: '2026-03-01T10:00' }),
    createMatch({ id: 'm2', team1: ['a', 'b'], team2: ['c', 'd'], score1: 6, score2: 3, completedAt: '2026-03-15T10:00' }),
    createMatch({ id: 'm3', team1: ['a', 'b'], team2: ['c', 'd'], score1: 6, score2: 2, completedAt: '2026-03-25T10:00' }),
  ], config);

  assert.equal(ranking.find(entry => entry.player.id === 'a').participationBonus, 14);
  assert.equal(ranking.find(entry => entry.player.id === 'a').wonGamesBonus, 24);
  assert.equal(ranking.find(entry => entry.player.id === 'c').wonGamesBonus, 18);
});

test('custom participation cap never exceeds the configured monthly maximum', () => {
  const players = ['a', 'b', 'c', 'd'].map(id => createPlayer(id, 1000));
  const config = normalizePadelIndividualRulesConfig({
    participationBase: 7,
    participationMonthlyCap: 10,
  });
  const ranking = calculatePadelIndividualRanking(players, [
    createMatch({ id: 'm1', team1: ['a', 'b'], team2: ['c', 'd'], score1: 6, score2: 4, completedAt: '2026-03-01T10:00' }),
    createMatch({ id: 'm2', team1: ['a', 'b'], team2: ['c', 'd'], score1: 6, score2: 3, completedAt: '2026-03-15T10:00' }),
  ], config);

  assert.equal(ranking.find(entry => entry.player.id === 'a').participationBonus, 10);
  assert.equal(ranking.find(entry => entry.player.id === 'c').participationBonus, 10);
});

test('zero caps disable participation and won-games bonus awards', () => {
  const players = ['a', 'b', 'c', 'd'].map(id => createPlayer(id, 1000));
  const config = normalizePadelIndividualRulesConfig({
    participationMonthlyCap: 0,
    wonGamesCap: 0,
  });
  const ranking = calculatePadelIndividualRanking(players, [
    createMatch({ id: 'm1', team1: ['a', 'b'], team2: ['c', 'd'], score1: 6, score2: 4, completedAt: '2026-03-01T10:00' }),
  ], config);

  assert.equal(ranking.find(entry => entry.player.id === 'a').participationBonus, 0);
  assert.equal(ranking.find(entry => entry.player.id === 'a').wonGamesBonus, 0);
  assert.equal(ranking.find(entry => entry.player.id === 'c').participationBonus, 0);
  assert.equal(ranking.find(entry => entry.player.id === 'c').wonGamesBonus, 0);
});

test('editing and re-saving a result recalculates from history without duplicating derived points', () => {
  const players = ['a', 'b', 'c', 'd'].map(id => createPlayer(id, 1000));
  const original = calculatePadelIndividualRanking(players, [
    createMatch({ id: 'm1', team1: ['a', 'b'], team2: ['c', 'd'], score1: 6, score2: 4, completedAt: '2026-04-10T10:00' }),
  ]);
  const edited = calculatePadelIndividualRanking(players, [
    createMatch({ id: 'm1', team1: ['a', 'b'], team2: ['c', 'd'], score1: 4, score2: 6, completedAt: '2026-04-10T10:00' }),
  ]);

  assert.equal(original.find(entry => entry.player.id === 'a').matchesPlayed, 1);
  assert.equal(edited.find(entry => entry.player.id === 'a').matchesPlayed, 1);
  assert.equal(edited.find(entry => entry.player.id === 'a').participationBonus, 5);
  assert.notEqual(original.find(entry => entry.player.id === 'a').points, edited.find(entry => entry.player.id === 'a').points);
});

test('social player counts distinct partners across completed matches', () => {
  const players = ['a', 'b', 'c', 'd', 'e', 'f'].map(id => createPlayer(id, 1000));
  const ranking = calculatePadelIndividualRanking(players, [
    createMatch({ id: 'm1', team1: ['a', 'b'], team2: ['c', 'd'], score1: 6, score2: 4, completedAt: '2026-05-01T10:00' }),
    createMatch({ id: 'm2', team1: ['a', 'c'], team2: ['b', 'e'], score1: 6, score2: 3, completedAt: '2026-05-03T10:00' }),
    createMatch({ id: 'm3', team1: ['a', 'f'], team2: ['d', 'e'], score1: 3, score2: 6, completedAt: '2026-05-06T10:00' }),
  ]);

  assert.equal(ranking.find(entry => entry.player.id === 'a').distinctPartners, 3);
});

test('master qualification keeps only the top 16 players with at least 6 matches', () => {
  const rankingEntries = Array.from({ length: 18 }).map((_, index) => ({
    player: createPlayer(`p${index + 1}`, 1000),
    rank: index + 1,
    points: 2000 - index,
    startingPoints: 1000,
    matchesPlayed: index === 16 ? 5 : 6,
    wins: 10,
    losses: 0,
    resultPoints: 50,
    participationBonus: 20,
    wonGamesBonus: 15,
    distinctPartners: 3,
    qualifiedForMaster: false,
    eligibleForMaster: index === 16 ? false : true,
  }));
  const qualifiedIds = getPadelIndividualAutoQualifiedPlayerIds(rankingEntries);

  assert.equal(qualifiedIds.length, 16);
  assert.ok(!qualifiedIds.includes('p17'));
  assert.equal(qualifiedIds[0], 'p1');
  assert.equal(qualifiedIds[15], 'p16');
});

test('custom master settings drive qualification cutoff and minimum matches', () => {
  const rankingEntries = Array.from({ length: 6 }).map((_, index) => ({
    player: createPlayer(`p${index + 1}`, 1000),
    rank: index + 1,
    points: 2000 - index,
    startingPoints: 1000,
    matchesPlayed: index === 3 ? 1 : 2,
    wins: 10,
    losses: 0,
    resultPoints: 50,
    participationBonus: 20,
    wonGamesBonus: 15,
    distinctPartners: 3,
    qualifiedForMaster: false,
    eligibleForMaster: index === 3 ? false : true,
  }));
  const config = normalizePadelIndividualRulesConfig({ masterSize: 4, masterMinMatches: 2 });
  const qualifiedIds = getPadelIndividualAutoQualifiedPlayerIds(rankingEntries, config);

  assert.deepEqual(qualifiedIds, ['p1', 'p2', 'p3', 'p5']);
});

test('custom master size generates a valid reduced master bracket', () => {
  const config = normalizePadelIndividualRulesConfig({ masterSize: 8 });
  const qualifiedPlayerIds = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'];
  const pairs = [
    { id: 'pair-1', player1Id: 'p1', player2Id: 'p2' },
    { id: 'pair-2', player1Id: 'p3', player2Id: 'p4' },
    { id: 'pair-3', player1Id: 'p5', player2Id: 'p6' },
    { id: 'pair-4', player1Id: 'p7', player2Id: 'p8' },
  ];

  const master = createPadelIndividualMasterData(qualifiedPlayerIds, pairs, config);

  assert.equal(master.qualifiedPlayerIds.length, 8);
  assert.equal(master.pairs.length, 4);
  assert.equal(master.bracket.finalId, 'master-final');
  assert.equal(master.matches.length, 3);
  assert.deepEqual(master.matches.slice(0, 2).map(match => [match.player1Id, match.player2Id]), [
    ['pair-1', 'pair-4'],
    ['pair-2', 'pair-3'],
  ]);
});
