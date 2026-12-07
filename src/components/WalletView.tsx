import { ArrowDownLeft, ArrowUpRight, Coins, History, ShieldCheck, Wallet } from 'lucide-react';
import { ThemeConfig } from '../data/themes';
import {
  DepositRecord,
  FinancialConfig,
  GameScreen,
  LedgerEntry,
  UserAccount,
  WalletSummary,
  WithdrawalRecord,
} from '../types/game';
import { formatFcfa } from '../utils/phonetics';

interface WalletViewProps {
  theme: ThemeConfig;
  user: UserAccount;
  config: FinancialConfig;
  summary: WalletSummary | null;
  ledger: LedgerEntry[];
  deposits: DepositRecord[];
  withdrawals: WithdrawalRecord[];
  onOpenRecharge: () => void;
  onOpenWithdraw: () => void;
  onNavigate: (screen: GameScreen) => void;
  onRefresh: () => void;
}

const LEDGER_LABELS: Record<string, string> = {
  DEPOSIT: 'Dépôt validé',
  WITHDRAWAL_LOCK: 'Retrait en vérification',
  WITHDRAWAL_PAID: 'Retrait effectué',
  WITHDRAWAL_REFUND: 'Remboursement retrait',
  BET_LOCK: 'Mise jeu engagée',
  BET_WIN: 'Gain jeu validé',
  BET_LOSS: 'Mise perdue',
  BET_REFUND: 'Remboursement partie',
  SPORTS_BET_LOCK: 'Pari sportif validé',
  SPORTS_BET_WIN: 'Gain pari sportif',
  SPORTS_BET_LOSS: 'Pari sportif perdu',
  SPORTS_BET_REFUND: 'Remboursement pari',
  ASSIST_FEE: 'Assistance ami',
  ASSIST_REFUND: 'Remboursement assistance',
};

