import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSectionScroll } from './useSectionScroll';
import MatchScoreFields from './MatchScoreFields';
import CenteredDialog from './CenteredDialog';
import PadelIndividualPlayerProfile from './PadelIndividualPlayerProfile';
import TournamentTabBar from './TournamentTabBar';
import { getOpponentBandRowClass, OPPONENT_BAND_STYLES } from '../utils/rankingPresentation';
import { validateMatchScores } from '../utils/tournamentResults';
import { assertRankingMatchUnchanged } from '../utils/rankingChanges';
import { RankingMatchFinder } from './MatchFinder';
import {
  getSummerRankingScrollTarget,
  scrollSummerRankingRowIntoView,
  SUMMER_RANKING_ROW_SCROLL_MARGIN,
  waitForSummerRankingScrollTarget,
} from '../utils/summerRankingAutoScroll';
import {
  type Match,
  type Player,
  type SummerRankingData,
  type SummerRankingMasterPair,
  type SummerRankingMasterMatch,
  type SummerRankingRulesConfig,
  type SummerAvailabilityDay,
  type SummerAvailabilityPeriod,
  type SummerPlayerAvailability,
} from '../types';
import { ArrowDownIcon, ArrowUpIcon, PhoneIcon, PlusIcon, WhatsAppIcon } from './Icons';
import {
  DEFAULT_PADEL_INDIVIDUAL_RULES_CONFIG,
  calculatePadelIndividualAwards,
  calculatePadelIndividualCurrentRatings,
  calculatePadelIndividualMatchBreakdowns,
  calculatePadelIndividualPreMatchRatings,
  calculatePadelIndividualRanking,
  createPadelIndividualMasterData,
  DEFAULT_PADEL_INDIVIDUAL_RULES,
  getPadelIndividualAutoQualifiedPlayerIds,
  getPadelIndividualBandLabel,
  getPadelIndividualBandTone,
  getPadelIndividualFavoritePairText,
  getPadelIndividualPairName,
  getPadelIndividualPreMatchInfo,
  getPadelIndividualTeamPlayerIds,
  getPadelIndividualDiffBand,
  getPadelIndividualResultPoints,
  resetPadelIndividualMatchResult,
  getPadelIndividualVisibleMatches,
  getPadelIndividualPlayerHistory,
  type PadelIndividualMatchesTab,
  generatePadelIndividualRulesText,
  isPadelIndividualMatch,
  PADEL_INDIVIDUAL_RANKING_NAME,
  normalizePadelIndividualRulesConfig,
  recomputePadelIndividualMasterBracket,
  syncPadelIndividualMasterMatches,
} from '../utils/padelIndividualRanking';
import { matchIncludesPlayer } from '../utils/rankingEvent';
import {
  AVAILABILITY_DAYS,
  AVAILABILITY_PERIODS,
  type AvailabilityFormState,
  buildAvailabilityPayload,
  createAvailabilityFormState,
  createEmptyAvailabilityDraft,
  formatAvailabilityDays,
  formatAvailabilityPeriods,
  getAvailabilitySummary,
  getNormalizedDays,
  getNormalizedPeriods,
  normalizeAvailabilityByDay,
  normalizeAvailabilityEntries,
  matchesRankingAvailability,
  toggleArrayValue,
} from '../utils/rankingAvailability';

interface PadelIndividualRankingViewProps {
  players: Player[];
  rankingData: SummerRankingData;
  isOrganizer: boolean;
  loggedInPlayerId?: string;
  onSaveRankingData: (nextData: SummerRankingData) => Promise<void>;
  onOpenPlayersAdmin?: () => void;
  onPlayerContact: (player: Player) => void;
  title?: string;
  description?: string;
  playersAdminLabel?: string;
}

type ActiveTab = 'ranking' | 'matches' | 'master' | 'availability' | 'rules' | 'settings' | 'players';

type MatchFormState = {
  mode: 'result' | 'booking';
  editingMatchId: string | null;
  team1Player1Id: string;
  team1Player2Id: string;
  team2Player1Id: string;
  team2Player2Id: string;
  score1: string;
  score2: string;
  completedAt: string;
  location: string;
  field: string;
  error: string | null;
};

type MasterPairDraft = {
  id: string;
  player1Id: string;
  player2Id: string;
};

type MasterResultFormState = {
  matchId: string | null;
  score1: string;
  score2: string;
  error: string | null;
};

