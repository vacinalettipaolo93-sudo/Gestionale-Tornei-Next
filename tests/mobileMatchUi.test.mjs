import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const temporary = mkdtempSync(path.join(os.tmpdir(), 'mobile-match-ui-'));
after(() => rmSync(temporary, { recursive: true }));
await build({
  entryPoints: ['components/MatchList.tsx', 'components/PadelIndividualRankingView.tsx', 'components/GroupManagement.tsx', 'components/TournamentTabBar.tsx', 'components/MatchFinder.tsx', 'components/StandingsTable.tsx'], bundle: true, platform: 'node',
  format: 'esm', outdir: temporary, outExtension: { '.js': '.mjs' },
  plugins: [{
    name: 'render-dependencies',
    setup(plugin) {
      const require = createRequire(import.meta.url);
      plugin.onResolve({ filter: /^react$/ }, () => ({ path: 'react', namespace: 'state' }));
      plugin.onLoad({ filter: /.*/, namespace: 'state' }, () => ({
        contents: `import React from ${JSON.stringify(require.resolve('react'))};
          export * from ${JSON.stringify(require.resolve('react'))};
          export default React;
          export const useState = initial => React.useState(initial === 'ranking' ? (globalThis.__padelTestTab ?? 'matches') : initial);`,
      }));
      plugin.onResolve({ filter: /\/react\/index\.js$/ }, args => ({ path: args.path, external: true }));
      plugin.onResolve({ filter: /^react(-dom)?\/|^react-dom$/ }, args => ({ path: require.resolve(args.path), external: true }));
      plugin.onResolve({ filter: /\/useTournamentAvailability$/ }, () => ({ path: 'availability', namespace: 'stub' }));
      plugin.onResolve({ filter: /\/services\/eventDataService$/ }, () => ({ path: 'event-service', namespace: 'event-stub' }));
      plugin.onLoad({ filter: /.*/, namespace: 'event-stub' }, () => ({
        contents: 'export async function saveEventChanges() { throw new Error("Unexpected save during rendering"); }',
      }));
      plugin.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const useTournamentAvailability = () => ({ loading: false, error: null, slotPreferences: [], dateUnavailabilities: [], venuePreferences: [] });' }));
    },
  }],
});
const loadModule = async name => import(pathToFileURL(path.join(temporary, `${name}.mjs`)).href);
const load = async name => (await loadModule(name)).default;
const MatchList = await load('MatchList');
const PadelIndividualRankingView = await load('PadelIndividualRankingView');
const { PadelBookingFields, PadelBookingDateTime, isAllowedPadelBookingTime } = await loadModule('PadelIndividualRankingView');
const GroupManagement = await load('GroupManagement');
const TournamentTabBar = await load('TournamentTabBar');
const { RankingMatchFinder } = await loadModule('MatchFinder');
const StandingsTable = await load('StandingsTable');
const players = ['a', 'b', 'c', 'd'].map(id => ({ id, name: `Player ${id}`, status: 'confirmed', avatar: 'avatar.png', phone: '' }));
const match = (id, p1 = 'a', p2 = 'b', overrides = {}) => ({
  id, player1Id: p1, player2Id: p2, score1: null, score2: null, status: 'pending', ...overrides,
});
const renderMatches = matches => renderToStaticMarkup(React.createElement(MatchList, {
  group: { id: 'g1', matches }, players, isOrganizer: false, loggedInPlayerId: 'a', viewingOwnGroup: false,
  onEditResult() {}, onBookMatch() {}, onPlayerContact() {}, onRescheduleMatch() {}, onCancelBooking() {}, onDeleteResult() {},
}));

test('assigned players and Padel teams have always-visible red-outlined icon-only removal buttons', () => {
  for (const padel of [false, true]) {
    const group = { id: 'g', name: 'Girone A', playerIds: padel ? ['team'] : ['a'], matches: [] };
    const tournament = { id: 't', groups: [group], padelTeams: [{ id: 'team', name: 'Coppia A', player1Id: 'a', player2Id: 'b' }] };
    const html = renderToStaticMarkup(React.createElement(GroupManagement, {
      event: { players, tournaments: [tournament], eventType: padel ? 'tournament_padel' : 'tournament_singolare' },
      tournament, isOrganizer: true, setEvents() {},
    }));
    const button = html.match(/<button[^>]*aria-label="Rimuovi [^"]+ dal girone Girone A"[^>]*>[\s\S]*?<\/button>/)?.[0];
    assert.ok(button);
    assert.match(button, /title="Rimuovi dal girone"/);
    assert.match(button, /h-11 w-11/);
    assert.match(button, /border border-red-500/);
    assert.doesNotMatch(button, />\s*Rimuovi dal girone/);
    assert.doesNotMatch(button, /opacity-0|group-hover/);
    assert.match(button, /type="button"/);
  }
});

