import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { ThemeConfig } from '../data/themes';
import {
  DepositRecord,
  GameSessionRecord,
  LedgerEntry,
  SportsTicket,
  WithdrawalRecord,
} from '../types/game';
import { formatFcfa } from '../utils/phonetics';
import { getTicketStatusBadge } from './CouponPanel';
import { getWithdrawalStatusBadge } from './WithdrawPage';

interface HistoryViewProps {
  theme: ThemeConfig;
  games: GameSessionRecord[];
  deposits: DepositRecord[];
  withdrawals: WithdrawalRecord[];
  tickets: SportsTicket[];
  ledger: LedgerEntry[];
  onRefresh: () => void;
}

type HistoryTab =
  | 'PARTIES'
  | 'DUELS'
  | 'PARIS'
  | 'DEPOTS'
  | 'RETRAITS'
  | 'GAINS';

function getDepositBadge(status: DepositRecord['status']) {
  if (status === 'CONFIRME') {
    return {
      label: 'CONFIRMÉ',
      classes:
        'border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
    };
  }
  if (status === 'EN_ATTENTE_VALIDATION') {
    return {
      label: 'EN ATTENTE VALIDATION',
      classes:
        'border-orange-500/40 bg-orange-500/15 text-orange-600 dark:text-orange-400',
    };
  }
  if (status === 'ECHOUE') {
    return {
      label: 'ÉCHOUÉ / REFUSÉ',
      classes: 'border-red-500/40 bg-red-500/15 text-red-600 dark:text-red-400',
    };
  }
  return {
    label: 'EN ATTENTE',
    classes: 'border-amber-500/40 bg-amber-500/15 text-amber-600 dark:text-amber-400',
  };
}