export function WalletView({
  theme,
  user,
  config,
  summary,
  ledger,
  deposits,
  withdrawals,
  onOpenRecharge,
  onOpenWithdraw,
  onNavigate,
  onRefresh,
}: WalletViewProps) {
  const availableFcfa = summary?.availableFcfa ?? user.availableFcfa;
  const pendingFcfa = summary?.pendingFcfa ?? user.lockedFcfa;
  const totalDepositedFcfa =
    summary?.totalDepositedFcfa ??
    deposits
      .filter((d) => d.status === 'CONFIRME')
      .reduce((acc, d) => acc + d.amountFcfa, 0);
  const totalWithdrawnFcfa =
    summary?.totalWithdrawnFcfa ?? user.totalWithdrawnFcfa;
  const totalWonFcfa = summary?.totalWonFcfa ?? user.totalWonFcfa;

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className={`text-xs font-bold uppercase tracking-wider ${theme.accentTextClass}`}>
            Portefeuille FCFA Sécurisé · Compte {user.id}
          </p>
          <h1 className="font-display text-3xl font-extrabold tracking-tight">
            Mon Portefeuille
          </h1>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={onRefresh}
            className={`px-4 py-2.5 rounded-xl text-sm font-semibold cursor-pointer min-h-[44px] ${theme.buttonSecondaryClass}`}
          >
            Synchroniser
          </button>
          <button
            type="button"
            onClick={onOpenRecharge}
            className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold cursor-pointer min-h-[44px] ${theme.accentBgClass} ${theme.accentHoverClass}`}
          >
            <Coins className="w-4 h-4" aria-hidden="true" />
            <span>Recharger mon compte</span>
          </button>
          <button
            type="button"
            onClick={onOpenWithdraw}
            className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border text-sm font-semibold cursor-pointer min-h-[44px] ${theme.buttonSecondaryClass}`}
          >
            <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
            <span>Retirer mes gains</span>
          </button>
        </div>
      </div>

      {/* 5 KPI financiers exacts */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
        <div className={`rounded-2xl border p-4 space-y-1 ${theme.cardClass}`}>
          <div className={`text-xs ${theme.textSecondaryClass}`}>
            Solde disponible
          </div>
          <div className="font-mono-tabular text-xl font-extrabold">
            {formatFcfa(availableFcfa)}
          </div>
        </div>
        <div className={`rounded-2xl border p-4 space-y-1 ${theme.cardClass}`}>
          <div className={`text-xs ${theme.textSecondaryClass}`}>
            Solde en attente
          </div>
          <div className="font-mono-tabular text-xl font-extrabold text-amber-600 dark:text-amber-400">
            {formatFcfa(pendingFcfa)}
          </div>
        </div>
        <div className={`rounded-2xl border p-4 space-y-1 ${theme.cardClass}`}>
          <div className={`text-xs ${theme.textSecondaryClass}`}>
            Total des dépôts
          </div>
          <div className="font-mono-tabular text-xl font-extrabold">
            {formatFcfa(totalDepositedFcfa)}
          </div>
        </div>
        <div className={`rounded-2xl border p-4 space-y-1 ${theme.cardClass}`}>
          <div className={`text-xs ${theme.textSecondaryClass}`}>
            Total des retraits
          </div>
          <div className="font-mono-tabular text-xl font-extrabold">
            {formatFcfa(totalWithdrawnFcfa)}
          </div>
        </div>
        <div className={`rounded-2xl border p-4 space-y-1 col-span-2 sm:col-span-1 ${theme.cardClass}`}>
          <div className={`text-xs ${theme.textSecondaryClass}`}>
            Gains validés
          </div>
          <div className="font-mono-tabular text-xl font-extrabold text-emerald-600 dark:text-emerald-400">
            {formatFcfa(totalWonFcfa)}
          </div>
        </div>
      </section>

      {/* Règles de conformité financières */}
      <section className={`rounded-2xl border p-4 text-xs flex flex-wrap items-center justify-between gap-3 ${theme.cardMutedClass}`}>
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            Mise min. <strong>{formatFcfa(config.minBetFcfa)}</strong> · Dépôt
            min. <strong>{formatFcfa(config.minDepositFcfa)}</strong> · Retrait
            min. <strong>{formatFcfa(config.minWithdrawalFcfa)}</strong> (max.{' '}
            <strong>{formatFcfa(config.maxWithdrawalFcfa)}</strong>) · Plafond
            gains/jour <strong>{formatFcfa(config.dailyWinCapFcfa)}</strong>.
          </span>
        </div>
        <span className="font-mono-tabular font-semibold">
          Points gratuits (non retirables) : {user.freePoints} pts
        </span>
      </section>

      {/* Historique des opérations (grand livre) */}
      <section className={`rounded-2xl border p-6 space-y-4 ${theme.cardClass}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Wallet className="w-5 h-5" aria-hidden="true" />
            <h2 className="font-display text-xl font-bold">
              Historique des opérations ({ledger.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('HISTORY')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer ${theme.buttonSecondaryClass}`}
          >
            <History className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Voir les 6 historiques détaillés</span>
          </button>
        </div>

        {ledger.length === 0 ? (
          <p className={`text-sm ${theme.textSecondaryClass}`}>
            Aucune écriture comptable pour le moment. Rechargez votre compte via
            Wave ou Orange Money pour commencer.
          </p>
        ) : (
          <div className="divide-y divide-current/10 max-h-[460px] overflow-y-auto">
            {ledger.map((entry) => {
              const isCredit = entry.balanceAfter >= entry.balanceBefore && (
                entry.type === 'DEPOSIT' ||
                entry.type.endsWith('_WIN') ||
                entry.type.endsWith('_REFUND')
              );
              return (
                <div
                  key={entry.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                >
                  <div className="flex items-start gap-2.5">
                    {isCredit ? (
                      <ArrowDownLeft
                        className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                    ) : (
                      <ArrowUpRight
                        className="w-4 h-4 text-amber-500 shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                    )}
                    <div>
                      <div className="font-semibold">
                        {LEDGER_LABELS[entry.type] || entry.type}
                      </div>
                      <div className={`text-xs ${theme.textSecondaryClass}`}>
                        Réf. <span className="font-mono-tabular">{entry.reference}</span>{' '}
                        · {new Date(entry.createdAt).toLocaleString('fr-FR')}
                      </div>
                    </div>
                  </div>
                  <div className="text-right font-mono-tabular">
                    <div
                      className={`font-bold ${
                        isCredit
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : ''
                      }`}
                    >
                      {isCredit ? '+' : ''}
                      {formatFcfa(entry.amountFcfa)}
                    </div>
                    <div className={`text-xs ${theme.textSecondaryClass}`}>
                      Solde après : {formatFcfa(entry.balanceAfter)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {withdrawals.some((w) => w.status === 'EN_ATTENTE' || w.status === 'EN_COURS_VERIFICATION') && (
          <div className={`pt-2 text-xs ${theme.textSecondaryClass}`}>
            Vous avez des demandes de retrait en cours de vérification. Consultez
            le détail dans la page Retraits ou Historique.
          </div>
        )}
      </section>
    </div>
  );
}