const generateId = (prefix: string) => `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
const PADEL_VENUE = 'Paitone Arena';
const PADEL_FIELDS = ['Campo 1', 'Campo 2', 'Campo 3'];
const PADEL_START_TIMES = Array.from({ length: 28 }, (_, index) => {
  const minutes = 8 * 60 + index * 30;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
});

export const PadelBookingFields = ({ location, field, legacyMatch, onChange }: {
  location: string;
  field: string;
  legacyMatch: Match | null;
  onChange: (field: 'location' | 'field', value: string) => void;
}) => (
  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
    <label className="text-sm text-text-secondary">Luogo
      <select value={location} onChange={event => onChange('location', event.target.value)} className="mt-1 w-full bg-primary border border-tertiary rounded-lg p-2 text-text-primary">
        <option value={PADEL_VENUE}>{PADEL_VENUE}</option>
        {legacyMatch?.location && legacyMatch.location !== PADEL_VENUE && (
          <option value={legacyMatch.location}>{legacyMatch.location} (prenotazione esistente)</option>
        )}
      </select>
    </label>
    <label className="text-sm text-text-secondary">Campo
      <select value={field} onChange={event => onChange('field', event.target.value)} className="mt-1 w-full bg-primary border border-tertiary rounded-lg p-2 text-text-primary">
        <option value="">Seleziona campo</option>
        {location === PADEL_VENUE && PADEL_FIELDS.map(item => <option key={item} value={item}>{item}</option>)}
        {legacyMatch?.field && legacyMatch.location === location
          && (location !== PADEL_VENUE || !PADEL_FIELDS.includes(legacyMatch.field)) && (
          <option value={legacyMatch.field}>{legacyMatch.field} (prenotazione esistente)</option>
        )}
      </select>
    </label>
  </div>
);

const formatDateTime = (value?: string) => {
  if (!value) return 'Data non disponibile';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('it-IT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const PadelAvailabilitySummary = ({ availability }: { availability?: SummerPlayerAvailability }) => {
  const summary = getAvailabilitySummary(availability);
  const entries = normalizeAvailabilityEntries(availability);
  return (
    <div className="text-sm space-y-1">
      <div className={summary.status === 'Non disponibile' ? 'text-red-400' : summary.status === 'Non dichiarata' ? 'text-text-secondary' : 'text-green-400'}>{summary.status}</div>
      {summary.details && <div className="text-text-secondary">{summary.details}</div>}
      {entries.length > 1 && (
        <ul className="space-y-1 text-text-secondary">
          {entries.map(entry => (
            <li key={entry.id}>
              {entry.status === 'available' ? 'Disponibile' : 'Non disponibile'}: {formatAvailabilityDays(entry.days)}
              {entry.status === 'available' && ` · ${formatAvailabilityPeriods(entry.periods ?? [])}`}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

const toDateTimeLocalValue = (value?: string) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const offsetMs = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16);
};

export const isAllowedPadelBookingTime = (value: string, legacyScheduledTime?: string) =>
  PADEL_START_TIMES.includes(value.slice(11))
  || (!!legacyScheduledTime && value === toDateTimeLocalValue(legacyScheduledTime));

export const PadelBookingDateTime = ({ value, legacyScheduledTime, onChange }: {
  value: string;
  legacyScheduledTime?: string;
  onChange: (value: string) => void;
}) => {
  const [date = '', time = ''] = value.split('T');
  const legacyValue = toDateTimeLocalValue(legacyScheduledTime);
  const [legacyDate, legacyTime] = legacyValue.split('T');
  const showLegacyTime = date === legacyDate && legacyTime && !PADEL_START_TIMES.includes(legacyTime);
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <label className="text-sm text-text-secondary">Data partita
        <input type="date" value={date} onChange={event => {
          const nextDate = event.target.value;
          onChange(`${nextDate}T${showLegacyTime && nextDate !== legacyDate ? '' : time}`);
        }} className="mt-1 w-full bg-primary border border-tertiary rounded-lg p-2 text-text-primary" />
      </label>
      <label className="text-sm text-text-secondary">Orario di inizio (durata 1 ora e 30 minuti)
        <select value={time} onChange={event => onChange(`${date}T${event.target.value}`)} className="mt-1 w-full bg-primary border border-tertiary rounded-lg p-2 text-text-primary">
          <option value="">Seleziona orario</option>
          {PADEL_START_TIMES.map(start => <option key={start} value={start}>{start}</option>)}
          {showLegacyTime && <option value={legacyTime}>{legacyTime} (prenotazione esistente)</option>}
        </select>
      </label>
    </div>
  );
};

const createInitialMatchForm = (): MatchFormState => ({
  mode: 'booking',
  editingMatchId: null,
  team1Player1Id: '',
  team1Player2Id: '',
  team2Player1Id: '',
  team2Player2Id: '',
  score1: '',
  score2: '',
  completedAt: `${toDateTimeLocalValue(new Date().toISOString()).slice(0, 10)}T`,
  location: PADEL_VENUE,
  field: '',
  error: null,
});

const createInitialMasterResultForm = (): MasterResultFormState => ({
  matchId: null,
  score1: '',
  score2: '',
  error: null,
});

const buildDefaultPairDrafts = (pairCount: number, pairs?: SummerRankingMasterPair[]): MasterPairDraft[] => {
  if (Array.isArray(pairs) && pairs.length > 0) {
    return pairs.map(pair => ({ id: pair.id, player1Id: pair.player1Id, player2Id: pair.player2Id }));
  }
  return Array.from({ length: Math.max(1, pairCount) }).map((_, index) => ({
    id: `pair-draft-${index + 1}`,
    player1Id: '',
    player2Id: '',
  }));
};

const getPairNameByIds = (teamPlayerIds: string[], playerMap: Map<string, Player>) =>
  teamPlayerIds.map(playerId => playerMap.get(playerId)?.name ?? playerId).join(' / ');

const canManageMatch = (match: Match, isOrganizer: boolean, loggedInPlayerId?: string) =>
  isOrganizer || matchIncludesPlayer(match, loggedInPlayerId);

const getMasterMatchStatusLabel = (match: SummerRankingMasterMatch) => {
  if (match.status === 'completed') return 'Completata';
  if (!match.player1Id || !match.player2Id) return 'In attesa';
  return 'Da giocare';
};

const PadelIndividualRankingView: React.FC<PadelIndividualRankingViewProps> = ({
  players,
  rankingData,
  isOrganizer,
  loggedInPlayerId,
  onSaveRankingData,
  onOpenPlayersAdmin,
  onPlayerContact,
  title,
  description,
  playersAdminLabel,
}) => {
  const [activeTab, setActiveTab] = useState<ActiveTab>('ranking');
  const sectionRef = useSectionScroll(activeTab);
  const currentPlayerMobileRowRef = useRef<HTMLElement | null>(null);
  const currentPlayerDesktopRowRef = useRef<HTMLTableRowElement | null>(null);
  const scrolledPlayerIdRef = useRef<string | null>(null);
  const [isMatchFormOpen, setIsMatchFormOpen] = useState(false);
  const pointsRef = useRef<HTMLDivElement>(null);
  const editingSnapshot = useRef<Match | null>(null);
  const [matchForm, setMatchForm] = useState<MatchFormState>(() => createInitialMatchForm());
  const [isSavingMatch, setIsSavingMatch] = useState(false);
  const [matchFeedback, setMatchFeedback] = useState<string | null>(null);
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const [rankingSearch, setRankingSearch] = useState('');
  const [rankingSearchInput, setRankingSearchInput] = useState('');
  const [rankingRangeMin, setRankingRangeMin] = useState<number | null>(null);
  const [rankingRangeMax, setRankingRangeMax] = useState<number | null>(null);
  const [filterAvailDays, setFilterAvailDays] = useState<SummerAvailabilityDay[]>([]);
  const [filterAvailPeriods, setFilterAvailPeriods] = useState<SummerAvailabilityPeriod[]>([]);
  const [matchesSubTab, setMatchesSubTab] = useState<PadelIndividualMatchesTab>('booked');
  const [rulesConfigForm, setRulesConfigForm] = useState<SummerRankingRulesConfig>(() => normalizePadelIndividualRulesConfig(rankingData.rulesConfig ?? DEFAULT_PADEL_INDIVIDUAL_RULES_CONFIG));
  const [rulesSettingsError, setRulesSettingsError] = useState<string | null>(null);
  const [rulesSettingsSuccess, setRulesSettingsSuccess] = useState<string | null>(null);
  const [isSavingRulesSettings, setIsSavingRulesSettings] = useState(false);
  const effectiveConfig = useMemo(
    () => normalizePadelIndividualRulesConfig(rankingData.rulesConfig ?? DEFAULT_PADEL_INDIVIDUAL_RULES_CONFIG),
    [rankingData.rulesConfig],
  );
  const pairCount = Math.max(1, Math.floor(effectiveConfig.masterSize / 2));
  const [pairDrafts, setPairDrafts] = useState<MasterPairDraft[]>(() => buildDefaultPairDrafts(pairCount, rankingData.padelIndividualMaster?.pairs));
  const [masterFeedback, setMasterFeedback] = useState<string | null>(null);
  const [masterResultForm, setMasterResultForm] = useState<MasterResultFormState>(() => createInitialMasterResultForm());
  const [isSavingMaster, setIsSavingMaster] = useState(false);
  const [availabilityForm, setAvailabilityForm] = useState<AvailabilityFormState>(() =>
    createAvailabilityFormState(loggedInPlayerId ? rankingData.availabilities?.[loggedInPlayerId] : undefined)
  );
  const [availabilityError, setAvailabilityError] = useState<string | null>(null);
  const [isSavingAvailability, setIsSavingAvailability] = useState(false);

  const rankingParticipantIds = useMemo(
    () => Array.isArray(rankingData.participantIds) ? rankingData.participantIds : [],
    [rankingData.participantIds],
  );

  const confirmedPlayers = useMemo(
    () => players
      .filter(player => player.status === 'confirmed' && rankingParticipantIds.includes(player.id))
      .sort((left, right) => left.name.localeCompare(right.name)),
    [players, rankingParticipantIds],
  );

  const playerMap = useMemo(
    () => new Map(confirmedPlayers.map(player => [player.id, player])),
    [confirmedPlayers],
  );

  const ranking = useMemo(
    () => calculatePadelIndividualRanking(confirmedPlayers, rankingData.matches ?? [], effectiveConfig),
    [confirmedPlayers, rankingData.matches, effectiveConfig],
  );

  const matchBreakdowns = useMemo(
    () => calculatePadelIndividualMatchBreakdowns(confirmedPlayers, rankingData.matches ?? [], effectiveConfig),
    [confirmedPlayers, rankingData.matches, effectiveConfig],
  );

  const minPossiblePoints = Math.min(0, ...ranking.map(entry => entry.points));
  const maxPossiblePoints = Math.max(0, ...ranking.map(entry => entry.points));
  const effectiveRangeMin = Math.max(minPossiblePoints, Math.min(rankingRangeMin ?? minPossiblePoints, maxPossiblePoints));
  const effectiveRangeMax = Math.max(effectiveRangeMin, Math.min(rankingRangeMax ?? maxPossiblePoints, maxPossiblePoints));
  const hasActiveRankingFilters = !!(rankingSearch || rankingSearchInput || rankingRangeMin !== null || rankingRangeMax !== null || filterAvailDays.length || filterAvailPeriods.length);
  const resetRankingFilters = () => {
    setRankingSearch('');
    setRankingSearchInput('');
    setRankingRangeMin(null);
    setRankingRangeMax(null);
    setFilterAvailDays([]);
    setFilterAvailPeriods([]);
  };
  const filteredRanking = useMemo(() => ranking.filter(entry =>
    (entry.player.name.toLocaleLowerCase('it-IT').includes(rankingSearch.trim().toLocaleLowerCase('it-IT'))
      || entry.player.id.toLocaleLowerCase('it-IT').includes(rankingSearch.trim().toLocaleLowerCase('it-IT')))
    && entry.points >= effectiveRangeMin && entry.points <= effectiveRangeMax
    && matchesRankingAvailability(rankingData.availabilities?.[entry.player.id], filterAvailDays, filterAvailPeriods),
  ), [ranking, rankingSearch, effectiveRangeMin, effectiveRangeMax, rankingData.availabilities, filterAvailDays, filterAvailPeriods]);
  const playerHistories = useMemo(() => new Map(ranking.map(entry => [
    entry.player.id,
    getPadelIndividualPlayerHistory(rankingData.matches ?? [], matchBreakdowns, entry.player.id, entry.startingPoints),
  ])), [ranking, rankingData.matches, matchBreakdowns]);
  const currentPlayerRankingEntry = ranking.find(entry => entry.player.id === loggedInPlayerId);
  const currentPlayerVisible = !!loggedInPlayerId && filteredRanking.some(entry => entry.player.id === loggedInPlayerId);
  useEffect(() => {
    if (activeTab !== 'ranking' || !loggedInPlayerId || !currentPlayerVisible || hasActiveRankingFilters || scrolledPlayerIdRef.current === loggedInPlayerId) return;

    return waitForSummerRankingScrollTarget({
      getTarget: () => getSummerRankingScrollTarget({
        mobileRow: currentPlayerMobileRowRef.current,
        desktopRow: currentPlayerDesktopRowRef.current,
      }),
      onTargetReady: target => {
        if (scrollSummerRankingRowIntoView(target)) scrolledPlayerIdRef.current = loggedInPlayerId;
      },
    });
  }, [activeTab, loggedInPlayerId, currentPlayerVisible, hasActiveRankingFilters]);
  const selectedPlayerProfile = useMemo(() => {
    const entry = ranking.find(item => item.player.id === selectedPlayerId);
    if (!entry) return null;
    return {
      ...entry,
      history: playerHistories.get(entry.player.id) ?? [],
    };
  }, [ranking, selectedPlayerId, playerHistories]);

  const autoQualifiedIds = useMemo(
    () => getPadelIndividualAutoQualifiedPlayerIds(ranking, effectiveConfig),
    [ranking, effectiveConfig],
  );

  const awards = useMemo(
    () => calculatePadelIndividualAwards(ranking, rankingData.padelIndividualMaster, effectiveConfig),
    [ranking, rankingData.padelIndividualMaster, effectiveConfig],
  );

  const currentRatings = useMemo(
    () => calculatePadelIndividualCurrentRatings(confirmedPlayers, rankingData.matches ?? [], effectiveConfig),
    [confirmedPlayers, rankingData.matches, effectiveConfig],
  );

  const previewRatings = useMemo(
    () => matchForm.editingMatchId
      ? calculatePadelIndividualPreMatchRatings(confirmedPlayers, rankingData.matches ?? [], effectiveConfig, matchForm.editingMatchId)
      : currentRatings,
    [confirmedPlayers, currentRatings, effectiveConfig, matchForm.editingMatchId, rankingData.matches],
  );

  const previewTeam1 = [matchForm.team1Player1Id, matchForm.team1Player2Id].filter(Boolean);
  const previewTeam2 = [matchForm.team2Player1Id, matchForm.team2Player2Id].filter(Boolean);
  const previewInfo = useMemo(
    () => getPadelIndividualPreMatchInfo(previewRatings, previewTeam1, previewTeam2, effectiveConfig),
    [previewRatings, effectiveConfig, previewTeam1.join(':'), previewTeam2.join(':')],
  );

  const visibleMatches = useMemo(
    () => (rankingData.matches ?? [])
      .filter(isPadelIndividualMatch)
      .slice()
      .sort((left, right) => new Date(right.completedAt ?? right.scheduledTime ?? 0).getTime() - new Date(left.completedAt ?? left.scheduledTime ?? 0).getTime()),
    [rankingData.matches],
  );
  const visibleMatchCards = useMemo(
    () =>
      getPadelIndividualVisibleMatches(visibleMatches, matchesSubTab, isOrganizer, loggedInPlayerId).map(match => {
        const breakdown = matchBreakdowns.get(match.id) ?? null;
        const team1 = getPadelIndividualTeamPlayerIds(match, 1);
        const team2 = getPadelIndividualTeamPlayerIds(match, 2);
        const team1Name = getPairNameByIds(team1, playerMap);
        const team2Name = getPairNameByIds(team2, playerMap);
        const favoriteLabel = breakdown
          ? breakdown.favoriteSide === null
            ? 'Nessuna'
            : breakdown.favoriteSide === 1
              ? team1Name
              : team2Name
          : null;
        return {
          match,
          breakdown,
          team1Name,
          team2Name,
          favoriteLabel,
        };
      }),
    [matchBreakdowns, playerMap, visibleMatches, matchesSubTab, isOrganizer, loggedInPlayerId],
  );

  const selectedMatchBreakdown = selectedMatchId ? matchBreakdowns.get(selectedMatchId) ?? null : null;
  const selectedPlayerIds = [matchForm.team1Player1Id, matchForm.team1Player2Id, matchForm.team2Player1Id, matchForm.team2Player2Id];
  const canSubmitMatch = isOrganizer || (
    !!loggedInPlayerId
    && rankingParticipantIds.includes(loggedInPlayerId)
    && selectedPlayerIds.includes(loggedInPlayerId)
  );
  const masterPairs = rankingData.padelIndividualMaster?.pairs ?? [];
  const masterPairMap = useMemo(
    () => new Map(masterPairs.map(pair => [pair.id, pair])),
    [masterPairs],
  );
  const masterMatches = useMemo(
    () => (rankingData.padelIndividualMaster?.matches ?? []).slice().sort((left, right) => left.round - right.round || left.label.localeCompare(right.label)),
    [rankingData.padelIndividualMaster?.matches],
  );
  const currentPlayer = confirmedPlayers.find(player => player.id === loggedInPlayerId);
  const currentPlayerAvailability = loggedInPlayerId ? rankingData.availabilities?.[loggedInPlayerId] : undefined;
  const isLegacyAvailability = !!currentPlayerAvailability && !(currentPlayerAvailability.entries?.length > 0);
  const availabilityByPlayer = useMemo(
    () => confirmedPlayers.map(player => ({
      player,
      days: normalizeAvailabilityByDay(rankingData.availabilities?.[player.id]),
    })),
    [confirmedPlayers, rankingData.availabilities],
  );

  useEffect(() => {
    setRulesConfigForm(effectiveConfig);
  }, [effectiveConfig]);

  useEffect(() => {
    setPairDrafts(buildDefaultPairDrafts(pairCount, rankingData.padelIndividualMaster?.pairs));
  }, [pairCount, rankingData.padelIndividualMaster?.pairs]);

  useEffect(() => {
    setAvailabilityForm(createAvailabilityFormState(loggedInPlayerId ? rankingData.availabilities?.[loggedInPlayerId] : undefined));
  }, [loggedInPlayerId, rankingData.availabilities]);

  const resetMatchForm = () => {
    setMatchForm({ ...createInitialMatchForm(), team1Player1Id: !isOrganizer ? loggedInPlayerId ?? '' : '' });
    editingSnapshot.current = null;
    setMatchFeedback(null);
  };

  const handleEditMatch = (match: Match, mode: MatchFormState['mode'] = 'result') => {
    if (!canManageMatch(match, isOrganizer, loggedInPlayerId)) return;
    editingSnapshot.current = match;
    const team1PlayerIds = getPadelIndividualTeamPlayerIds(match, 1);
    const team2PlayerIds = getPadelIndividualTeamPlayerIds(match, 2);
    setMatchFeedback(null);
    setMatchForm({
      mode,
      editingMatchId: match.id,
      team1Player1Id: team1PlayerIds[0] ?? '',
      team1Player2Id: team1PlayerIds[1] ?? '',
      team2Player1Id: team2PlayerIds[0] ?? '',
      team2Player2Id: team2PlayerIds[1] ?? '',
      score1: match.score1 !== null ? String(match.score1) : '',
      score2: match.score2 !== null ? String(match.score2) : '',
      completedAt: mode === 'booking'
        ? toDateTimeLocalValue(match.scheduledTime) || `${toDateTimeLocalValue(new Date().toISOString()).slice(0, 10)}T`
        : toDateTimeLocalValue(match.completedAt ?? match.scheduledTime ?? new Date().toISOString()),
      location: match.location || (mode === 'booking' ? PADEL_VENUE : ''),
      field: match.field ?? '',
      error: null,
    });
    setActiveTab('matches');
    setIsMatchFormOpen(true);
  };

  const validateMatchForm = () => {
    const ids = [matchForm.team1Player1Id, matchForm.team1Player2Id, matchForm.team2Player1Id, matchForm.team2Player2Id];
    if (ids.some(id => !id)) return 'Seleziona tutti e 4 i giocatori.';
    if (new Set(ids).size !== 4) return 'I 4 giocatori devono essere tutti diversi.';
    if (ids.some(id => !playerMap.has(id))) return 'Tutti i giocatori devono essere registrati e confermati nell’evento.';
    if (!isOrganizer && (!loggedInPlayerId || !ids.includes(loggedInPlayerId))) {
      return 'Puoi registrare solo partite in cui sei presente.';
    }
    if (matchForm.mode === 'booking' && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(matchForm.completedAt)) {
      return 'Seleziona la data e l’orario della partita.';
    }
    if (!matchForm.completedAt) return 'Inserisci la data della partita.';
    if (Number.isNaN(new Date(matchForm.completedAt).getTime())) return 'Inserisci una data valida.';
    if (matchForm.mode === 'booking') {
      if (!isAllowedPadelBookingTime(matchForm.completedAt, editingSnapshot.current?.scheduledTime)) {
        return 'Seleziona un orario di inizio tra le 08:00 e le 21:30, ogni mezz’ora.';
      }
      if (new Date(matchForm.completedAt).getTime() <= Date.now()) return 'Seleziona una data e un orario futuri.';
      if (!matchForm.field) return 'Seleziona il campo della partita.';
      const preservesLegacyBooking = matchForm.editingMatchId
        && matchForm.location === editingSnapshot.current?.location
        && matchForm.field === editingSnapshot.current?.field;
      if (!preservesLegacyBooking && (matchForm.location !== PADEL_VENUE || !PADEL_FIELDS.includes(matchForm.field))) {
        return 'Seleziona Paitone Arena e un campo tra 1, 2 e 3.';
      }
      return null;
    }
    const scoreError = validateMatchScores(matchForm.score1, matchForm.score2);
    if (scoreError) return scoreError;
    const score1 = Number(matchForm.score1);
    const score2 = Number(matchForm.score2);
    if (!Number.isFinite(score1) || !Number.isFinite(score2) || score1 < 0 || score2 < 0) {
      return 'Inserisci solo numeri validi maggiori o uguali a zero.';
    }
    if (score1 === score2) return 'Nel padel individuale il risultato non può terminare in parità.';
    if (!previewInfo) return 'Completa le due coppie per calcolare la fascia partita.';
    return null;
  };

  const handleSaveMatch = async () => {
    if (isSavingMatch) return;
    const validationError = validateMatchForm();
    if (validationError) {
      setMatchForm(previous => ({ ...previous, error: validationError }));
      return;
    }

    const existing = rankingData.matches.find(match => match.id === matchForm.editingMatchId);
    if (matchForm.editingMatchId) {
      try { assertRankingMatchUnchanged(editingSnapshot.current, existing); }
      catch (cause) {
        setMatchForm(previous => ({ ...previous, error: cause instanceof Error ? cause.message : 'Riapri la modifica.' }));
        return;
      }
    }
    const nextMatch: Match = {
      ...existing,
      id: matchForm.editingMatchId ?? generateId('padel-ranking-match'),
      player1Id: matchForm.team1Player1Id,
      player2Id: matchForm.team2Player1Id,
      team1PlayerIds: [matchForm.team1Player1Id, matchForm.team1Player2Id],
      team2PlayerIds: [matchForm.team2Player1Id, matchForm.team2Player2Id],
      score1: matchForm.mode === 'booking' ? null : Number(matchForm.score1),
      score2: matchForm.mode === 'booking' ? null : Number(matchForm.score2),
      status: matchForm.mode === 'booking' ? 'scheduled' : 'completed',
      location: matchForm.location.trim(),
      field: matchForm.field.trim(),
      ...(matchForm.mode === 'booking'
        ? { scheduledTime: new Date(matchForm.completedAt).toISOString() }
        : { completedAt: matchForm.completedAt, monthKey: matchForm.completedAt.slice(0, 7) }),
    };
    if (matchForm.mode === 'booking' && (
      existing?.scheduledTime !== nextMatch.scheduledTime
      || existing?.location !== nextMatch.location
      || existing?.field !== nextMatch.field
    )) delete nextMatch.slotId;

    setIsSavingMatch(true);
    setMatchFeedback(null);
    setMatchForm(previous => ({ ...previous, error: null }));
    try {
      await onSaveRankingData({
        ...rankingData,
        matches: matchForm.editingMatchId
          ? rankingData.matches.map(match => match.id === matchForm.editingMatchId ? nextMatch : match)
          : [nextMatch, ...rankingData.matches],
      });
      resetMatchForm();
      setIsMatchFormOpen(false);
      setMatchesSubTab(matchForm.mode === 'booking' ? 'booked' : isOrganizer ? 'all' : 'completed_mine');
      setMatchFeedback(matchForm.mode === 'booking' ? 'Prenotazione salvata correttamente.' : matchForm.editingMatchId ? 'Risultato aggiornato correttamente.' : 'Partita registrata correttamente.');
    } catch (error) {
      console.error('Errore salvataggio partita ranking padel individuale', error);
      setMatchForm(previous => ({ ...previous, error: error instanceof Error ? error.message : 'Salvataggio non riuscito. Riprova.' }));
    } finally {
      setIsSavingMatch(false);
    }
  };

  const handleDeleteMatch = async (match: Match) => {
    if (!canManageMatch(match, isOrganizer, loggedInPlayerId) || isSavingMatch) return;
    if (!window.confirm('Eliminare questa partita dal ranking?')) return;
    setIsSavingMatch(true);
    try {
      await onSaveRankingData({
        ...rankingData,
        matches: rankingData.matches.filter(item => item.id !== match.id),
      });
      if (selectedMatchId === match.id) setSelectedMatchId(null);
      if (matchForm.editingMatchId === match.id) resetMatchForm();
      setMatchFeedback('Partita eliminata correttamente.');
    } catch (error) {
      console.error('Errore eliminazione partita ranking padel individuale', error);
      setMatchFeedback(error instanceof Error ? error.message : 'Eliminazione non riuscita. Riprova.');
    } finally {
      setIsSavingMatch(false);
    }
  };

  const handleResetMatchResult = async (match: Match) => {
    if (!canManageMatch(match, isOrganizer, loggedInPlayerId) || isSavingMatch) return;
    if (!window.confirm('Eliminare solo il risultato? La partita e gli eventuali dati della prenotazione vengono conservati.')) return;
    setIsSavingMatch(true);
    setMatchFeedback(null);
    try {
      await onSaveRankingData({
        ...rankingData,
        matches: rankingData.matches.map(item => item.id === match.id ? resetPadelIndividualMatchResult(item) : item),
      });
      if (selectedMatchId === match.id) setSelectedMatchId(null);
      setMatchFeedback('Risultato eliminato. La partita è stata conservata.');
    } catch (error) {
      console.error('Errore eliminazione risultato ranking padel individuale', error);
      setMatchFeedback(error instanceof Error ? error.message : 'Eliminazione non riuscita. Riprova.');
    } finally {
      setIsSavingMatch(false);
    }
  };

  const handleUpdatePairDraft = (draftId: string, field: 'player1Id' | 'player2Id', value: string) => {
    setMasterFeedback(null);
    setPairDrafts(previous => previous.map(draft => draft.id === draftId ? { ...draft, [field]: value } : draft));
  };

  const validateMasterPairs = () => {
    if (effectiveConfig.masterSize % 2 !== 0) {
      return 'La dimensione del Master deve essere un numero pari di giocatori.';
    }
    if (autoQualifiedIds.length < effectiveConfig.masterSize) {
      return `Servono ${effectiveConfig.masterSize} giocatori con almeno ${effectiveConfig.masterMinMatches} partite per generare il Master.`;
    }
    const flatIds = pairDrafts.flatMap(pair => [pair.player1Id, pair.player2Id]).filter(Boolean);
    if (flatIds.length !== effectiveConfig.masterSize) return `Completa tutte le ${pairCount} coppie del Master.`;
    if (new Set(flatIds).size !== effectiveConfig.masterSize) return 'Ogni qualificato può comparire una sola volta nel Master.';
    if (flatIds.some(playerId => !autoQualifiedIds.includes(playerId))) return 'Puoi formare il Master solo con i qualificati correnti.';
    return null;
  };

  const handleGenerateMaster = async () => {
    const validationError = validateMasterPairs();
    if (validationError) {
      setMasterFeedback(validationError);
      return;
    }

    const pairs: SummerRankingMasterPair[] = pairDrafts.map(draft => ({
      id: draft.id.startsWith('pair-draft-') ? generateId('master-pair') : draft.id,
      player1Id: draft.player1Id,
      player2Id: draft.player2Id,
    }));
    const nextMaster = createPadelIndividualMasterData(autoQualifiedIds, pairs, effectiveConfig);
    if (!nextMaster) {
      setMasterFeedback('Impossibile generare il Master con i dati selezionati.');
      return;
    }

    try {
      await onSaveRankingData({
        ...rankingData,
        padelIndividualMaster: nextMaster,
      });
      setMasterFeedback('Master generato correttamente.');
    } catch (error) {
      console.error('Errore generazione Master padel individuale', error);
      setMasterFeedback('Salvataggio Master non riuscito. Riprova.');
    }
  };

  const handleResetMaster = async () => {
    if (!window.confirm('Annullare il Master corrente?')) return;
    try {
      await onSaveRankingData({
        ...rankingData,
        padelIndividualMaster: undefined,
      });
      setPairDrafts(buildDefaultPairDrafts(pairCount));
      setMasterResultForm(createInitialMasterResultForm());
      setMasterFeedback('Master annullato correttamente.');
    } catch (error) {
      console.error('Errore annullamento Master padel individuale', error);
      setMasterFeedback('Operazione non riuscita. Riprova.');
    }
  };

  const openMasterResultEditor = (match: SummerRankingMasterMatch) => {
    setMasterResultForm({
      matchId: match.id,
      score1: match.score1 !== null ? String(match.score1) : '',
      score2: match.score2 !== null ? String(match.score2) : '',
      error: null,
    });
  };

  const handleSaveMasterResult = async (match: SummerRankingMasterMatch) => {
    if (!rankingData.padelIndividualMaster?.matches || !rankingData.padelIndividualMaster.bracket || isSavingMaster) return;
    const score1 = Number(masterResultForm.score1);
    const score2 = Number(masterResultForm.score2);
    const scoreError = validateMatchScores(masterResultForm.score1, masterResultForm.score2);
    if (scoreError || score1 === score2) {
      setMasterResultForm(previous => ({ ...previous, error: scoreError ?? 'Nel Master è necessario un vincitore.' }));
      return;
    }

    setIsSavingMaster(true);
    setMasterResultForm(previous => ({ ...previous, error: null }));
    try {
      const nextMatches = rankingData.padelIndividualMaster.matches.map(item =>
        item.id === match.id
          ? {
            ...item,
            score1,
            score2,
            status: 'completed' as const,
            completedAt: item.completedAt ?? new Date().toISOString(),
          }
          : item,
      );
      const nextBracket = recomputePadelIndividualMasterBracket({
        ...rankingData.padelIndividualMaster.bracket,
        matches: rankingData.padelIndividualMaster.bracket.matches.map(item =>
          item.id === match.id
            ? { ...item, score1, score2 }
            : item,
        ),
      });

      await onSaveRankingData({
        ...rankingData,
        padelIndividualMaster: {
          ...rankingData.padelIndividualMaster,
          bracket: nextBracket,
          matches: syncPadelIndividualMasterMatches(nextBracket, nextMatches),
        },
      });
      setMasterResultForm(createInitialMasterResultForm());
      setMasterFeedback('Risultato Master salvato correttamente.');
    } catch (error) {
      console.error('Errore salvataggio risultato Master padel individuale', error);
      setMasterResultForm(previous => ({ ...previous, error: 'Salvataggio non riuscito. Riprova.' }));
    } finally {
      setIsSavingMaster(false);
    }
  };

  const handleResetMasterResult = async (match: SummerRankingMasterMatch) => {
    if (!rankingData.padelIndividualMaster?.matches || !rankingData.padelIndividualMaster.bracket) return;
    try {
      const nextMatches = rankingData.padelIndividualMaster.matches.map(item =>
        item.id === match.id
          ? {
            ...item,
            score1: null,
            score2: null,
            status: item.slotId || item.scheduledTime ? 'scheduled' as const : 'pending' as const,
            completedAt: undefined,
          }
          : item,
      );
      const nextBracket = recomputePadelIndividualMasterBracket({
        ...rankingData.padelIndividualMaster.bracket,
        matches: rankingData.padelIndividualMaster.bracket.matches.map(item =>
          item.id === match.id
            ? { ...item, score1: null, score2: null, winnerId: null }
            : item,
        ),
      });
      await onSaveRankingData({
        ...rankingData,
        padelIndividualMaster: {
          ...rankingData.padelIndividualMaster,
          bracket: nextBracket,
          matches: syncPadelIndividualMasterMatches(nextBracket, nextMatches),
        },
      });
      setMasterFeedback('Risultato Master ripristinato.');
      if (masterResultForm.matchId === match.id) setMasterResultForm(createInitialMasterResultForm());
    } catch (error) {
      console.error('Errore ripristino risultato Master padel individuale', error);
      setMasterFeedback('Ripristino non riuscito. Riprova.');
    }
  };

  const updateRulesConfig = (key: keyof SummerRankingRulesConfig, rawValue: string) => {
    const parsed = Number(rawValue);
    if (!Number.isNaN(parsed)) {
      setRulesConfigForm(previous => ({ ...previous, [key]: parsed }));
    }
    setRulesSettingsError(null);
    setRulesSettingsSuccess(null);
  };

  const toggleRulesConfigFlag = (key: 'participationBonusEnabled' | 'participationMonthlyCapUnlimited' | 'wonGamesBonusEnabled' | 'wonGamesCapUnlimited') => {
    setRulesConfigForm(previous => ({ ...previous, [key]: !previous[key] }));
    setRulesSettingsError(null);
    setRulesSettingsSuccess(null);
  };

  const resetRulesSettings = () => {
    setRulesConfigForm(effectiveConfig);
    setRulesSettingsError(null);
    setRulesSettingsSuccess(null);
  };

  const persistAvailabilityEntries = async (entries: AvailabilityFormState['entries']) => {
    if (!currentPlayer) return;
    const nextAvailabilities = { ...(rankingData.availabilities ?? {}) };
    const nextAvailability = buildAvailabilityPayload(entries);

    if (nextAvailability) nextAvailabilities[currentPlayer.id] = nextAvailability;
    else delete nextAvailabilities[currentPlayer.id];

    setIsSavingAvailability(true);
    setAvailabilityError(null);
    try {
      await onSaveRankingData({
        ...rankingData,
        availabilities: nextAvailabilities,
      });
      setAvailabilityForm({
        entries: nextAvailability?.entries ?? [],
        isEditorOpen: false,
        editingEntryId: null,
        draft: createEmptyAvailabilityDraft(),
      });
    } catch (error) {
      console.error('Errore durante il salvataggio delle disponibilità:', error);
      setAvailabilityError('Non è stato possibile salvare le disponibilità. Riprova.');
    } finally {
      setIsSavingAvailability(false);
    }
  };

  const handleSubmitAvailabilityEntry = async () => {
    const days = getNormalizedDays(availabilityForm.draft.days);
    const periods = getNormalizedPeriods(availabilityForm.draft.periods);

    if (days.length === 0) {
      setAvailabilityError('Seleziona almeno un giorno.');
      return;
    }

    if (availabilityForm.draft.status === 'available' && periods.length === 0) {
      setAvailabilityError('Seleziona almeno una fascia oraria per una disponibilità disponibile.');
      return;
    }

    const nextEntry = {
      id: availabilityForm.editingEntryId ?? generateId('availability'),
      status: availabilityForm.draft.status,
      days,
      periods: availabilityForm.draft.status === 'available' ? periods : [],
    };

    const nextEntries = availabilityForm.editingEntryId
      ? availabilityForm.entries.map(entry => (entry.id === availabilityForm.editingEntryId ? nextEntry : entry))
      : [...availabilityForm.entries, nextEntry];

    await persistAvailabilityEntries(nextEntries);
  };

  const handleDeleteAvailabilityEntry = async (entryId: string) => {
    await persistAvailabilityEntries(availabilityForm.entries.filter(entry => entry.id !== entryId));
  };

  const handleClearAvailabilityEntries = async () => {
    await persistAvailabilityEntries([]);
  };

  const handleSaveRulesSettings = async () => {
    if (rulesConfigForm.masterSize % 2 !== 0) {
      setRulesSettingsError('La dimensione del Master deve essere un numero pari di giocatori.');
      return;
    }
    if (rulesConfigForm.diffBandMediumMax < rulesConfigForm.diffBandLowMax) {
      setRulesSettingsError('La soglia della fascia media deve essere maggiore o uguale a quella della fascia equilibrata.');
      return;
    }
    setIsSavingRulesSettings(true);
    setRulesSettingsError(null);
    setRulesSettingsSuccess(null);
    try {
      await onSaveRankingData({
        ...rankingData,
        rulesConfig: normalizePadelIndividualRulesConfig(rulesConfigForm),
      });
      setRulesSettingsSuccess('Impostazioni salvate con successo. La classifica è stata aggiornata.');
    } catch (error) {
      console.error('Errore salvataggio impostazioni Paitone Arena League', error);
      setRulesSettingsError('Salvataggio non riuscito. Riprova.');
    } finally {
      setIsSavingRulesSettings(false);
    }
  };

  const hasRulesSettingsChanges = useMemo(
    () => JSON.stringify(normalizePadelIndividualRulesConfig(rulesConfigForm)) !== JSON.stringify(effectiveConfig),
    [effectiveConfig, rulesConfigForm],
  );

  const effectiveRulesText = useMemo(
    () => generatePadelIndividualRulesText(effectiveConfig),
    [effectiveConfig],
  );

  const pairOptions = autoQualifiedIds.map(playerId => playerMap.get(playerId)).filter(Boolean) as Player[];
  const renderPlayerContacts = (player: Player) => {
    const whatsappPhone = player.phone?.replace(/[^0-9]/g, '') ?? '';
    const telPhone = player.phone?.replace(/[^\d+]/g, '') ?? '';
    return whatsappPhone ? (
      <div className="flex flex-wrap gap-2">
        <a href={`tel:${telPhone}`} className="inline-flex items-center gap-2 rounded-lg bg-tertiary px-3 py-2 text-sm font-semibold" aria-label={`Chiama ${player.name}`}>
          <PhoneIcon className="w-4 h-4" /> Chiama
        </a>
        <a href={`https://wa.me/${whatsappPhone}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-lg bg-green-600 hover:bg-green-700 px-3 py-2 text-sm font-semibold text-white" aria-label={`WhatsApp ${player.name}`}>
          <WhatsAppIcon className="w-4 h-4" /> WhatsApp
        </a>
        <button type="button" onClick={() => onPlayerContact(player)} className="rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-white">Contatta</button>
      </div>
    ) : <span className="text-sm text-text-secondary">Numero non disponibile</span>;
  };
  const getMasterStatus = (entry: typeof ranking[number]) => entry.qualifiedForMaster
    ? 'Qualificato al Master'
    : entry.eligibleForMaster ? 'In corsa per il Master' : `Minimo ${effectiveConfig.masterMinMatches} partite`;
  const renderAvailability = (playerId: string) =>
    <PadelAvailabilitySummary availability={rankingData.availabilities?.[playerId]} />;
  const openBooking = (opponentId?: string) => {
    resetMatchForm();
    setMatchForm(previous => ({ ...previous, mode: 'booking', team2Player1Id: opponentId ?? '' }));
    setActiveTab('matches');
    setIsMatchFormOpen(true);
  };
  const renderClubContacts = () => (
    <div className="flex flex-wrap justify-end gap-2">
      <a href="tel:+393896556476" className="inline-flex items-center gap-2 bg-tertiary hover:bg-tertiary/80 text-text-primary font-bold px-4 py-2 rounded-lg"><PhoneIcon className="w-5 h-5" />Chiama circolo</a>
      <a href="https://wa.me/393896556476" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 bg-green-600 hover:bg-green-700 text-white font-bold px-4 py-2 rounded-lg"><WhatsAppIcon className="w-5 h-5" />Contatta circolo</a>
    </div>
  );
  const getPlayerBand = (entry: typeof ranking[number]) => {
    if (!currentPlayerRankingEntry || entry.player.id === loggedInPlayerId) return null;
    const band = getPadelIndividualDiffBand(Math.abs(currentPlayerRankingEntry.points - entry.points), effectiveConfig);
    return band === 'balanced' ? 'low' : band;
  };
  const getPlayerRowClass = (entry: typeof ranking[number]) => entry.player.id === loggedInPlayerId
    ? 'bg-accent/20 ring-2 ring-inset ring-accent/70 border-l-4 border-accent'
    : getPlayerBand(entry) ? getOpponentBandRowClass(getPlayerBand(entry)!) : '';
  const renderRecentForm = (playerId: string) => {
    const history = playerHistories.get(playerId) ?? [];
    return <span className="font-mono text-xs tracking-wide">{history.length ? history.slice(-5).map(item => item.breakdown.outcome === 'win' ? 'W' : 'L').join(' ') : '—'}</span>;
  };
  const renderPlayerTrend = (playerId: string) => {
    const lastPoints = playerHistories.get(playerId)?.at(-1)?.breakdown.totalPoints ?? 0;
    return <span className="flex items-center gap-1 text-xs text-text-secondary font-normal mt-1">
      {lastPoints > 0 ? <ArrowUpIcon className="w-4 h-4 text-green-400" /> : lastPoints < 0 ? <ArrowDownIcon className="w-4 h-4 text-red-400" /> : <span>•</span>}
      trend recente
    </span>;
  };
  const renderLastMatchPoints = (playerId: string) => {
    const last = playerHistories.get(playerId)?.at(-1);
    return last ? <div className="text-xs text-text-secondary space-y-1">
      <div>Risultato ({last.breakdown.outcome === 'win' ? 'Vittoria' : 'Sconfitta'}): {last.breakdown.resultPoints} pt</div>
      <div>Game fatti: {last.breakdown.teamSide === 1 ? last.match.score1 : last.match.score2} (+{last.breakdown.wonGamesPoints} pt)</div>
      <div>Partecipazione: +{last.breakdown.participationPoints} pt</div>
      <div className="border-t border-tertiary/50 pt-1 font-semibold text-text-primary">Totale: {last.breakdown.totalPoints > 0 ? '+' : ''}{last.breakdown.totalPoints} pt</div>
    </div> : <span className="text-xs text-text-secondary">Nessuna partita completata</span>;
  };
  const renderPlayerSlots = (entry: typeof ranking[number]) => (
    <div className="text-xs text-text-secondary space-y-1">
      <div>{visibleMatches.filter(match => match.status === 'scheduled' && matchIncludesPlayer(match, entry.player.id)).length} prenotazioni attive</div>
      <div>Ultima: {entry.lastMatchAt ? formatDateTime(entry.lastMatchAt) : 'Nessuna'}</div>
    </div>
  );
  const renderRankingActions = (entry: typeof ranking[number]) => (
    <div className="space-y-2">
      <button type="button" onClick={() => setSelectedPlayerId(entry.player.id)} className="px-3 py-2 rounded-lg bg-tertiary text-sm font-semibold">Profilo e statistiche</button>
      {renderPlayerContacts(entry.player)}
      {(isOrganizer || currentPlayer && entry.player.id !== loggedInPlayerId) && (
        <button type="button" onClick={() => openBooking(entry.player.id)} className="px-3 py-2 rounded-lg bg-accent text-white text-sm font-semibold">Crea partita</button>
      )}
    </div>
  );
  const renderMatchActions = (match: Match) => (
    <div className="flex flex-wrap gap-2">
      {matchBreakdowns.has(match.id) && (
        <button onClick={() => {
          setSelectedMatchId(match.id);
          requestAnimationFrame(() => pointsRef.current?.scrollIntoView({ block: 'start', behavior: 'instant' }));
        }} className="px-3 py-1 rounded bg-accent text-white text-xs font-semibold">Dettaglio punti</button>
      )}
      {canManageMatch(match, isOrganizer, loggedInPlayerId) && (
        <>
          <button disabled={isSavingMatch} onClick={() => handleEditMatch(match)} className="px-3 py-1 rounded bg-tertiary text-text-primary text-xs font-semibold">{match.status === 'completed' ? 'Modifica risultato' : 'Inserisci risultato'}</button>
          {match.status !== 'completed' && (
            <button disabled={isSavingMatch} onClick={() => handleEditMatch(match, 'booking')} className="px-3 py-1 rounded bg-highlight text-white text-xs font-semibold">{match.status === 'scheduled' ? 'Modifica prenotazione' : 'Prenota partita'}</button>
          )}
          {match.status === 'completed' && (
            <button disabled={isSavingMatch} onClick={() => handleResetMatchResult(match)} className="px-3 py-1 rounded bg-primary border border-tertiary text-text-primary text-xs font-semibold">Elimina risultato</button>
          )}
          <button disabled={isSavingMatch} onClick={() => handleDeleteMatch(match)} className="px-3 py-1 rounded bg-red-600 text-white text-xs font-semibold">{match.status === 'scheduled' ? 'Annulla prenotazione' : 'Elimina partita'}</button>
        </>
      )}
    </div>
  );
  const renderMatchContacts = (match: Match) => match.status === 'scheduled' && canManageMatch(match, isOrganizer, loggedInPlayerId) ? (
    <div className="space-y-2">
      {[...getPadelIndividualTeamPlayerIds(match, 1), ...getPadelIndividualTeamPlayerIds(match, 2)]
        .filter(id => id !== loggedInPlayerId)
        .map(id => {
          const player = playerMap.get(id);
          return player ? <div key={id} className="flex flex-wrap items-center gap-2 text-sm"><span>{player.name}</span>{renderPlayerContacts(player)}</div> : null;
        })}
    </div>
  ) : null;
  const renderMatchStatus = (match: Match) => (
    <span className={`inline-flex px-2.5 py-1 rounded text-xs font-semibold ${match.status === 'completed' ? 'bg-green-600 text-white' : match.status === 'scheduled' ? 'bg-accent/20 text-accent' : 'bg-tertiary text-text-secondary'}`}>
      {match.status === 'completed' ? 'Completata' : match.status === 'scheduled' ? 'Prenotata' : 'Da organizzare'}
    </span>
  );
  const renderMatchPoints = (match: Match) => (
    <div className="space-y-1 text-xs mt-2">
      {matchBreakdowns.get(match.id)?.players.map(player => (
        <div key={player.playerId} className={player.totalPoints >= 0 ? 'text-green-400' : 'text-red-400'}>
          {playerMap.get(player.playerId)?.name ?? player.playerId} {player.totalPoints > 0 ? '+' : ''}{player.totalPoints} pt
        </div>
      ))}
    </div>
  );

  return (
    <div ref={sectionRef} className="min-w-0 space-y-4 sm:space-y-6 scroll-mt-4">
      <div className="overflow-hidden rounded-2xl border border-tertiary/40 bg-gradient-to-br from-secondary via-secondary to-primary/70 p-4 shadow-lg sm:p-6">
        <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold text-accent">{title ?? PADEL_INDIVIDUAL_RANKING_NAME}</h2>
            <p className="text-text-secondary mt-1">{description ?? 'Paitone Arena League con partner liberi, bonus e Master finale.'}</p>
          </div>
          <div className="inline-flex w-fit items-center rounded-full border border-tertiary/50 bg-primary/50 px-3 py-1.5 text-xs font-semibold text-text-secondary sm:text-sm">
            {confirmedPlayers.length} partecipanti • {visibleMatches.length} partite registrate
          </div>
        </div>
        <TournamentTabBar
          className="mt-4 sm:mt-6"
          ariaLabel="Sezioni Paitone Arena League"
          activeTab={activeTab}
          onSelect={setActiveTab}
          tabs={([
            ['ranking', 'Ranking'],
            ['matches', 'Partite'],
            ['master', 'Master finale'],
            ['availability', 'Disponibilità'],
            ['rules', 'Regolamento'],
            ...(isOrganizer ? [['settings', 'Impostazioni'] as [ActiveTab, string]] : []),
            ['players', 'Giocatori'],
          ] as Array<[ActiveTab, string]>).map(([id, label]) => ({ id, label }))}
        />
      </div>

      {activeTab === 'ranking' && (
        <div className="space-y-4 sm:space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
            <div className="rounded-2xl border border-tertiary/40 bg-gradient-to-br from-secondary to-primary/50 p-4 shadow-lg sm:p-5">
              <div className="text-sm text-text-secondary">Leader attuale</div>
              <div className="text-xl font-bold mt-2">{awards.rankingKing?.player.name ?? 'Nessuno'}</div>
              <div className="text-accent font-semibold mt-1">{awards.rankingKing?.points ?? 0} pt</div>
            </div>
            <div className="rounded-2xl border border-tertiary/40 bg-gradient-to-br from-secondary to-primary/50 p-4 shadow-lg sm:p-5">
              <div className="text-sm text-text-secondary">Master finale</div>
              <div className="text-xl font-bold mt-2">{autoQualifiedIds.length}/{effectiveConfig.masterSize} qualificati</div>
              <div className="text-text-secondary mt-1">Top {effectiveConfig.masterSize} con almeno {effectiveConfig.masterMinMatches} partite.</div>
            </div>
            <div className="rounded-2xl border border-tertiary/40 bg-gradient-to-br from-secondary to-primary/50 p-4 shadow-lg sm:p-5">
              <div className="text-sm text-text-secondary">Partite in programma</div>
              <div className="text-xl font-bold mt-2">{visibleMatches.filter(match => match.status === 'scheduled').length}</div>
              <div className="text-text-secondary mt-1">Prenotazioni attive nel calendario ranking.</div>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
            <div className="rounded-2xl border border-tertiary/40 bg-gradient-to-br from-secondary to-primary/50 p-4 shadow-lg sm:p-5">
              <div className="text-sm text-text-secondary">Premio fedeltà</div>
              <div className="text-xl font-bold mt-2">{awards.fidelityLeaders.map(entry => entry.player.name).join(', ') || 'Nessuno'}</div>
              <div className="text-text-secondary mt-1">Più partite giocate</div>
            </div>
            <div className="rounded-2xl border border-tertiary/40 bg-gradient-to-br from-secondary to-primary/50 p-4 shadow-lg sm:p-5">
              <div className="text-sm text-text-secondary">Social player</div>
              <div className="text-xl font-bold mt-2">{awards.socialLeaders.map(entry => entry.player.name).join(', ') || 'Nessuno'}</div>
              <div className="text-text-secondary mt-1">Più compagni diversi</div>
            </div>
            <div className="rounded-2xl border border-tertiary/40 bg-gradient-to-br from-secondary to-primary/50 p-4 shadow-lg sm:p-5">
              <div className="text-sm text-text-secondary">Coppia campione</div>
              <div className="text-xl font-bold mt-2">
                {awards.championPair ? getPadelIndividualPairName(awards.championPair, playerMap) : 'Master non concluso'}
              </div>
              <div className="text-text-secondary mt-1">Vincitori della finale Master</div>
            </div>
          </div>

          {renderClubContacts()}
          <div className="bg-secondary rounded-2xl border border-tertiary/40 shadow-lg p-4 sm:p-5 space-y-4">
            <div>
              <h3 className="text-lg font-bold text-accent">Ricerca e filtri ranking</h3>
              <p className="text-sm text-text-secondary mt-1">Cerca giocatori per nome, filtra per punti e disponibilità.</p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <label className="flex-1 text-xs font-semibold text-text-secondary">
                Cerca giocatore
                <input type="search" value={rankingSearchInput} onChange={event => setRankingSearchInput(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') setRankingSearch(rankingSearchInput); }} placeholder="Nome o ID giocatore" className="mt-1 w-full bg-primary border border-tertiary rounded-lg px-3 py-2 text-sm text-text-primary" />
              </label>
              <button type="button" onClick={() => setRankingSearch(rankingSearchInput)} className="w-full px-4 py-2 rounded-lg bg-gradient-to-r from-indigo-500 to-purple-500 text-white font-semibold text-sm shadow-sm sm:w-auto">Cerca</button>
            </div>
            <div>
              <div className="flex items-center justify-between mb-2 text-xs font-semibold">
                <span className="text-text-secondary">Punti classifica</span>
                <span className="text-accent">{effectiveRangeMin} – {effectiveRangeMax} <span className="text-text-secondary">/ {maxPossiblePoints}</span></span>
              </div>
              <div className="relative h-8 flex items-center px-1">
                <div className="absolute left-1 right-1 h-1 bg-tertiary rounded" />
                <div className="absolute h-1 bg-accent rounded" style={{
                  left: `calc(${maxPossiblePoints > minPossiblePoints ? (effectiveRangeMin - minPossiblePoints) / (maxPossiblePoints - minPossiblePoints) * 100 : 0}% + 4px)`,
                  right: `calc(${maxPossiblePoints > minPossiblePoints ? (maxPossiblePoints - effectiveRangeMax) / (maxPossiblePoints - minPossiblePoints) * 100 : 0}% + 4px)`,
                }} />
                <input aria-label="Punti minimi" type="range" className="dual-range" min={minPossiblePoints} max={maxPossiblePoints} step="0.1" value={effectiveRangeMin} onChange={event => setRankingRangeMin(Math.min(Number(event.target.value), effectiveRangeMax))} />
                <input aria-label="Punti massimi" type="range" className="dual-range" min={minPossiblePoints} max={maxPossiblePoints} step="0.1" value={effectiveRangeMax} onChange={event => setRankingRangeMax(Math.max(Number(event.target.value), effectiveRangeMin))} />
              </div>
            </div>
            <div>
              <div className="text-xs font-semibold text-text-secondary mb-2">Giorni disponibili</div>
              <div className="flex flex-wrap gap-2">{AVAILABILITY_DAYS.map(day => (
                <button key={day.value} type="button" aria-pressed={filterAvailDays.includes(day.value)} onClick={() => setFilterAvailDays(previous => toggleArrayValue(previous, day.value))} className={`px-3 py-1 rounded-lg border text-xs font-semibold ${filterAvailDays.includes(day.value) ? 'bg-highlight text-white border-highlight' : 'bg-primary border-tertiary text-text-primary'}`}>{day.shortLabel}</button>
              ))}</div>
            </div>
            <div>
              <div className="text-xs font-semibold text-text-secondary mb-2">Fasce orarie</div>
              <div className="flex flex-wrap gap-2">{AVAILABILITY_PERIODS.map(period => (
                <button key={period.value} type="button" aria-pressed={filterAvailPeriods.includes(period.value)} onClick={() => setFilterAvailPeriods(previous => toggleArrayValue(previous, period.value))} className={`px-3 py-1 rounded-lg border text-xs font-semibold ${filterAvailPeriods.includes(period.value) ? 'bg-highlight text-white border-highlight' : 'bg-primary border-tertiary text-text-primary'}`}>{period.label}</button>
              ))}</div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm text-text-secondary">{filteredRanking.length} risultati su {ranking.length}</span>
              <button type="button" onClick={resetRankingFilters} disabled={!hasActiveRankingFilters} className="px-3 py-2 rounded bg-tertiary text-text-primary text-xs font-semibold disabled:opacity-50">Reset filtri</button>
            </div>
          </div>
          {currentPlayerRankingEntry && !filteredRanking.some(entry => entry.player.id === loggedInPlayerId) && (
            <div className="bg-accent/15 border border-accent/50 rounded-xl p-4">
              <div className="text-xs font-semibold text-accent uppercase">La tua posizione reale</div>
              <p className="mt-2">#{currentPlayerRankingEntry.rank} · {currentPlayerRankingEntry.player.name} · {currentPlayerRankingEntry.points} pt</p>
            </div>
          )}
          <div className="bg-secondary rounded-2xl border border-tertiary/40 shadow-lg p-4 sm:p-6 space-y-4">
            {currentPlayerRankingEntry && (
              <div className="space-y-2 text-xs text-text-secondary">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-semibold">Fascia avversario:</span>
                  {([
                    ['low', `Pari livello (0–${effectiveConfig.diffBandLowMax} pt di differenza)`],
                    ['medium', `Medio livello (${effectiveConfig.diffBandLowMax + 1}–${effectiveConfig.diffBandMediumMax} pt di differenza)`],
                    ['high', `Alto livello (${effectiveConfig.diffBandMediumMax + 1}+ pt di differenza)`],
                  ] as const).map(([band, label]) => <span key={band} className="flex items-center gap-1.5"><span className={`inline-block h-3 w-3 rounded-sm ${OPPONENT_BAND_STYLES[band].legend}`} />{label}</span>)}
                </div>
                <p>Confronto individuale indicativo: nel padel i punti sfida dipendono dalla somma dei punti delle due coppie.</p>
              </div>
            )}
            <div className="sm:hidden space-y-3">
              {filteredRanking.map(entry => (
                <article key={entry.player.id} ref={entry.player.id === loggedInPlayerId ? currentPlayerMobileRowRef : undefined} style={entry.player.id === loggedInPlayerId ? { scrollMarginTop: SUMMER_RANKING_ROW_SCROLL_MARGIN } : undefined} className={`rounded-2xl border border-tertiary/50 p-4 shadow-sm space-y-3 ${getPlayerRowClass(entry)}`}>
                  <div className="flex items-start gap-3">
                    <img src={entry.player.avatar} alt="" className="w-10 h-10 rounded-full object-cover" />
                    <div className="min-w-0 flex-1">
                      <button type="button" onClick={() => setSelectedPlayerId(entry.player.id)} className="font-semibold text-left hover:underline break-words">{entry.rank}. {entry.player.name}</button>
                      {entry.player.id === loggedInPlayerId && <span className="ml-2 text-xs text-accent">Tu</span>}
                      <div className="text-xs text-text-secondary">Base {entry.startingPoints} pt</div>
                    </div>
                    <strong className="text-accent shrink-0">{entry.points} pt</strong>
                  </div>
                  {renderPlayerTrend(entry.player.id)}
                  <div className="grid grid-cols-3 gap-2 text-center text-xs sm:text-sm">
                    <div className="rounded-xl bg-primary/60 p-2 text-text-secondary">Partite<strong className="mt-1 block text-base text-text-primary">{entry.matchesPlayed}</strong></div>
                    <div className="rounded-xl bg-green-500/10 p-2 text-green-300">Vinte<strong className="mt-1 block text-base">{entry.wins}</strong></div>
                    <div className="rounded-xl bg-red-500/10 p-2 text-red-300">Perse<strong className="mt-1 block text-base">{entry.losses}</strong></div>
                  </div>
                  <div className="text-xs text-text-secondary">
                    Presenza +{entry.participationBonus} pt · Game +{entry.wonGamesBonus} pt · {entry.distinctPartners} compagni diversi
                  </div>
                  <div>Serie: {renderRecentForm(entry.player.id)}</div>
                  {renderLastMatchPoints(entry.player.id)}
                  {renderPlayerSlots(entry)}
                  {renderAvailability(entry.player.id)}
                  <div className="text-xs text-accent">{getMasterStatus(entry)}</div>
                  {renderRankingActions(entry)}
                </article>
              ))}
            </div>
            <div className="hidden sm:block overflow-x-auto">
            <table className="w-full min-w-[1120px] text-sm">
              <thead>
                <tr className="text-left text-text-secondary border-b border-tertiary/50">
                  <th className="py-3 pr-3">Rank</th>
                  <th className="py-3 pr-3">Giocatore</th>
                  <th className="py-3 pr-3">Punti</th>
                  {currentPlayerRankingEntry && <th className="py-3 pr-3">Punti sfida (base)</th>}
                  <th className="py-3 pr-3">Serie</th>
                  <th className="py-3 pr-3">Partite</th>
                  <th className="py-3 pr-3">Bonus/Malus</th>
                  <th className="py-3 pr-3">Slot</th>
                  <th className="py-3 pr-3">Disponibilità</th>
                  <th className="py-3 pr-3">Compagni diversi</th>
                  <th className="py-3">Master</th>
                  <th className="py-3 pl-3">Azioni</th>
                </tr>
              </thead>
              <tbody>
                {filteredRanking.map(entry => (
                  <tr key={entry.player.id} ref={entry.player.id === loggedInPlayerId ? currentPlayerDesktopRowRef : undefined} style={entry.player.id === loggedInPlayerId ? { scrollMarginTop: SUMMER_RANKING_ROW_SCROLL_MARGIN } : undefined} className={`border-b border-tertiary/40 last:border-0 align-top transition-colors ${getPlayerRowClass(entry)}`}>
                    <td className="py-3 pr-3 font-semibold">{entry.rank}</td>
                    <td className="py-3 pr-3">
                      <img src={entry.player.avatar} alt="" className="w-7 h-7 rounded-full object-cover inline-block mr-2" />
                      <button type="button" onClick={() => setSelectedPlayerId(entry.player.id)} className="font-semibold text-text-primary text-left hover:underline">{entry.player.name}</button>
                      {entry.player.id === loggedInPlayerId && <span className="ml-2 text-xs text-accent">Tu</span>}
                      <div className="text-xs text-text-secondary">Start {entry.startingPoints} pt</div>
                    </td>
                    <td className="py-3 pr-3 font-bold text-accent">{entry.points}{renderPlayerTrend(entry.player.id)}</td>
                    {currentPlayerRankingEntry && (
                      <td className="py-3 pr-3 text-xs text-text-secondary">{entry.player.id === loggedInPlayerId ? 'Tu' : <button type="button" onClick={() => openBooking(entry.player.id)} className="text-accent hover:underline">Scegli le coppie per il calcolo</button>}</td>
                    )}
                    <td className="py-3 pr-3">{renderRecentForm(entry.player.id)}</td>
                    <td className="py-3 pr-3">{entry.matchesPlayed} giocate<div className="text-xs text-text-secondary mt-1">{entry.wins}V · {entry.losses}P</div></td>
                    <td className="py-3 pr-3">{renderLastMatchPoints(entry.player.id)}</td>
                    <td className="py-3 pr-3">{renderPlayerSlots(entry)}</td>
                    <td className="py-3 pr-3">{renderAvailability(entry.player.id)}</td>
                    <td className="py-3 pr-3">{entry.distinctPartners}</td>
                    <td className="py-3">
                      {entry.qualifiedForMaster ? (
                        <span className="inline-flex rounded-full bg-green-500/15 text-green-200 px-2.5 py-1 text-xs font-semibold border border-green-400/30">Qualificato</span>
                      ) : entry.eligibleForMaster ? (
                        <span className="inline-flex rounded-full bg-yellow-500/15 text-yellow-100 px-2.5 py-1 text-xs font-semibold border border-yellow-400/30">In corsa</span>
                      ) : (
                        <span className="inline-flex rounded-full bg-tertiary text-text-secondary px-2.5 py-1 text-xs font-semibold">Minimo {effectiveConfig.masterMinMatches} partite</span>
                      )}
                    </td>
                    <td className="py-3 pl-3 space-y-2">
                      {renderRankingActions(entry)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            {filteredRanking.length === 0 && <p className="py-8 text-center text-text-secondary">{ranking.length === 0 ? 'Nessun partecipante confermato nel ranking.' : 'Nessun giocatore corrisponde alla ricerca.'}</p>}
          </div>
        </div>
      )}

      {activeTab === 'matches' && (
        <div className="space-y-4 sm:space-y-6">
          {!isOrganizer && currentPlayer && (
            <RankingMatchFinder
              currentPlayerId={currentPlayer.id}
              opponents={confirmedPlayers}
              availabilities={rankingData.availabilities}
              onAvailability={() => setActiveTab('availability')}
              onPlayerContact={onPlayerContact}
              onChallenge={playerId => openBooking(playerId)}
              description="Giocatori con almeno un giorno e una fascia oraria in comune con te. Nel ranking Padel a partner liberi la compatibilità è con il singolo avversario: concordate anche la presenza degli altri due giocatori."
            />
          )}
          {matchFeedback && <p role="status" className="rounded-lg border border-tertiary p-3">{matchFeedback}</p>}
          {isMatchFormOpen && <CenteredDialog title={matchForm.mode === 'booking' ? (matchForm.editingMatchId ? 'Modifica prenotazione' : 'Prenota partita') : matchForm.editingMatchId ? 'Modifica risultato' : 'Registra partita'} wide busy={isSavingMatch} onClose={() => setIsMatchFormOpen(false)}>
          <fieldset disabled={isSavingMatch} className="space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <h3 className="text-lg font-bold text-accent">{matchForm.mode === 'booking' ? 'Prenota partita' : 'Registra partita'}</h3>
                <p className="text-sm text-text-secondary">{matchForm.mode === 'booking' ? 'Scegli 4 giocatori, data, luogo e campo già concordati con il circolo. Il salvataggio registra la partita nel calendario e non prenota il campo presso il centro.' : 'Scegli 4 giocatori distinti, inserisci i game e verifica fascia e coppia favorita prima del salvataggio.'}</p>
              </div>
              {matchForm.editingMatchId && (
                <button onClick={() => openBooking()} className="px-3 py-2 rounded bg-tertiary text-text-primary text-sm font-semibold">Nuova partita</button>
              )}
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-text-secondary uppercase tracking-wide">Coppia 1</div>
                    <select value={matchForm.team1Player1Id} onChange={event => setMatchForm(previous => ({ ...previous, team1Player1Id: event.target.value, error: null }))} className="w-full bg-primary border border-tertiary rounded-lg p-2 text-text-primary">
                      <option value="">Seleziona giocatore</option>
                      {confirmedPlayers.map(player => <option key={`t1a-${player.id}`} value={player.id}>{player.name}</option>)}
                    </select>
                    <select value={matchForm.team1Player2Id} onChange={event => setMatchForm(previous => ({ ...previous, team1Player2Id: event.target.value, error: null }))} className="w-full bg-primary border border-tertiary rounded-lg p-2 text-text-primary">
                      <option value="">Seleziona compagno</option>
                      {confirmedPlayers.map(player => <option key={`t1b-${player.id}`} value={player.id}>{player.name}</option>)}
                    </select>
                  </div>
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-text-secondary uppercase tracking-wide">Coppia 2</div>
                    <select value={matchForm.team2Player1Id} onChange={event => setMatchForm(previous => ({ ...previous, team2Player1Id: event.target.value, error: null }))} className="w-full bg-primary border border-tertiary rounded-lg p-2 text-text-primary">
                      <option value="">Seleziona giocatore</option>
                      {confirmedPlayers.map(player => <option key={`t2a-${player.id}`} value={player.id}>{player.name}</option>)}
                    </select>
                    <select value={matchForm.team2Player2Id} onChange={event => setMatchForm(previous => ({ ...previous, team2Player2Id: event.target.value, error: null }))} className="w-full bg-primary border border-tertiary rounded-lg p-2 text-text-primary">
                      <option value="">Seleziona compagno</option>
                      {confirmedPlayers.map(player => <option key={`t2b-${player.id}`} value={player.id}>{player.name}</option>)}
                    </select>
                  </div>
                </div>

                {matchForm.mode === 'result' && <MatchScoreFields names={[getPairNameByIds(previewTeam1, playerMap) || 'Coppia 1', getPairNameByIds(previewTeam2, playerMap) || 'Coppia 2']}
                  scores={[matchForm.score1, matchForm.score2]} disabled={isSavingMatch}
                  onChange={(side, value) => setMatchForm(previous => ({ ...previous, [side === 0 ? 'score1' : 'score2']: value, error: null }))} />}
                {matchForm.mode === 'booking' ? (
                  <PadelBookingDateTime value={matchForm.completedAt} legacyScheduledTime={editingSnapshot.current?.scheduledTime}
                    onChange={value => setMatchForm(previous => ({ ...previous, completedAt: value, error: null }))} />
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-text-secondary mb-1">Data partita</label>
                    <input type="datetime-local" value={matchForm.completedAt} onChange={event => setMatchForm(previous => ({ ...previous, completedAt: event.target.value, error: null }))} className="w-full bg-primary border border-tertiary rounded-lg p-2 text-text-primary" />
                  </div>
                )}
                {matchForm.mode === 'booking' && (
                  <PadelBookingFields location={matchForm.location} field={matchForm.field} legacyMatch={editingSnapshot.current}
                    onChange={(key, value) => setMatchForm(previous => ({ ...previous, [key]: value, ...(key === 'location' ? { field: '' } : {}), error: null }))} />
                )}

                {matchForm.error && <div className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-200">{matchForm.error}</div>}
                {matchFeedback && <div className="rounded-lg border border-green-400/30 bg-green-500/10 px-3 py-2 text-sm text-green-200">{matchFeedback}</div>}

                <div className="flex flex-wrap gap-3">
                  <button
                    onClick={handleSaveMatch}
                    disabled={isSavingMatch || !canSubmitMatch}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded bg-accent text-white font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <PlusIcon className="w-4 h-4" />
                    {isSavingMatch ? 'Salvataggio...' : matchForm.mode === 'booking' ? 'Salva prenotazione' : matchForm.editingMatchId ? 'Aggiorna risultato' : 'Salva risultato'}
                  </button>
                  {!canSubmitMatch && (
                    <span className="text-sm text-text-secondary">Accedi come organizzatore o come giocatore iscritto per registrare una partita.</span>
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-tertiary/50 bg-gradient-to-br from-primary/60 to-secondary/70 p-4 shadow-sm space-y-3">
                <div className="text-sm font-semibold text-text-secondary uppercase tracking-wide">Anteprima fascia</div>
                {previewInfo ? (
                  <>
                    <div className="flex flex-wrap gap-2">
                      <span className={`inline-flex rounded-full border px-3 py-1 text-sm font-semibold ${getPadelIndividualBandTone(previewInfo.band)}`}>{getPadelIndividualBandLabel(previewInfo.band)}</span>
                      <span className="inline-flex rounded-full border border-tertiary px-3 py-1 text-sm font-semibold text-text-primary">Differenza {previewInfo.difference} pt</span>
                    </div>
                    <div className="space-y-2 text-sm">
                      <div>
                        <div className="text-text-secondary">Coppia 1</div>
                        <div className="font-semibold text-text-primary">{getPairNameByIds(previewTeam1, playerMap)}</div>
                        <div className="text-accent">Totale pre-partita: {previewInfo.team1Total} pt</div>
                      </div>
                      <div>
                        <div className="text-text-secondary">Coppia 2</div>
                        <div className="font-semibold text-text-primary">{getPairNameByIds(previewTeam2, playerMap)}</div>
                        <div className="text-accent">Totale pre-partita: {previewInfo.team2Total} pt</div>
                      </div>
                    </div>
                    <div className="rounded-lg border border-tertiary/40 bg-secondary/60 px-3 py-2 text-sm text-text-primary">
                      <span className="text-text-secondary">Favorita:</span> {getPadelIndividualFavoritePairText(previewInfo, previewTeam1, previewTeam2, playerMap)}
                    </div>
                    <div className="space-y-2 text-sm">
                      <div className="text-text-secondary">Punti sfida (base, esclusi bonus)</div>
                      {([1, 2] as const).map(side => (
                        <div key={side} className="flex flex-wrap items-center gap-2">
                          <span>Coppia {side}:</span>
                          <span className="rounded border border-green-400/40 bg-green-500/15 px-2 py-1 text-green-400">Vittoria: {getPadelIndividualResultPoints(previewInfo.band, previewInfo.favoriteSide === side, true, effectiveConfig)} pt</span>
                          <span className="rounded border border-red-400/40 bg-red-500/15 px-2 py-1 text-red-400">Sconfitta: {getPadelIndividualResultPoints(previewInfo.band, previewInfo.favoriteSide === side, false, effectiveConfig)} pt</span>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="text-sm text-text-secondary">Seleziona le due coppie per vedere fascia, differenza e pronostico pre-partita.</div>
                )}
              </div>
            </div>
          </fieldset>
          </CenteredDialog>}

          <section aria-label="Partite ranking" className="bg-secondary rounded-2xl border border-tertiary/40 shadow-lg p-4 sm:p-6 space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="tournament-tab-scroll -mx-1 flex gap-2 overflow-x-auto overscroll-x-contain px-1 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0" role="group" aria-label="Filtra partite">
                {([
                  ['booked', isOrganizer ? 'Partite prenotate' : 'Le mie partite prenotate'],
                  ...(!isOrganizer ? [['completed_mine', 'Le mie partite completate']] : []),
                  ['all', 'Tutte le partite'],
                ] as Array<[PadelIndividualMatchesTab, string]>).map(([tab, label]) => (
                  <button key={tab} type="button" aria-pressed={matchesSubTab === tab} onClick={() => { setMatchesSubTab(tab); setSelectedMatchId(null); }}
                    className={`min-h-11 shrink-0 whitespace-nowrap rounded-xl border px-3 py-2 text-sm font-semibold transition-colors ${matchesSubTab === tab ? 'border-accent/40 bg-gradient-to-r from-indigo-500 to-purple-500 text-white shadow-sm' : 'border-tertiary/50 bg-primary/60 text-text-secondary'}`}>{label}</button>
                ))}
              </div>
              <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
                {renderClubContacts()}
                <button type="button" disabled={(!isOrganizer && !currentPlayer) || isSavingMatch} onClick={() => openBooking()}
                  className="min-h-11 w-full rounded-xl bg-gradient-to-r from-indigo-500 to-purple-500 px-4 py-2 font-bold text-white shadow-sm disabled:opacity-50 sm:w-auto">Crea partita</button>
              </div>
            </div>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <h3 className="text-lg font-bold text-accent">{matchesSubTab === 'booked' ? 'Partite prenotate' : matchesSubTab === 'completed_mine' ? 'Le mie partite completate' : 'Tutte le partite'}</h3>
                <p className="text-sm text-text-secondary">Consulta prenotazioni, risultati e dettagli punti dei quattro giocatori.</p>
              </div>
              {selectedMatchBreakdown && (
                <button onClick={() => setSelectedMatchId(null)} className="px-3 py-2 rounded bg-tertiary text-text-primary text-sm font-semibold">Chiudi dettaglio punti</button>
              )}
            </div>

            <div className="sm:hidden space-y-3">
              {visibleMatchCards.map(({ match, breakdown, team1Name, team2Name, favoriteLabel }) => {
                return (
                  <div key={match.id} className="rounded-2xl border border-tertiary/50 bg-gradient-to-br from-primary/60 to-secondary/70 p-4 shadow-sm space-y-3">
                    <div className="flex flex-col gap-3">
                      <div>
                        <div className="font-semibold text-text-primary">{team1Name} vs {team2Name}</div>
                        <div className="text-sm text-text-secondary mt-1">{formatDateTime(match.completedAt ?? match.scheduledTime)}</div>
                        <div className="text-sm text-text-secondary">{[match.location, match.field].filter(Boolean).join(' · ')}</div>
                        <div className="mt-2">{renderMatchStatus(match)}</div>
                        {match.status === 'completed' && <div className="text-sm font-semibold mt-1">{match.score1} - {match.score2}</div>}
                        {renderMatchPoints(match)}
                      </div>
                      <div className="[&_button]:min-h-11 [&_button]:flex-1 [&_button]:justify-center">{renderMatchActions(match)}</div>
                    </div>
                    {renderMatchContacts(match)}
                    {breakdown && (
                      <div className="flex flex-wrap gap-2 text-xs">
                        <span className={`inline-flex rounded-full border px-2.5 py-1 font-semibold ${getPadelIndividualBandTone(breakdown.band)}`}>{getPadelIndividualBandLabel(breakdown.band)}</span>
                        <span className="inline-flex rounded-full border border-tertiary px-2.5 py-1 font-semibold text-text-primary">Favorita: {favoriteLabel ?? 'Nessuna'}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full min-w-[980px] text-sm">
                <thead><tr className="text-left text-text-secondary border-b border-tertiary/50">
                  <th className="py-3 pr-3">Partita</th><th className="py-3 pr-3">Stato</th><th className="py-3 pr-3">Slot</th><th className="py-3 pr-3">Risultato</th><th className="py-3 pr-3">Partite giocate</th><th className="py-3 pr-3">Fascia</th><th className="py-3">Azioni</th>
                </tr></thead>
                <tbody>{visibleMatchCards.map(({ match, breakdown, team1Name, team2Name, favoriteLabel }) => (
                  <tr key={match.id} className="border-b border-tertiary/40 last:border-0 align-top">
                    <td className="py-4 pr-3 font-semibold">{team1Name}<div className="text-xs text-text-secondary my-1">vs</div>{team2Name}{match.completedAt && <div className="mt-2 text-xs font-normal text-text-secondary">Conclusa il {formatDateTime(match.completedAt)}</div>}</td>
                    <td className="py-4 pr-3">{renderMatchStatus(match)}</td>
                    <td className="py-4 pr-3 text-text-secondary">{match.scheduledTime ? formatDateTime(match.scheduledTime) : 'Nessuna prenotazione'}<div className="mt-1">{[match.location, match.field].filter(Boolean).join(' · ')}</div></td>
                    <td className="py-4 pr-3 font-semibold">{match.status === 'completed' ? `${match.score1} - ${match.score2}` : '—'}{renderMatchPoints(match)}</td>
                    <td className="py-4 pr-3 text-xs text-text-secondary">{[...getPadelIndividualTeamPlayerIds(match, 1), ...getPadelIndividualTeamPlayerIds(match, 2)].map(id => <div key={id}>{playerMap.get(id)?.name ?? id}: {ranking.find(entry => entry.player.id === id)?.matchesPlayed ?? 0}</div>)}</td>
                    <td className="py-4 pr-3">{breakdown ? <><span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${getPadelIndividualBandTone(breakdown.band)}`}>{getPadelIndividualBandLabel(breakdown.band)}</span><div className="mt-2 text-xs text-text-secondary">Favorita: {favoriteLabel}</div></> : 'Da giocare'}</td>
                    <td className="py-4 space-y-3">{renderMatchActions(match)}{renderMatchContacts(match)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
            {visibleMatchCards.length === 0 && <div className="text-sm text-text-secondary">{matchesSubTab === 'booked' ? 'Nessuna partita prenotata.' : matchesSubTab === 'completed_mine' ? 'Nessuna partita completata.' : 'Nessuna partita registrata.'}</div>}

            {selectedMatchBreakdown && (
              <div ref={pointsRef} className="rounded-xl border border-tertiary/40 bg-primary/30 p-4 overflow-x-auto scroll-mt-4">
                <table className="w-full min-w-[640px] text-sm">
                  <thead>
                    <tr className="text-left text-text-secondary border-b border-tertiary/50">
                      <th className="py-2 pr-3">Giocatore</th>
                      <th className="py-2 pr-3">Esito</th>
                      <th className="py-2 pr-3">Risultato</th>
                      <th className="py-2 pr-3">Partecipazione</th>
                      <th className="py-2 pr-3">Game</th>
                      <th className="py-2">Totale</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedMatchBreakdown.players.map(playerBreakdown => (
                      <tr key={`${selectedMatchBreakdown.matchId}-${playerBreakdown.playerId}`} className="border-b border-tertiary/20 last:border-0">
                        <td className="py-2 pr-3 font-semibold text-text-primary">{playerMap.get(playerBreakdown.playerId)?.name ?? playerBreakdown.playerId}</td>
                        <td className="py-2 pr-3">{playerBreakdown.outcome === 'win' ? 'Vittoria' : 'Sconfitta'}</td>
                        <td className="py-2 pr-3">{playerBreakdown.resultPoints > 0 ? '+' : ''}{playerBreakdown.resultPoints}</td>
                        <td className="py-2 pr-3">+{playerBreakdown.participationPoints}</td>
                        <td className="py-2 pr-3">+{playerBreakdown.wonGamesPoints}</td>
                        <td className="py-2 font-bold text-accent">{playerBreakdown.totalPoints > 0 ? '+' : ''}{playerBreakdown.totalPoints}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {activeTab === 'master' && (
        <div className="space-y-4 sm:space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-secondary rounded-xl p-5 shadow-lg">
              <div className="text-sm text-text-secondary">Qualificati automatici</div>
              <div className="text-xl font-bold mt-2">{autoQualifiedIds.length}/{effectiveConfig.masterSize}</div>
              <div className="text-text-secondary mt-1">Solo chi ha almeno {effectiveConfig.masterMinMatches} partite.</div>
            </div>
            <div className="bg-secondary rounded-xl p-5 shadow-lg">
              <div className="text-sm text-text-secondary">Coppie Master</div>
              <div className="text-xl font-bold mt-2">{masterPairs.length}/{pairCount}</div>
              <div className="text-text-secondary mt-1">Formazione manuale dell’organizzazione.</div>
            </div>
            <div className="bg-secondary rounded-xl p-5 shadow-lg">
              <div className="text-sm text-text-secondary">Stato tabellone</div>
              <div className="text-xl font-bold mt-2">{masterMatches.length > 0 ? 'Generato' : 'Da generare'}</div>
              <div className="text-text-secondary mt-1">Quarter, semifinali e finale a coppie.</div>
            </div>
          </div>

          <div className="bg-secondary rounded-2xl border border-tertiary/40 shadow-lg p-4 sm:p-5 space-y-4">
            <div>
              <h3 className="text-lg font-bold text-accent">Giocatori qualificati al Master</h3>
              <p className="text-sm text-text-secondary">Top {effectiveConfig.masterSize} con almeno {effectiveConfig.masterMinMatches} partite giocate.</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
              {autoQualifiedIds.map(playerId => {
                const player = playerMap.get(playerId);
                const rankingEntry = ranking.find(entry => entry.player.id === playerId);
                return (
                  <div key={playerId} className="rounded-lg border border-green-400/30 bg-green-500/10 p-3">
                    <div className="font-semibold text-text-primary">{player?.name ?? playerId}</div>
                    <div className="text-sm text-text-secondary">#{rankingEntry?.rank ?? '—'} • {rankingEntry?.matchesPlayed ?? 0} partite • {rankingEntry?.points ?? 0} pt</div>
                  </div>
                );
              })}
              {autoQualifiedIds.length === 0 && <div className="text-sm text-text-secondary">Nessun giocatore ha ancora i requisiti minimi per il Master.</div>}
            </div>
          </div>

          {isOrganizer && (
            <div className="bg-secondary rounded-2xl border border-tertiary/40 shadow-lg p-4 sm:p-5 space-y-4">
              <div>
                <h3 className="text-lg font-bold text-accent">Forma le coppie del Master</h3>
                <p className="text-sm text-text-secondary">Seleziona manualmente le coppie usando solo i qualificati correnti.</p>
              </div>
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                {pairDrafts.map((draft, index) => (
                  <div key={draft.id} className="rounded-xl border border-tertiary/40 bg-primary/30 p-4 space-y-3">
                    <div className="text-sm font-semibold text-text-secondary">Coppia Master {index + 1}</div>
                    <select value={draft.player1Id} onChange={event => handleUpdatePairDraft(draft.id, 'player1Id', event.target.value)} className="w-full bg-primary border border-tertiary rounded-lg p-2 text-text-primary">
                      <option value="">Seleziona giocatore</option>
                      {pairOptions.map(player => <option key={`${draft.id}-p1-${player.id}`} value={player.id}>{player.name}</option>)}
                    </select>
                    <select value={draft.player2Id} onChange={event => handleUpdatePairDraft(draft.id, 'player2Id', event.target.value)} className="w-full bg-primary border border-tertiary rounded-lg p-2 text-text-primary">
                      <option value="">Seleziona compagno</option>
                      {pairOptions.map(player => <option key={`${draft.id}-p2-${player.id}`} value={player.id}>{player.name}</option>)}
                    </select>
                  </div>
                ))}
              </div>
              {masterFeedback && <div className="rounded-lg border border-tertiary/40 bg-primary/30 px-3 py-2 text-sm text-text-primary">{masterFeedback}</div>}
              <div className="flex flex-wrap gap-3">
                <button onClick={handleGenerateMaster} className="px-4 py-2 rounded bg-accent text-white font-semibold">Genera Master</button>
                {rankingData.padelIndividualMaster && <button onClick={handleResetMaster} className="px-4 py-2 rounded bg-red-600 text-white font-semibold">Annulla Master</button>}
              </div>
            </div>
          )}

          {masterMatches.length > 0 && (
            <div className="bg-secondary rounded-2xl border border-tertiary/40 shadow-lg p-4 sm:p-5 space-y-4">
              <div>
                <h3 className="text-lg font-bold text-accent">Tabellone Master</h3>
                <p className="text-sm text-text-secondary">La coppia campione corrisponde ai vincitori della finale Master.</p>
              </div>
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                {masterMatches.map(match => {
                  const pair1 = match.player1Id ? masterPairMap.get(match.player1Id) : undefined;
                  const pair2 = match.player2Id ? masterPairMap.get(match.player2Id) : undefined;
                  return (
                    <div key={match.id} className="rounded-xl border border-tertiary/40 bg-primary/30 p-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="text-xs font-semibold text-text-secondary uppercase tracking-wide">{match.label}</div>
                          <div className="font-semibold text-text-primary mt-1">{pair1 ? getPadelIndividualPairName(pair1, playerMap) : 'Da definire'} vs {pair2 ? getPadelIndividualPairName(pair2, playerMap) : 'Da definire'}</div>
                        </div>
                        <span className="inline-flex rounded-full bg-tertiary px-2.5 py-1 text-xs font-semibold text-text-primary">{getMasterMatchStatusLabel(match)}</span>
                      </div>
                      {match.score1 !== null && match.score2 !== null && <div className="text-lg font-bold text-accent">{match.score1} - {match.score2}</div>}
                      {isOrganizer && pair1 && pair2 && (
                        <div className="space-y-3">
                          <div className="grid grid-cols-2 gap-3">
                            <input type="number" min="0" value={masterResultForm.matchId === match.id ? masterResultForm.score1 : (match.score1 ?? '')} onChange={event => setMasterResultForm({ matchId: match.id, score1: event.target.value, score2: masterResultForm.matchId === match.id ? masterResultForm.score2 : String(match.score2 ?? ''), error: null })} className="bg-primary border border-tertiary rounded-lg p-2 text-text-primary" />
                            <input type="number" min="0" value={masterResultForm.matchId === match.id ? masterResultForm.score2 : (match.score2 ?? '')} onChange={event => setMasterResultForm({ matchId: match.id, score1: masterResultForm.matchId === match.id ? masterResultForm.score1 : String(match.score1 ?? ''), score2: event.target.value, error: null })} className="bg-primary border border-tertiary rounded-lg p-2 text-text-primary" />
                          </div>
                          {masterResultForm.matchId === match.id && masterResultForm.error && <div className="text-sm text-red-200">{masterResultForm.error}</div>}
                          <div className="flex flex-wrap gap-2">
                            <button onClick={() => openMasterResultEditor(match)} className="px-3 py-1 rounded bg-tertiary text-text-primary text-xs font-semibold">Carica risultato attuale</button>
                            <button onClick={() => handleSaveMasterResult(match)} disabled={isSavingMaster} className="px-3 py-1 rounded bg-accent text-white text-xs font-semibold disabled:opacity-50">Salva risultato</button>
                            {match.status === 'completed' && <button onClick={() => handleResetMasterResult(match)} className="px-3 py-1 rounded bg-red-600 text-white text-xs font-semibold">Ripristina</button>}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'availability' && (
        <div className="space-y-6">
          <div className="bg-secondary rounded-xl shadow-lg p-5 space-y-4">
            <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
              <div>
                <h3 className="text-lg font-bold text-accent">Disponibilità utente</h3>
                <p className="text-sm text-text-secondary">Usa lo stesso modello disponibilità della Summer Ranking per indicare giorni e fasce orarie.</p>
              </div>
              {currentPlayerAvailability?.updatedAt && availabilityForm.entries.length > 0 && (
                <div className="text-xs text-text-secondary">Ultimo aggiornamento: {formatDateTime(currentPlayerAvailability.updatedAt)}</div>
              )}
            </div>

            {currentPlayer ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-tertiary bg-primary/40 p-4">
                  <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                    <div>
                      <div className="text-sm font-semibold text-text-primary">Disponibilità dichiarate</div>
                      <p className="mt-1 text-xs text-text-secondary">Crea più disponibilità separate e gestiscile una per una.</p>
                    </div>
                    <button
                      onClick={() => {
                        setAvailabilityError(null);
                        setAvailabilityForm(previous => ({
                          ...previous,
                          isEditorOpen: true,
                          editingEntryId: null,
                          draft: createEmptyAvailabilityDraft(),
                        }));
                      }}
                      disabled={isSavingAvailability}
                      className="inline-flex items-center justify-center gap-2 rounded-lg bg-highlight px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <PlusIcon className="h-4 w-4" />
                      Crea disponibilità
                    </button>
                  </div>

                  {isLegacyAvailability && (
                    <div className="mt-4 rounded-lg border border-yellow-500/30 bg-yellow-500/10 px-3 py-2 text-xs text-yellow-100">
                      È stata rilevata una disponibilità nel formato precedente: la trovi già convertita nel nuovo elenco e puoi modificarla liberamente.
                    </div>
                  )}

                  {availabilityError && (
                    <div className="mt-4 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-200">
                      {availabilityError}
                    </div>
                  )}

                  {availabilityForm.isEditorOpen && (
                    <div className="mt-4 rounded-xl border border-tertiary bg-secondary p-4">
                      <div className="text-sm font-semibold text-text-primary">
                        {availabilityForm.editingEntryId ? 'Modifica disponibilità' : 'Nuova disponibilità'}
                      </div>
                      <div className="mt-4">
                        <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-secondary">Stato</div>
                        <div className="flex flex-wrap gap-2">
                          {([
                            ['available', 'Disponibile'],
                            ['unavailable', 'Non disponibile'],
                          ] as const).map(([value, label]) => (
                            <button
                              type="button"
                              aria-pressed={availabilityForm.draft.status === value}
                              key={value}
                              onClick={() => setAvailabilityForm(previous => ({
                                ...previous,
                                draft: {
                                  ...previous.draft,
                                  status: value,
                                  periods: value === 'available' ? previous.draft.periods : [],
                                },
                              }))}
                              className={`rounded-lg border px-3 py-2 text-sm font-semibold ${
                                availabilityForm.draft.status === value
                                  ? value === 'available'
                                    ? 'border-green-500 bg-green-500/15 text-green-300'
                                    : 'border-red-500 bg-red-500/15 text-red-300'
                                  : 'border-tertiary bg-primary text-text-primary'
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="mt-4">
                        <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-secondary">Giorni</div>
                        <div className="flex flex-wrap gap-2">
                          {AVAILABILITY_DAYS.map(day => (
                            <button
                              type="button"
                              aria-pressed={availabilityForm.draft.days.includes(day.value)}
                              key={day.value}
                              onClick={() => setAvailabilityForm(previous => ({
                                ...previous,
                                draft: {
                                  ...previous.draft,
                                  days: toggleArrayValue(previous.draft.days, day.value),
                                },
                              }))}
                              className={`rounded-lg border px-3 py-2 text-sm ${
                                availabilityForm.draft.days.includes(day.value)
                                  ? 'border-highlight bg-highlight text-white'
                                  : 'border-tertiary bg-primary text-text-primary'
                              }`}
                            >
                              {day.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {availabilityForm.draft.status === 'available' ? (
                        <div className="mt-4">
                          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-secondary">Fasce orarie</div>
                          <div className="flex flex-wrap gap-2">
                            {AVAILABILITY_PERIODS.map(period => (
                              <button
                                type="button"
                                aria-pressed={availabilityForm.draft.periods.includes(period.value)}
                                key={period.value}
                                onClick={() => setAvailabilityForm(previous => ({
                                  ...previous,
                                  draft: {
                                    ...previous.draft,
                                    periods: toggleArrayValue(previous.draft.periods, period.value),
                                  },
                                }))}
                                className={`rounded-lg border px-3 py-2 text-sm ${
                                  availabilityForm.draft.periods.includes(period.value)
                                    ? 'border-highlight bg-highlight text-white'
                                    : 'border-tertiary bg-primary text-text-primary'
                                }`}
                              >
                                {period.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <div className="mt-4 rounded-lg border border-tertiary bg-primary px-3 py-2 text-xs text-text-secondary">
                          Per le disponibilità “Non disponibile” verranno salvati solo i giorni selezionati.
                        </div>
                      )}

                      <div className="mt-5 flex flex-wrap gap-3">
                        <button
                          onClick={handleSubmitAvailabilityEntry}
                          disabled={isSavingAvailability}
                          className="rounded-lg bg-highlight px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {isSavingAvailability
                            ? 'Salvataggio...'
                            : availabilityForm.editingEntryId
                              ? 'Salva modifica'
                              : 'Aggiungi disponibilità'}
                        </button>
                        <button
                          onClick={() => setAvailabilityForm(previous => ({ ...previous, draft: createEmptyAvailabilityDraft() }))}
                          disabled={isSavingAvailability}
                          className="rounded-lg bg-tertiary px-4 py-2 text-sm font-semibold text-text-primary disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          Ripristina
                        </button>
                        <button
                          onClick={() => {
                            setAvailabilityError(null);
                            setAvailabilityForm(previous => ({
                              ...previous,
                              isEditorOpen: false,
                              editingEntryId: null,
                              draft: createEmptyAvailabilityDraft(),
                            }));
                          }}
                          disabled={isSavingAvailability}
                          className="rounded-lg border border-tertiary px-4 py-2 text-sm font-semibold text-text-primary disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          Annulla
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <div className="mb-3 text-sm font-semibold text-text-primary">Elenco disponibilità create</div>
                  {availabilityForm.entries.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-tertiary bg-primary px-4 py-5 text-sm text-text-secondary">
                      Nessuna disponibilità dichiarata.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {availabilityForm.entries.map(entry => (
                        <div key={entry.id} className="rounded-xl border border-tertiary bg-primary p-4">
                          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                            <div className="space-y-2">
                              <span className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold ${
                                entry.status === 'available'
                                  ? 'bg-green-500/15 text-green-300 border border-green-500/30'
                                  : 'bg-red-500/15 text-red-300 border border-red-500/30'
                              }`}>
                                {entry.status === 'available' ? 'Disponibile' : 'Non disponibile'}
                              </span>
                              <div className="text-sm font-semibold text-text-primary">{formatAvailabilityDays(entry.days)}</div>
                              {entry.status === 'available' && (
                                <div className="text-xs text-text-secondary">{formatAvailabilityPeriods(entry.periods ?? [])}</div>
                              )}
                            </div>

                            <div className="flex flex-wrap gap-2">
                              <button
                                onClick={() => {
                                  setAvailabilityError(null);
                                  setAvailabilityForm(previous => ({
                                    ...previous,
                                    isEditorOpen: true,
                                    editingEntryId: entry.id ?? null,
                                    draft: {
                                      status: entry.status,
                                      days: [...entry.days],
                                      periods: [...(entry.periods ?? [])],
                                    },
                                  }));
                                }}
                                disabled={isSavingAvailability}
                                className="rounded-lg bg-tertiary px-3 py-2 text-xs font-semibold text-text-primary disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                Modifica
                              </button>
                              <button
                                onClick={() => entry.id && handleDeleteAvailabilityEntry(entry.id)}
                                disabled={isSavingAvailability}
                                className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-200 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                Elimina disponibilità
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-tertiary bg-primary p-4 text-sm text-text-secondary">
                  <div className="font-semibold text-text-primary">Riepilogo tabella</div>
                  <div className="mt-1"><PadelAvailabilitySummary availability={availabilityForm.entries.length > 0 ? { entries: availabilityForm.entries } : undefined} /></div>
                </div>

                {availabilityForm.entries.length > 0 && (
                  <button
                    aria-label="Elimina tutte le disponibilità dichiarate del tuo profilo"
                    onClick={handleClearAvailabilityEntries}
                    disabled={isSavingAvailability}
                    className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Elimina tutte le disponibilità dichiarate
                  </button>
                )}
              </div>
            ) : (
              <div className="rounded-lg border border-tertiary bg-primary p-4 text-text-secondary">
                Accedi con un profilo giocatore confermato per impostare la disponibilità.
              </div>
            )}
          </div>

          <section aria-label="Disponibilità dei giocatori per giorno" className="bg-secondary rounded-2xl border border-tertiary/40 shadow-lg p-4 sm:p-5 space-y-4">
            <div>
              <h3 className="text-lg font-bold text-accent">Giocatori disponibili per giorno</h3>
              <p className="text-sm text-text-secondary">Giorni e fasce settimanali dichiarati dai partecipanti confermati: contattali per concordare la partita.</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {AVAILABILITY_DAYS.map(day => {
                const available = availabilityByPlayer.filter(({ days }) => days[day.value].length > 0);
                return (
                  <div key={day.value} className="rounded-xl border border-tertiary/40 bg-primary/30 p-4 space-y-3">
                    <h4 className="font-semibold text-text-primary">{day.label} <span className="text-xs text-text-secondary">({available.length})</span></h4>
                    {available.length === 0 ? (
                      <p className="text-sm text-text-secondary">Nessun giocatore disponibile.</p>
                    ) : available.map(({ player, days }) => (
                      <div key={player.id} className="border-t border-tertiary/40 pt-3 space-y-2">
                        <div className="font-semibold text-sm text-text-primary">{player.name}{player.id === loggedInPlayerId ? ' · Tu' : ''}</div>
                        <div className="text-sm text-green-400">{formatAvailabilityPeriods(days[day.value])}</div>
                        {player.id !== loggedInPlayerId && renderPlayerContacts(player)}
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          </section>

          {isOrganizer && (
            <div className="bg-secondary rounded-2xl border border-tertiary/40 shadow-lg p-4 sm:p-5">
              <div className="mb-4">
                <h3 className="text-lg font-bold text-accent">Disponibilità partecipanti</h3>
                <p className="text-sm text-text-secondary">Gli organizzatori possono consultare e gestire la disponibilità secondo il modello già usato nel ranking estivo.</p>
              </div>
              <div className="space-y-3">
                {ranking.map(entry => {
                  const availabilitySummary = getAvailabilitySummary(rankingData.availabilities?.[entry.player.id]);
                  const normalizedEntries = normalizeAvailabilityEntries(rankingData.availabilities?.[entry.player.id]);
                  return (
                    <div key={entry.player.id} className="rounded-xl border border-tertiary/40 bg-primary/30 p-4">
                      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                        <div>
                          <div className="font-semibold text-text-primary">{entry.player.name}</div>
                          <div className="text-sm text-text-secondary">{availabilitySummary.status}</div>
                        </div>
                        {availabilitySummary.details && (
                          <div className="text-sm text-text-secondary">{availabilitySummary.details}</div>
                        )}
                      </div>
                      {normalizedEntries.length > 1 && (
                        <div className="mt-3 space-y-2 text-xs text-text-secondary">
                          {normalizedEntries.map(item => (
                            <div key={item.id}>
                              <span className="font-semibold text-text-primary">{item.status === 'available' ? 'Disponibile' : 'Non disponibile'}:</span>{' '}
                              {formatAvailabilityDays(item.days)}
                              {item.status === 'available' && item.periods?.length ? ` • ${formatAvailabilityPeriods(item.periods)}` : ''}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
                {ranking.length === 0 && <div className="text-sm text-text-secondary">Nessun partecipante confermato nell’evento.</div>}
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'settings' && isOrganizer && (
        <div className="bg-secondary rounded-2xl border border-tertiary/40 shadow-lg p-4 sm:p-5 space-y-5">
          <div>
            <h3 className="text-lg font-bold text-accent">Impostazioni Paitone Arena League</h3>
            <p className="text-sm text-text-secondary">Personalizza punti, fasce, bonus e requisiti Master mantenendo i default ufficiali come base.</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="space-y-1 text-sm">
              <span className="text-text-secondary">Fascia equilibrata fino a</span>
              <input type="number" min="0" value={rulesConfigForm.diffBandLowMax} onChange={event => updateRulesConfig('diffBandLowMax', event.target.value)} className="w-full bg-primary border border-tertiary rounded-lg px-3 py-2 text-text-primary" />
            </label>
            <label className="space-y-1 text-sm">
              <span className="text-text-secondary">Fascia media fino a</span>
              <input type="number" min="0" value={rulesConfigForm.diffBandMediumMax} onChange={event => updateRulesConfig('diffBandMediumMax', event.target.value)} className="w-full bg-primary border border-tertiary rounded-lg px-3 py-2 text-text-primary" />
            </label>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <div className="rounded-xl border border-tertiary/40 bg-primary/30 p-4 space-y-3">
              <div className="text-sm font-semibold text-text-primary">Punti coppia favorita</div>
              {([
                ['favoriteWinLow', 'Vittoria equilibrata'],
                ['favoriteLossLow', 'Sconfitta equilibrata'],
                ['favoriteWinMedium', 'Vittoria differenza media'],
                ['favoriteLossMedium', 'Sconfitta differenza media'],
                ['favoriteWinHigh', 'Vittoria differenza alta'],
                ['favoriteLossHigh', 'Sconfitta differenza alta'],
              ] as Array<[keyof SummerRankingRulesConfig, string]>).map(([key, label]) => (
                <label key={key} className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-text-secondary">{label}</span>
                  <input type="number" value={rulesConfigForm[key] as number} onChange={event => updateRulesConfig(key, event.target.value)} className="w-28 bg-primary border border-tertiary rounded-lg px-3 py-2 text-text-primary" />
                </label>
              ))}
            </div>

            <div className="rounded-xl border border-tertiary/40 bg-primary/30 p-4 space-y-3">
              <div className="text-sm font-semibold text-text-primary">Punti coppia sfavorita</div>
              {([
                ['underdogWinLow', 'Vittoria equilibrata'],
                ['underdogLossLow', 'Sconfitta equilibrata'],
                ['underdogWinMedium', 'Vittoria differenza media'],
                ['underdogLossMedium', 'Sconfitta differenza media'],
                ['underdogWinHigh', 'Vittoria differenza alta'],
                ['underdogLossHigh', 'Sconfitta differenza alta'],
              ] as Array<[keyof SummerRankingRulesConfig, string]>).map(([key, label]) => (
                <label key={key} className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-text-secondary">{label}</span>
                  <input type="number" value={rulesConfigForm[key] as number} onChange={event => updateRulesConfig(key, event.target.value)} className="w-28 bg-primary border border-tertiary rounded-lg px-3 py-2 text-text-primary" />
                </label>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <div className="rounded-xl border border-tertiary/40 bg-primary/30 p-4 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-text-primary">Bonus partecipazione</div>
                  <div className="text-xs text-text-secondary">Punti a presenza e limite mensile.</div>
                </div>
                <button type="button" aria-pressed={rulesConfigForm.participationBonusEnabled} onClick={() => toggleRulesConfigFlag('participationBonusEnabled')} className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${rulesConfigForm.participationBonusEnabled ? 'bg-accent' : 'bg-tertiary'}`}>
                  <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${rulesConfigForm.participationBonusEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
                </button>
              </div>
              <div className={`grid grid-cols-1 md:grid-cols-2 gap-3 ${rulesConfigForm.participationBonusEnabled ? '' : 'opacity-40 pointer-events-none'}`}>
                <label className="space-y-1 text-sm">
                  <span className="text-text-secondary">Punti per partita</span>
                  <input type="number" value={rulesConfigForm.participationBase} onChange={event => updateRulesConfig('participationBase', event.target.value)} className="w-full bg-primary border border-tertiary rounded-lg px-3 py-2 text-text-primary" />
                </label>
                <label className="space-y-1 text-sm">
                  <span className="text-text-secondary">Cap mensile</span>
                  <input type="number" min="0" value={rulesConfigForm.participationMonthlyCap} disabled={rulesConfigForm.participationMonthlyCapUnlimited} onChange={event => updateRulesConfig('participationMonthlyCap', event.target.value)} className="w-full bg-primary border border-tertiary rounded-lg px-3 py-2 text-text-primary disabled:opacity-50" />
                </label>
                <label className="flex items-center gap-2 text-sm text-text-secondary">
                  <input type="checkbox" checked={rulesConfigForm.participationMonthlyCapUnlimited} onChange={() => toggleRulesConfigFlag('participationMonthlyCapUnlimited')} className="accent-accent" />
                  Senza limite mensile
                </label>
              </div>
            </div>

            <div className="rounded-xl border border-tertiary/40 bg-primary/30 p-4 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-text-primary">Bonus game</div>
                  <div className="text-xs text-text-secondary">Punti per game vinto e massimo per partita.</div>
                </div>
                <button type="button" aria-pressed={rulesConfigForm.wonGamesBonusEnabled} onClick={() => toggleRulesConfigFlag('wonGamesBonusEnabled')} className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${rulesConfigForm.wonGamesBonusEnabled ? 'bg-accent' : 'bg-tertiary'}`}>
                  <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${rulesConfigForm.wonGamesBonusEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
                </button>
              </div>
              <div className={`grid grid-cols-1 md:grid-cols-2 gap-3 ${rulesConfigForm.wonGamesBonusEnabled ? '' : 'opacity-40 pointer-events-none'}`}>
                <label className="space-y-1 text-sm">
                  <span className="text-text-secondary">Punti per game</span>
                  <input type="number" min="0" value={rulesConfigForm.wonGamesMultiplier} onChange={event => updateRulesConfig('wonGamesMultiplier', event.target.value)} className="w-full bg-primary border border-tertiary rounded-lg px-3 py-2 text-text-primary" />
                </label>
                <label className="space-y-1 text-sm">
                  <span className="text-text-secondary">Cap per partita</span>
                  <input type="number" min="0" value={rulesConfigForm.wonGamesCap} disabled={rulesConfigForm.wonGamesCapUnlimited} onChange={event => updateRulesConfig('wonGamesCap', event.target.value)} className="w-full bg-primary border border-tertiary rounded-lg px-3 py-2 text-text-primary disabled:opacity-50" />
                </label>
                <label className="flex items-center gap-2 text-sm text-text-secondary">
                  <input type="checkbox" checked={rulesConfigForm.wonGamesCapUnlimited} onChange={() => toggleRulesConfigFlag('wonGamesCapUnlimited')} className="accent-accent" />
                  Senza limite per partita
                </label>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="space-y-1 text-sm">
              <span className="text-text-secondary">Giocatori qualificati al Master</span>
              <input type="number" min="2" step="2" value={rulesConfigForm.masterSize} onChange={event => updateRulesConfig('masterSize', event.target.value)} className="w-full bg-primary border border-tertiary rounded-lg px-3 py-2 text-text-primary" />
            </label>
            <label className="space-y-1 text-sm">
              <span className="text-text-secondary">Partite minime per qualificazione</span>
              <input type="number" min="1" value={rulesConfigForm.masterMinMatches} onChange={event => updateRulesConfig('masterMinMatches', event.target.value)} className="w-full bg-primary border border-tertiary rounded-lg px-3 py-2 text-text-primary" />
            </label>
          </div>

          <div className="rounded-xl border border-tertiary/40 bg-primary/30 p-4">
            <div className="text-sm font-semibold text-text-primary mb-2">Anteprima regolamento aggiornato</div>
            <pre className="whitespace-pre-wrap font-sans text-sm leading-6 text-text-primary">{generatePadelIndividualRulesText(rulesConfigForm)}</pre>
          </div>

          {rulesSettingsError && <div className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-200">{rulesSettingsError}</div>}
          {rulesSettingsSuccess && <div className="rounded-lg border border-green-400/30 bg-green-500/10 px-3 py-2 text-sm text-green-200">{rulesSettingsSuccess}</div>}

          <div className="flex flex-wrap gap-3">
            <button onClick={handleSaveRulesSettings} disabled={isSavingRulesSettings || !hasRulesSettingsChanges} className="px-4 py-2 rounded bg-highlight text-white font-semibold disabled:opacity-60 disabled:cursor-not-allowed">
              {isSavingRulesSettings ? 'Salvataggio...' : 'Salva impostazioni'}
            </button>
            <button onClick={resetRulesSettings} disabled={isSavingRulesSettings || !hasRulesSettingsChanges} className="px-4 py-2 rounded bg-tertiary text-text-primary font-semibold disabled:opacity-60 disabled:cursor-not-allowed">
              Ripristina
            </button>
          </div>
        </div>
      )}

      {activeTab === 'rules' && (
        <div className="bg-secondary rounded-2xl border border-tertiary/40 shadow-lg p-4 sm:p-5 space-y-4">
          <div>
            <h3 className="text-lg font-bold text-accent">Regole Paitone Arena League</h3>
            <p className="text-sm text-text-secondary">Testo promozionale e regole operative sempre allineate alla configurazione Paitone salvata.</p>
          </div>
          <div className="rounded-xl border border-tertiary/40 bg-primary/30 p-4">
            <pre className="whitespace-pre-wrap font-sans text-sm leading-6 text-text-primary">{effectiveRulesText || DEFAULT_PADEL_INDIVIDUAL_RULES}</pre>
          </div>
        </div>
      )}

      {selectedPlayerProfile && (
        <PadelIndividualPlayerProfile entry={selectedPlayerProfile} history={selectedPlayerProfile.history}
          playerMap={playerMap} contacts={renderPlayerContacts(selectedPlayerProfile.player)}
          availability={renderAvailability(selectedPlayerProfile.player.id)} masterStatus={getMasterStatus(selectedPlayerProfile)}
          formatDateTime={formatDateTime} onClose={() => setSelectedPlayerId(null)} />
      )}

      {activeTab === 'players' && (
        <div className="bg-secondary rounded-2xl border border-tertiary/40 shadow-lg p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-bold text-accent">Partecipanti e punti iniziali</h3>
              <p className="text-sm text-text-secondary">Ogni giocatore parte dal punteggio assegnato dall’organizzazione.</p>
            </div>
            {isOrganizer && onOpenPlayersAdmin && (
              <button onClick={onOpenPlayersAdmin} className="px-4 py-2 rounded bg-accent text-white font-semibold">{playersAdminLabel ?? 'Gestisci giocatori'}</button>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {confirmedPlayers.map(player => (
              <div key={player.id} className="rounded-2xl border border-tertiary/50 bg-gradient-to-br from-primary/60 to-secondary/70 p-4 shadow-sm">
                <div className="font-semibold text-text-primary">{player.name}</div>
                <div className="text-sm text-text-secondary mt-1">Punteggio iniziale: {player.summerRankingStartPoints ?? 0} pt</div>
                <div className="text-sm text-text-secondary">Partite giocate: {ranking.find(entry => entry.player.id === player.id)?.matchesPlayed ?? 0}</div>
                <div className="mt-3">{renderPlayerContacts(player)}</div>
              </div>
            ))}
            {confirmedPlayers.length === 0 && <div className="text-sm text-text-secondary">Nessun giocatore confermato nell’evento.</div>}
          </div>
        </div>
      )}
    </div>
  );
};

export default PadelIndividualRankingView;