test('legacy scheduled matches without slotId stay visible with own booking actions', () => {
  const html = renderMatches([match('legacy', 'a', 'b', { status: 'scheduled', scheduledTime: '2035-06-03T18:00:00Z' })]);
  assert.match(html, /Modifica prenotazione/);
  assert.match(html, /Annulla prenotazione/);
  assert.match(html, /Inserisci risultato/);
});

test('scheduled match shows both players around vs, with court details below on all screen sizes', () => {
  const html = renderMatches([match('booked', 'a', 'b', {
    status: 'scheduled',
    scheduledTime: '2035-06-03T18:00:00Z',
    location: 'Canottieri Salò',
    field: 'Campo 2',
  })]);
  const firstPlayer = html.indexOf('Player a');
  const versus = html.indexOf('>vs</div>', firstPlayer);
  const secondPlayer = html.indexOf('Player b', versus);
  const courtDetails = html.indexOf('Campo di gioco', secondPlayer);

  assert.ok(firstPlayer >= 0 && firstPlayer < versus);
  assert.ok(versus < secondPlayer && secondPlayer < courtDetails);
  assert.match(html.slice(courtDetails), /Canottieri Salò · Campo 2/);
});

test('tournament tabs stay in one swipeable row with a clearly selected section', () => {
  const tabs = [
    { id: 'standings', label: 'Classifica' },
    { id: 'matches', label: 'Partite' },
    { id: 'availability', label: 'Disponibilità di gioco' },
    { id: 'groups', label: 'Gestione Gironi' },
  ];
  const html = renderToStaticMarkup(React.createElement(TournamentTabBar, {
    tabs, activeTab: 'availability', onSelect() {},
  }));
  const nav = html.match(/<nav[\s\S]*?<\/nav>/)?.[0];
  assert.ok(nav);
  assert.match(nav, /aria-label="Sezioni del torneo"/);
  assert.match(nav, /flex-nowrap[^"]*overflow-x-auto/);
  for (const tab of tabs) assert.ok(nav.includes(tab.label));
  assert.match(nav, /aria-current="page"[^>]*>Disponibilità di gioco<\/button>/);
  assert.equal((nav.match(/whitespace-nowrap/g) ?? []).length, tabs.length);
});

test('mobile standings show readable player cards while larger screens retain the complete table', () => {
  const html = renderToStaticMarkup(React.createElement(StandingsTable, {
    group: {
      id: 'g', name: 'Girone', playerIds: ['a', 'b'],
      matches: [{ id: 'm', player1Id: 'a', player2Id: 'b', score1: 6, score2: 4, status: 'completed' }],
    },
    players: [{ id: 'a', name: 'Michele Bonomini', avatar: 'avatar.png' }],
    settings: {
      pointRules: [{ id: 'r', minDiff: 1, maxDiff: 99, winnerPoints: 3, loserPoints: 0 }],
      pointsPerDraw: 1, tieBreakers: [], playoffSettings: [], consolationSettings: [], hasBronzeFinal: false,
    },
    loggedInPlayerId: 'a',
    onPlayerContact() {},
  }));
  const mobileCards = html.match(/<ol aria-label="Classifica del girone"[\s\S]*?<\/ol>/)?.[0];
  assert.ok(mobileCards);
  assert.match(mobileCards, /lg:hidden/);
  assert.match(mobileCards, /Michele Bonomini/);
  assert.match(mobileCards, /<span[^>]*>PT<\/span><strong[^>]*>3<\/strong>/);
  assert.match(mobileCards, /La tua posizione/);
  for (const label of ['Giocate', 'Vinte', 'Pareggi', 'Perse', 'Diff. game', 'Game fatti']) {
    assert.ok(mobileCards.includes(label));
  }
  assert.match(html, /aria-label="Tabella classifica del girone"[^>]*class="hidden overflow-x-auto overscroll-x-contain lg:block"/);
  assert.match(html, /min-w-\[760px\]/);
  assert.match(html, /aria-current="true"/);
  assert.match(html, />Tu<\/span>/);
});

test('match finder lists players by number of shared periods without exposing their availability details', () => {
  const html = renderToStaticMarkup(React.createElement(RankingMatchFinder, {
    currentPlayerId: 'a',
    opponents: [players[1], players[2]],
    availabilities: {
      a: { dayPeriods: { monday: ['morning', 'afternoon', 'evening'] } },
      b: { dayPeriods: { monday: ['morning'] } },
      c: { dayPeriods: { monday: ['morning', 'afternoon'] } },
    },
    onAvailability() {},
    onPlayerContact() {},
    onChallenge() {},
  }));
  const higherMatch = html.indexOf('Player c');
  const lowerMatch = html.indexOf('Player b');

  assert.ok(higherMatch >= 0 && higherMatch < lowerMatch);
  assert.match(html, /2 fasce in comune/);
  assert.match(html, /1 fascia in comune/);
  assert.match(html, /Sfida/);
  assert.doesNotMatch(html, /Lunedì|Mattina|Pomeriggio|Sera/);
});

test('own result controls remain accessible outside the original group and completed filter excludes other players', () => {
  const html = renderMatches([
    match('own', 'a', 'b', { score1: 6, score2: 3, status: 'completed' }),
    match('other', 'c', 'd', { score1: 7, score2: 5, status: 'completed' }),
  ]);
  assert.match(html, /Modifica risultato/);
  assert.match(html, /Elimina risultato/);
  assert.doesNotMatch(html, /Player c/);
  assert.doesNotMatch(html, /Player d/);
});

test('confirmed Padel participant creates a booking before entering a result', () => {
  const source = renderToStaticMarkup(React.createElement(PadelIndividualRankingView, {
    players, rankingData: { slots: [], matches: [], participantIds: players.map(player => player.id) },
    isOrganizer: false, loggedInPlayerId: 'a', onSaveRankingData: async () => {},
  }));
  const button = source.match(/<button[^>]*>Crea partita<\/button>/)?.[0];
  assert.ok(button, 'the matches tab renders the booking action');
  assert.doesNotMatch(button, /\sdisabled(?:=|[ >])/, 'opening must not require selecting players inside the still-closed dialog');
  assert.doesNotMatch(source, />Inserisci risultato<\/button>/);
});

test('Padel booking offers the three Paitone courts while retaining legacy bookings', () => {
  const renderFields = props => renderToStaticMarkup(React.createElement(PadelBookingFields, { ...props, onChange() {} }));
  const fresh = renderFields({ location: 'Paitone Arena', field: '', legacyMatch: null });
  assert.match(fresh, /value="Paitone Arena" selected/);
  for (const field of ['Campo 1', 'Campo 2', 'Campo 3']) assert.match(fresh, new RegExp(`value="${field}"`));
  assert.match(fresh, /value="" selected/);
  const legacyMatch = { location: 'Altro centro', field: 'Campo storico' };
  const legacy = renderFields({ ...legacyMatch, legacyMatch });
  assert.match(legacy, /value="Altro centro" selected/);
  assert.match(legacy, /value="Campo storico" selected/);
  const moved = renderFields({ location: 'Paitone Arena', field: '', legacyMatch });
  assert.doesNotMatch(moved, /value="Campo storico"/);
});

test('Padel bookings offer half-hour starts from 08:00 through 21:30 and retain existing unusual times', () => {
  const legacyScheduledTime = new Date(2035, 5, 3, 19, 10).toISOString();
  const renderDateTime = (value, legacy) => renderToStaticMarkup(React.createElement(PadelBookingDateTime, {
    value, legacyScheduledTime: legacy, onChange() {},
  }));
  const fresh = renderDateTime('2035-06-03T');
  const options = [...fresh.matchAll(/<option value="([^"]*)"/g)].map(match => match[1]);
  const expected = [''];
  for (let minutes = 8 * 60; minutes <= 21 * 60 + 30; minutes += 30) {
    expected.push(`${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`);
  }
  assert.deepEqual(options, expected);
  assert.match(fresh, /durata 1 ora e 30 minuti/);
  assert.match(renderDateTime('2035-06-03T19:10', legacyScheduledTime), /value="19:10" selected[^>]*>19:10 \(prenotazione esistente\)/);
  assert.doesNotMatch(renderDateTime('2035-06-04T', legacyScheduledTime), /value="19:10"/);
  for (const time of expected.slice(1)) assert.equal(isAllowedPadelBookingTime(`2035-06-03T${time}`), true);
  for (const time of ['07:30', '19:10', '22:00']) assert.equal(isAllowedPadelBookingTime(`2035-06-03T${time}`), false);
  assert.equal(isAllowedPadelBookingTime('2035-06-03T19:10', legacyScheduledTime), true);
  assert.equal(isAllowedPadelBookingTime('2035-06-04T19:10', legacyScheduledTime), false);

  let changed;
  const fields = PadelBookingDateTime({
    value: '2035-06-03T19:10', legacyScheduledTime, onChange: value => { changed = value; },
  }).props.children;
  fields[0].props.children[1].props.onChange({ target: { value: '2035-06-04' } });
  assert.equal(changed, '2035-06-04T');
  fields[1].props.children[1].props.onChange({ target: { value: '19:30' } });
  assert.equal(changed, '2035-06-03T19:30');
});

test('Padel bookings include partners, court information and club contacts without unrelated matches', () => {
  const source = renderToStaticMarkup(React.createElement(PadelIndividualRankingView, {
    players: [...players, ...['e', 'f', 'g', 'h'].map(id => ({ ...players[0], id, name: `Player ${id}` }))],
    rankingData: {
      slots: [], participantIds: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'],
      matches: [
        match('mine', 'b', 'c', { team1PlayerIds: ['b', 'a'], team2PlayerIds: ['c', 'd'], status: 'scheduled', scheduledTime: '2035-06-03T18:00:00Z', location: 'Paitone Arena', field: 'Campo 2' }),
        match('others', 'e', 'g', { team1PlayerIds: ['e', 'f'], team2PlayerIds: ['g', 'h'], status: 'scheduled' }),
      ],
    },
    isOrganizer: false, loggedInPlayerId: 'a', onSaveRankingData: async () => {}, onPlayerContact() {},
  }));
  assert.match(source, /Le mie partite prenotate/);
  assert.match(source, /Le mie partite completate/);
  assert.match(source, /Tutte le partite/);
  assert.match(source, /Paitone Arena/);
  assert.match(source, /Campo 2/);
  assert.match(source, /Modifica prenotazione/);
  assert.match(source, />Inserisci risultato<\/button>/);
  assert.match(source, /Annulla prenotazione/);
  assert.match(source, /href="tel:\+393896556476"/);
  assert.match(source, /href="https:\/\/wa.me\/393896556476"/);
  const matchesSection = source.match(/<section aria-label="Partite ranking"[\s\S]*?<\/section>/)?.[0];
  assert.ok(matchesSection);
  for (const label of ['Le mie partite prenotate', 'Le mie partite completate', 'Tutte le partite', 'Contatta circolo', 'Chiama circolo', 'Crea partita']) {
    assert.ok(matchesSection.includes(label), `${label} stays in the match listing panel`);
  }
  for (const heading of ['Stato', 'Slot', 'Partite giocate']) assert.ok(matchesSection.includes(`>${heading}</th>`));
  assert.doesNotMatch(source, /Player e|Player f|Player g|Player h/);
});

test('Padel compatible-player suggestions appear above the match listing with contact and challenge actions', () => {
  const source = renderToStaticMarkup(React.createElement(PadelIndividualRankingView, {
    players, rankingData: {
      slots: [], matches: [], participantIds: players.map(player => player.id),
      availabilities: {
        a: { dayPeriods: { monday: ['morning', 'evening'] } },
        b: { dayPeriods: { monday: ['evening'] } },
        c: { dayPeriods: { monday: ['morning', 'evening'] } },
      },
    },
    isOrganizer: false, loggedInPlayerId: 'a', onSaveRankingData: async () => {}, onPlayerContact() {},
  }));
  const suggestions = source.match(/<section aria-label="Cerca partita"[\s\S]*?<\/section>/)?.[0];
  assert.ok(suggestions);
  assert.ok(suggestions.indexOf('Player c') < suggestions.indexOf('Player b'));
  assert.match(suggestions, /2 fasce in comune/);
  assert.match(suggestions, /Contatta Player c/);
  assert.match(suggestions, />Sfida<\/button>/);
  assert.ok(source.indexOf(suggestions) < source.indexOf('aria-label="Partite ranking"'));
});

test('Padel ranking navigation and match filters support horizontal touch scrolling', () => {
  const source = renderToStaticMarkup(React.createElement(PadelIndividualRankingView, {
    players, rankingData: { slots: [], matches: [], participantIds: players.map(player => player.id) },
    isOrganizer: false, loggedInPlayerId: 'a', onSaveRankingData: async () => {}, onPlayerContact() {},
  }));
  assert.match(source, /aria-label="Sezioni Paitone Arena League"/);
  assert.match(source, /tournament-tab-scroll flex flex-nowrap snap-x snap-mandatory items-center gap-1\.5 overflow-x-auto overscroll-x-contain/);
  assert.match(source, /aria-label="Filtra partite"/);
  assert.match(source, /-mx-1 flex gap-2 overflow-x-auto overscroll-x-contain/);
  assert.match(source, /bg-gradient-to-r from-indigo-500 to-purple-500/);
});

test('Padel availability shows each custom entry and groups confirmed players by effective weekday periods', () => {
  const participants = [
    { ...players[0], phone: '+39 333 123 4567' },
    { ...players[1], phone: '+39 333 555 1234' },
    players[2],
    { ...players[3], status: 'pending' },
  ];
  const availabilities = {
    a: { entries: [
      { id: 'one', status: 'available', days: ['monday'], periods: ['morning'] },
      { id: 'two', status: 'unavailable', days: ['friday'], periods: [] },
    ] },
    b: { entries: [
      { id: 'one', status: 'available', days: ['monday', 'wednesday'], periods: ['evening'] },
      { id: 'two', status: 'unavailable', days: ['monday'], periods: [] },
    ] },
    c: { dayPeriods: { monday: ['afternoon'] } },
    d: { dayPeriods: { monday: ['morning'] } },
  };
  const render = tab => {
    globalThis.__padelTestTab = tab;
    try {
      return renderToStaticMarkup(React.createElement(PadelIndividualRankingView, {
        players: participants, rankingData: { slots: [], matches: [], participantIds: participants.map(player => player.id), availabilities },
        isOrganizer: false, loggedInPlayerId: 'a', onSaveRankingData: async () => {}, onPlayerContact() {},
      }));
    } finally { delete globalThis.__padelTestTab; }
  };
  const ranking = render('ranking');
  assert.match(ranking, /2 disponibilità configurate/);
  assert.match(ranking, /Disponibile: Lunedì · Mattina/);
  assert.match(ranking, /Non disponibile: Venerdì/);
  const html = render('availability');
  assert.ok(html.indexOf('Elenco disponibilità create') < html.indexOf('Giocatori disponibili per giorno'));
  const section = html.match(/<section aria-label="Disponibilità dei giocatori per giorno"[\s\S]*?<\/section>/)?.[0];
  assert.ok(section);
  const monday = section.slice(section.indexOf('>Lunedì '), section.indexOf('>Martedì '));
  assert.match(monday, /Player a · Tu/);
  assert.match(monday, /Mattina/);
  assert.match(monday, /Player c/);
  assert.match(monday, /Pomeriggio/);
  assert.doesNotMatch(monday, /Player b|Player d|href="tel:\+393331234567"/);
  const wednesday = section.slice(section.indexOf('>Mercoledì '), section.indexOf('>Giovedì '));
  assert.match(wednesday, /Player b/);
  assert.match(wednesday, /Sera/);
  assert.match(wednesday, /href="https:\/\/wa.me\/393335551234"/);
  assert.match(section, /Nessun giocatore disponibile/);
});

test('Padel players tab offers contacts for players with a phone and explains missing numbers', () => {
  globalThis.__padelTestTab = 'players';
  try {
    const participants = [
      { ...players[0], phone: '+39 333 123 4567' },
      { ...players[1], phone: '' },
      { ...players[2], status: 'pending', phone: '+39 333 000 0000' },
    ];
    const html = renderToStaticMarkup(React.createElement(PadelIndividualRankingView, {
      players: participants, rankingData: { slots: [], matches: [], participantIds: participants.map(player => player.id) },
      isOrganizer: false, loggedInPlayerId: 'b', onSaveRankingData: async () => {}, onPlayerContact() {},
    }));
    assert.match(html, /href="tel:\+393331234567"/);
    assert.match(html, /href="https:\/\/wa.me\/393331234567"/);
    assert.match(html, /aria-label="WhatsApp Player a"/);
    assert.match(html, />Contatta<\/button>/);
    assert.match(html, /Player b[\s\S]*Numero non disponibile/);
    assert.doesNotMatch(html, /Player c/);
  } finally {
    delete globalThis.__padelTestTab;
  }
});