export function HistoryView({
  theme,
  games,
  deposits,
  withdrawals,
  tickets,
  ledger,
  onRefresh,
}: HistoryViewProps) {
  const [tab, setTab] = useState<HistoryTab>('PARTIES');

  const soloGames = games.filter((g) => g.mode === 'SOLO');
  const duelGames = games.filter((g) => g.mode === 'DUEL');
  const gainEntries = ledger.filter(
    (l) => l.type === 'BET_WIN' || l.type === 'SPORTS_BET_WIN'
  );

  const tabs: Array<{ id: HistoryTab; label: string; count: number }> = [
    { id: 'PARTIES', label: '1. Parties', count: soloGames.length },
    { id: 'DUELS', label: '2. Duels', count: duelGames.length },
    { id: 'PARIS', label: '3. Paris', count: tickets.length },
    { id: 'DEPOTS', label: '4. Dépôts', count: deposits.length },
    { id: 'RETRAITS', label: '5. Retraits', count: withdrawals.length },
    { id: 'GAINS', label: '6. Gains', count: gainEntries.length },
  ];

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight">
            Historiques séparés
          </h1>
          <p className={`text-sm mt-1 ${theme.textSecondaryClass}`}>
            Suivez vos parties solo, duels, paris sportifs, dépôts, retraits et
            gains validés avec références et statuts exacts.
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold cursor-pointer min-h-[42px] ${theme.buttonSecondaryClass}`}
        >
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          <span>Actualiser</span>
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold cursor-pointer min-h-[40px] ${
              tab === item.id ? theme.accentBgClass : theme.buttonSecondaryClass
            }`}
          >
            {item.label} ({item.count})
          </button>
        ))}
      </div>

      <section className={`rounded-2xl border p-6 ${theme.cardClass}`}>
        {tab === 'PARTIES' && (
          <div className="divide-y divide-current/10">
            {soloGames.length === 0 ? (
              <p className={`text-sm ${theme.textSecondaryClass}`}>
                Aucune partie solo enregistrée.
              </p>
            ) : (
              soloGames.map((g) => (
                <div
                  key={g.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                >
                  <div>
                    <div className="font-semibold">
                      {g.category} · {g.difficulty} (Étape {g.stage})
                    </div>
                    <div className={`text-xs ${theme.textSecondaryClass}`}>
                      Réf. <span className="font-mono-tabular">{g.id}</span> ·{' '}
                      {new Date(g.createdAt).toLocaleString('fr-FR')} · Note{' '}
                      {g.gradeOutOf20}/20
                    </div>
                  </div>
                  <div className="font-mono-tabular text-right">
                    <div className="font-bold">
                      Mise {formatFcfa(g.stakeFcfa)} → Gain{' '}
                      {formatFcfa(g.payoutFcfa)}
                    </div>
                    <div className={`text-xs ${theme.textSecondaryClass}`}>
                      {g.status}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'DUELS' && (
          <div className="divide-y divide-current/10">
            {duelGames.length === 0 ? (
              <p className={`text-sm ${theme.textSecondaryClass}`}>
                Aucun duel enregistré.
              </p>
            ) : (
              duelGames.map((g) => (
                <div
                  key={g.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                >
                  <div>
                    <div className="font-semibold">
                      {g.hostUsername || 'Hôte'}{' '}
                      {g.guestUsername ? `vs ${g.guestUsername}` : '(Ouvert)'} ·{' '}
                      {g.category} ({g.difficulty})
                    </div>
                    <div className={`text-xs ${theme.textSecondaryClass}`}>
                      Réf. <span className="font-mono-tabular">{g.id}</span> ·{' '}
                      {new Date(g.createdAt).toLocaleString('fr-FR')} · Score{' '}
                      {g.hostScore} — {g.guestScore}
                    </div>
                  </div>
                  <div className="font-mono-tabular text-right">
                    <div className="font-bold">
                      Mise {formatFcfa(g.stakeFcfa)} → Payé{' '}
                      {formatFcfa(g.payoutFcfa)}
                    </div>
                    <div className={`text-xs ${theme.textSecondaryClass}`}>
                      {g.status}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'PARIS' && (
          <div className="divide-y divide-current/10">
            {tickets.length === 0 ? (
              <p className={`text-sm ${theme.textSecondaryClass}`}>
                Aucun pari sportif enregistré.
              </p>
            ) : (
              tickets.map((t) => {
                const badge = getTicketStatusBadge(t.status);
                return (
                  <div
                    key={t.id}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                  >
                    <div>
                      <div className="font-semibold">
                        Ticket {t.selections.length} sélection(s) · Cote{' '}
                        {t.totalOdds.toFixed(2)}
                      </div>
                      <div className={`text-xs ${theme.textSecondaryClass}`}>
                        Réf. <span className="font-mono-tabular">{t.id}</span> ·{' '}
                        {new Date(t.createdAt).toLocaleString('fr-FR')}
                      </div>
                      <div className="text-xs opacity-80 mt-0.5">
                        {t.selections
                          .map((s) => `${s.matchLabel} (${s.selectionLabel})`)
                          .join(' · ')}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="font-mono-tabular text-right">
                        <div className="font-bold">
                          Mise {formatFcfa(t.stakeFcfa)}
                        </div>
                        <div className="text-xs">
                          {t.status === 'GAGNANT'
                            ? `Gain ${formatFcfa(t.payoutFcfa)}`
                            : `Visé ${formatFcfa(t.potentialWinFcfa)}`}
                        </div>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-md border text-xs font-bold ${badge.classes}`}
                      >
                        {badge.label}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {tab === 'DEPOTS' && (
          <div className="divide-y divide-current/10">
            {deposits.length === 0 ? (
              <p className={`text-sm ${theme.textSecondaryClass}`}>
                Aucun dépôt enregistré.
              </p>
            ) : (
              deposits.map((d) => {
                const badge = getDepositBadge(d.status);
                return (
                  <div
                    key={d.id}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                  >
                    <div>
                      <div className="font-semibold">
                        {d.operator} {d.phoneNumber ? `· ${d.phoneNumber}` : ''}
                      </div>
                      <div className={`text-xs ${theme.textSecondaryClass}`}>
                        Réf.{' '}
                        <span className="font-mono-tabular">{d.reference}</span>{' '}
                        · {new Date(d.createdAt).toLocaleString('fr-FR')}
                      </div>
                      {(d.userTxRef || d.providerTxId) && (
                        <div className="text-xs font-mono-tabular opacity-85 mt-0.5">
                          Tx : {d.providerTxId || d.userTxRef}
                        </div>
                      )}
                      {d.adminNote && (
                        <div className="text-xs opacity-80 mt-0.5">
                          Note : {d.adminNote}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono-tabular font-bold">
                        {formatFcfa(d.amountFcfa)}
                      </span>
                      <span
                        className={`px-2.5 py-1 rounded-md border text-xs font-bold ${badge.classes}`}
                      >
                        {badge.label}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {tab === 'RETRAITS' && (
          <div className="divide-y divide-current/10">
            {withdrawals.length === 0 ? (
              <p className={`text-sm ${theme.textSecondaryClass}`}>
                Aucun retrait enregistré.
              </p>
            ) : (
              withdrawals.map((w) => {
                const badge = getWithdrawalStatusBadge(w.status);
                return (
                  <div
                    key={w.id}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                  >
                    <div>
                      <div className="font-semibold">
                        {w.operator} · {w.phoneNumber} ({w.firstName}{' '}
                        {w.lastName})
                      </div>
                      <div className={`text-xs ${theme.textSecondaryClass}`}>
                        Réf.{' '}
                        <span className="font-mono-tabular">{w.reference}</span>{' '}
                        · {new Date(w.createdAt).toLocaleString('fr-FR')}
                      </div>
                      {w.rejectionReason && (
                        <div className="text-xs text-red-600 dark:text-red-400 mt-0.5">
                          Motif : {w.rejectionReason}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono-tabular font-bold">
                        {formatFcfa(w.amountFcfa)}
                      </span>
                      <span
                        className={`px-2.5 py-1 rounded-md border text-xs font-bold ${badge.classes}`}
                      >
                        {badge.label}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {tab === 'GAINS' && (
          <div className="divide-y divide-current/10">
            {gainEntries.length === 0 ? (
              <p className={`text-sm ${theme.textSecondaryClass}`}>
                Aucun gain validé enregistré pour le moment.
              </p>
            ) : (
              gainEntries.map((l) => (
                <div
                  key={l.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                >
                  <div>
                    <div className="font-semibold">
                      {l.type === 'SPORTS_BET_WIN'
                        ? 'Gain pari sportif'
                        : 'Gain partie / duel phonétique'}
                    </div>
                    <div className={`text-xs ${theme.textSecondaryClass}`}>
                      Réf.{' '}
                      <span className="font-mono-tabular">{l.reference}</span> ·{' '}
                      {new Date(l.createdAt).toLocaleString('fr-FR')}
                    </div>
                  </div>
                  <div className="font-mono-tabular text-right">
                    <div className="font-bold text-emerald-600 dark:text-emerald-400">
                      +{formatFcfa(l.amountFcfa)}
                    </div>
                    <div className={`text-xs ${theme.textSecondaryClass}`}>
                      Solde après : {formatFcfa(l.balanceAfter)}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </section>
    </div>
  );
}
