import React from 'react';
import CenteredDialog from './CenteredDialog';
import { type Player } from '../types';
import { type PadelIndividualRankingEntry, type getPadelIndividualPlayerHistory, getPadelIndividualTeamPlayerIds } from '../utils/padelIndividualRanking';

export default function PadelIndividualPlayerProfile({
  entry, history, playerMap, contacts, availability, masterStatus, formatDateTime, onClose,
}: {
  entry: PadelIndividualRankingEntry;
  history: ReturnType<typeof getPadelIndividualPlayerHistory>;
  playerMap: Map<string, Player>;
  contacts: React.ReactNode;
  availability: React.ReactNode;
  masterStatus: string;
  formatDateTime: (value?: string) => string;
  onClose: () => void;
}) {
  return (
    <CenteredDialog title={`Profilo ranking · ${entry.player.name}`} wide onClose={onClose}>
      <div className="space-y-6">
        <div className="flex items-center gap-3">
          <img src={entry.player.avatar} alt="" className="w-14 h-14 rounded-full object-cover border-2 border-accent" />
          <div><div className="font-semibold">#{entry.rank} · {entry.player.name}</div><div className="text-sm text-text-secondary">{masterStatus}</div></div>
        </div>
        <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {([
            ['Punteggio iniziale', `${entry.startingPoints} pt`],
            ['Punteggio attuale', `${entry.points} pt`],
            ['Variazione totale', `${entry.points - entry.startingPoints} pt`],
            ['Partite giocate', entry.matchesPlayed],
            ['Vittorie', entry.wins],
            ['Sconfitte', entry.losses],
            ['Punti risultato', entry.resultPoints],
            ['Bonus partecipazione', entry.participationBonus],
            ['Bonus game', entry.wonGamesBonus],
            ['Compagni diversi', entry.distinctPartners],
            ['Percentuale vittorie', `${entry.matchesPlayed ? Math.round(entry.wins / entry.matchesPlayed * 100) : 0}%`],
            ['Ultima partita', entry.lastMatchAt ? formatDateTime(entry.lastMatchAt) : 'Nessuna'],
          ] as Array<[string, string | number]>).map(([label, value]) => (
            <div key={label} className="rounded-xl border border-tertiary/50 bg-primary/40 p-3"><dt className="text-xs text-text-secondary">{label}</dt><dd className="mt-1 font-bold text-accent">{value}</dd></div>
          ))}
        </dl>
        <section className="space-y-3">
          <h4 className="font-semibold">Contatti</h4>
          {contacts}
          {availability}
        </section>
        <section className="space-y-3">
          <h4 className="font-semibold">Storico partite completate</h4>
          {history.length === 0 && <p className="text-sm text-text-secondary">Nessuna partita completata ancora per questo giocatore.</p>}
          {history.map(({ match, breakdown, pointsBefore, pointsAfter }) => {
            const opponents = getPadelIndividualTeamPlayerIds(match, breakdown.teamSide === 1 ? 2 : 1);
            const scoreFor = breakdown.teamSide === 1 ? match.score1 : match.score2;
            const scoreAgainst = breakdown.teamSide === 1 ? match.score2 : match.score1;
            return (
              <article key={match.id} className="rounded-xl border border-tertiary/50 bg-primary/40 p-4 space-y-2">
                <div className="font-semibold">Con {playerMap.get(breakdown.partnerId)?.name ?? breakdown.partnerId} vs {opponents.map(id => playerMap.get(id)?.name ?? id).join(' / ')}</div>
                <div className="text-sm text-text-secondary">{formatDateTime(match.completedAt ?? match.scheduledTime)} · {scoreFor} - {scoreAgainst} · {breakdown.outcome === 'win' ? 'Vittoria' : 'Sconfitta'}</div>
                <div className="text-sm">Risultato: {breakdown.resultPoints} pt · Partecipazione: {breakdown.participationPoints} pt · Game: {breakdown.wonGamesPoints} pt</div>
                <div className={`font-semibold ${breakdown.totalPoints >= 0 ? 'text-green-400' : 'text-red-400'}`}>Totale partita: {breakdown.totalPoints > 0 ? '+' : ''}{breakdown.totalPoints} pt</div>
                <div className="text-sm text-text-secondary">Punti prima: {pointsBefore} pt → Punti dopo: {pointsAfter} pt</div>
              </article>
            );
          })}
        </section>
      </div>
    </CenteredDialog>
  );
}
