import { FormEvent, useEffect, useState } from 'react';
import { Lock, Shield } from 'lucide-react';
import { DIFFICULTIES, LANGUAGES } from '../data/riddles';
import { ThemeConfig } from '../data/themes';
import {
  AuditLogEntry,
  ClaimRecord,
  Difficulty,
  FinancialConfig,
  FootballCompetition,
  FootballMatch,
  Language,
  OperatorConfig,
  Riddle,
  SportsTicket,
  UserAccount,
} from '../types/game';
import { apiRequest } from '../utils/api';
import { formatFcfa } from '../utils/phonetics';
import { getWithdrawalStatusBadge } from './WithdrawPage';

interface AdminDashboardData {
  config: FinancialConfig;
  stats: {
    totalDepositsFcfa: number;
    totalWithdrawalsFcfa: number;
    totalUserAvailableFcfa: number;
    totalUserLockedFcfa: number;
    pendingWithdrawals: number;
    pendingDeposits: number;
  };
  users: UserAccount[];
  deposits: Array<{
    id: string;
    userId: string;
    username: string;
    operator: string;
    amountFcfa: number;
    phoneNumber: string;
    reference: string;
    providerTxId: string | null;
    userTxRef: string | null;
    proofNote: string | null;
    proofImageData: string | null;
    adminNote: string | null;
    submittedByUserAt: string | null;
    status: string;
    createdAt: string;
  }>;
  withdrawals: Array<{
    id: string;
    userId: string;
    username: string;
    operator: string;
    firstName: string;
    lastName: string;
    phoneNumber: string;
    email: string;
    amountFcfa: number;
    reference: string;
    providerTxId: string | null;
    rejectionReason: string | null;
    status:
      | 'EN_ATTENTE'
      | 'EN_COURS_VERIFICATION'
      | 'RETRAIT_EFFECTUE'
      | 'REFUSE'
      | 'VALIDE'
      | 'REJETE';
    createdAt: string;
  }>;
  games: Array<{
    id: string;
    mode: string;
    category: string;
    difficulty: string;
    stakeFcfa: number;
    payoutFcfa: number;
    hostUsername: string;
    status: string;
    createdAt: string;
  }>;
  customRiddles: Array<Riddle & { enabled: boolean }>;
  competitions: FootballCompetition[];
  matches: FootballMatch[];
  tickets: SportsTicket[];
  claims: ClaimRecord[];
  operators: OperatorConfig[];
  auditLogs: AuditLogEntry[];
}

interface AdminDashboardProps {
  theme: ThemeConfig;
  user: UserAccount;
  needsAdminBootstrap: boolean;
  onUserUpdated: (user: UserAccount) => void;
  onConfigUpdated: (config: FinancialConfig) => void;
}

type AdminTab =
  | 'STATS'
  | 'USERS'
  | 'DEPOSITS'
  | 'WITHDRAWALS'
  | 'GAMES'
  | 'FOOTBALL'
  | 'CLAIMS'
  | 'LIMITS'
  | 'AUDIT';

export function AdminDashboard({
  theme,
  user,
  needsAdminBootstrap,
  onUserUpdated,
  onConfigUpdated,
}: AdminDashboardProps) {
  const [passcode, setPasscode] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [tab, setTab] = useState<AdminTab>('STATS');
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Forms states
  const [txRefMap, setTxRefMap] = useState<Record<string, string>>({});
  const [rejectionMap, setRejectionMap] = useState<Record<string, string>>({});
  const [proofPreviewUrl, setProofPreviewUrl] = useState<string | null>(null);
  const [newRiddle, setNewRiddle] = useState({
    phonetic: '',
    answer: '',
    language: 'Français' as Language,
    difficulty: 'Moyen' as Difficulty,
    meaning: '',
  });
  const [newMatch, setNewMatch] = useState({
    competitionId: 'ligue-1',
    homeTeam: '',
    awayTeam: '',
    homeLogoUrl: '',
    awayLogoUrl: '',
    kickoffAt: '',
    edition: '',
    matchMode: '',
    players: '',
    homeOdd: '',
    drawOdd: '',
    awayOdd: '',
    dc1X: '',
    dc12: '',
    dcX2: '',
    over25: '',
    under25: '',
    bttsYes: '',
    bttsNo: '',
    cornersOver85: '',
    cornersUnder85: '',
    cardsOver35: '',
    cardsUnder35: '',
    scorerOdd: '',
  });
  const [resultForm, setResultForm] = useState<Record<string, {
    status: string;
    homeScore: string;
    awayScore: string;
    halfTimeHome: string;
    halfTimeAway: string;
    totalCorners: string;
    yellowCards: string;
    redCards: string;
    scorers: string;
  }>>({});
  const [claimReplyMap, setClaimReplyMap] = useState<Record<string, string>>({});
  const [limitsForm, setLimitsForm] = useState<FinancialConfig | null>(null);

  const loadDashboard = async () => {
    try {
      const res = await apiRequest<AdminDashboardData>('/api/admin/dashboard');
      setData(res);
      setLimitsForm(res.config);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement admin.');
    }
  };

  useEffect(() => {
    if (user.role === 'admin') {
      void loadDashboard();
    }
  }, [user.role]);

  const handleBootstrapOrLogin = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    try {
      const endpoint = needsAdminBootstrap
        ? '/api/admin/bootstrap'
        : '/api/admin/authenticate';
      const res = await apiRequest<{ user: UserAccount }>(endpoint, {
        method: 'POST',
        body: { passcode },
      });
      onUserUpdated(res.user);
      setPasscode('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Accès refusé.');
    }
  };

  if (user.role !== 'admin') {
    return (
      <div className="max-w-md mx-auto py-8">
        <div className={`rounded-2xl border p-6 sm:p-8 space-y-5 ${theme.cardClass}`}>
          <div className="flex items-center gap-2.5">
            <Shield className="w-6 h-6" aria-hidden="true" />
            <h1 className="font-display text-2xl font-bold">
              {needsAdminBootstrap
                ? 'Initialisation Administrateur'
                : 'Accès Administration'}
            </h1>
          </div>
          <p className={`text-sm ${theme.textSecondaryClass}`}>
            {needsAdminBootstrap
              ? 'Aucun mot de passe administrateur serveur n’est encore défini. Choisissez le code maître initial (8 caractères minimum) pour sécuriser le tableau de bord.'
              : 'Entrez le code administrateur serveur pour accéder au panneau de contrôle.'}
          </p>

          <form onSubmit={handleBootstrapOrLogin} className="space-y-4">
            <div className="relative">
              <Lock
                className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 ${theme.textSecondaryClass}`}
                aria-hidden="true"
              />
              <input
                type="password"
                required
                minLength={needsAdminBootstrap ? 8 : 1}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Code administrateur"
                className={`w-full rounded-xl border pl-10 pr-4 py-3 text-base ${theme.inputClass}`}
              />
            </div>
            {authError && (
              <div
                role="alert"
                className="rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-600 dark:text-red-400"
              >
                {authError}
              </div>
            )}
            <button
              type="submit"
              className={`w-full rounded-xl px-4 py-3 text-sm font-bold cursor-pointer ${theme.accentBgClass} ${theme.accentHoverClass}`}
            >
              {needsAdminBootstrap
                ? 'Créer et activer l’accès Admin'
                : 'Déverrouiller l’administration'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (!data || !limitsForm) {
    return (
      <div className="max-w-6xl mx-auto py-8 text-sm">
        Chargement du tableau de bord administrateur...
      </div>
    );
  }

  const runAdminAction = async (fn: () => Promise<void>, okMsg: string) => {
    setError(null);
    setMessage(null);
    try {
      await fn();
      setMessage(okMsg);
      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur opération admin.');
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className={`text-sm font-medium ${theme.accentTextClass}`}>
            Administration sécurisée · Journaux d’audit immuables
          </p>
          <h1 className="font-display text-3xl font-extrabold tracking-tight">
            Tableau de bord INDUFUKU V3.0
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void loadDashboard()}
          className={`px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer ${theme.buttonSecondaryClass}`}
        >
          Actualiser
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm font-medium text-red-600 dark:text-red-400"
        >
          {error}
        </div>
      )}
      {message && (
        <div className={`rounded-xl border px-4 py-3 text-sm font-semibold ${theme.accentSoftClass}`}>
          {message}
        </div>
      )}

      {/* Onglets Administration */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['STATS', 'Statistiques'],
            ['USERS', `Joueurs & KYC (${data.users.length})`],
            ['DEPOSITS', `Dépôts (${data.stats.pendingDeposits} att.)`],
            ['WITHDRAWALS', `Retraits (${data.stats.pendingWithdrawals} att.)`],
            ['GAMES', 'Jeux & Questions'],
            ['FOOTBALL', 'Football & Tickets'],
            ['CLAIMS', `Réclamations (${data.claims.length})`],
            ['LIMITS', 'Limites & Opérateurs'],
            ['AUDIT', 'Journal d’audit'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold cursor-pointer ${
              tab === id
                ? `${theme.accentBgClass}`
                : `${theme.buttonSecondaryClass}`
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'STATS' && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
          <div className={`rounded-2xl border p-4 ${theme.cardClass}`}>
            <div className={`text-xs ${theme.textSecondaryClass}`}>Dépôts confirmés</div>
            <div className="font-mono-tabular text-xl font-bold mt-1">
              {formatFcfa(data.stats.totalDepositsFcfa)}
            </div>
          </div>
          <div className={`rounded-2xl border p-4 ${theme.cardClass}`}>
            <div className={`text-xs ${theme.textSecondaryClass}`}>Retraits effectués</div>
            <div className="font-mono-tabular text-xl font-bold mt-1">
              {formatFcfa(data.stats.totalWithdrawalsFcfa)}
            </div>
          </div>
          <div className={`rounded-2xl border p-4 ${theme.cardClass}`}>
            <div className={`text-xs ${theme.textSecondaryClass}`}>Soldes dispo</div>
            <div className="font-mono-tabular text-xl font-bold mt-1">
              {formatFcfa(data.stats.totalUserAvailableFcfa)}
            </div>
          </div>
          <div className={`rounded-2xl border p-4 ${theme.cardClass}`}>
            <div className={`text-xs ${theme.textSecondaryClass}`}>Soldes bloqués</div>
            <div className="font-mono-tabular text-xl font-bold mt-1">
              {formatFcfa(data.stats.totalUserLockedFcfa)}
            </div>
          </div>
          <div className={`rounded-2xl border p-4 ${theme.cardClass}`}>
            <div className={`text-xs ${theme.textSecondaryClass}`}>Dépôts en attente</div>
            <div className="font-mono-tabular text-xl font-bold mt-1">
              {data.stats.pendingDeposits}
            </div>
          </div>
          <div className={`rounded-2xl border p-4 ${theme.cardClass}`}>
            <div className={`text-xs ${theme.textSecondaryClass}`}>Retraits en attente</div>
            <div className="font-mono-tabular text-xl font-bold mt-1">
              {data.stats.pendingWithdrawals}
            </div>
          </div>
        </div>
      )}

      {tab === 'USERS' && (
        <section className={`rounded-2xl border p-6 overflow-x-auto ${theme.cardClass}`}>
          <table className="w-full text-sm text-left">
            <thead>
              <tr className={`border-b ${theme.borderClass} ${theme.textSecondaryClass}`}>
                <th className="py-2 pr-3">ID / Pseudo</th>
                <th className="py-2 pr-3">Solde Dispo / Bloqué</th>
                <th className="py-2 pr-3">KYC &amp; Pièce</th>
                <th className="py-2 pr-3">Alerte</th>
                <th className="py-2">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-current/10">
              {data.users.map((u) => (
                <tr key={u.id}>
                  <td className="py-3 pr-3">
                    <div className="font-semibold">
                      {u.username}{' '}
                      {u.suspended && (
                        <span className="text-xs text-red-600 dark:text-red-400 font-bold">
                          (SUSPENDU)
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-mono-tabular opacity-75">
                      {u.id} · Né le {u.birthDate || '—'}
                    </div>
                  </td>
                  <td className="py-3 pr-3 font-mono-tabular text-xs">
                    {formatFcfa(u.availableFcfa)} / {formatFcfa(u.lockedFcfa)}
                  </td>
                  <td className="py-3 pr-3 text-xs">
                    <div>
                      <strong>{u.kycStatus}</strong>
                    </div>
                    <div className="opacity-75">{u.kycDocumentRef || '—'}</div>
                  </td>
                  <td className="py-3 pr-3 text-xs">
                    {u.flaggedSuspicious ? (
                      <span className="text-red-600 dark:text-red-400 font-bold">
                        Suspect : {u.flagReason}
                      </span>
                    ) : (
                      'Normal'
                    )}
                  </td>
                  <td className="py-3 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        void runAdminAction(
                          () =>
                            apiRequest(`/api/admin/users/${u.id}/kyc`, {
                              method: 'POST',
                              body: { status: 'VERIFIE' },
                            }).then(() => undefined),
                          `KYC validé pour ${u.username}.`
                        )
                      }
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                    >
                      Valider KYC
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void runAdminAction(
                          () =>
                            apiRequest(`/api/admin/users/${u.id}/kyc`, {
                              method: 'POST',
                              body: { status: 'REJETE' },
                            }).then(() => undefined),
                          `KYC rejeté pour ${u.username}.`
                        )
                      }
                      className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-xs font-semibold cursor-pointer"
                    >
                      Rejeter KYC
                    </button>
                    {u.id !== user.id && (
                      <button
                        type="button"
                        onClick={() =>
                          void runAdminAction(
                            () =>
                              apiRequest(`/api/admin/users/${u.id}/suspend`, {
                                method: 'POST',
                                body: {
                                  suspended: !u.suspended,
                                  reason: u.suspended ? '' : 'Contrôle conformité administrateur',
                                },
                              }).then(() => undefined),
                            u.suspended
                              ? `Compte ${u.username} réactivé.`
                              : `Compte ${u.username} suspendu.`
                          )
                        }
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                          u.suspended
                            ? 'bg-sky-600 text-white'
                            : 'bg-amber-600 text-white'
                        }`}
                      >
                        {u.suspended ? 'Réactiver' : 'Suspendre'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {tab === 'DEPOSITS' && (
        <section className={`rounded-2xl border p-6 space-y-4 ${theme.cardClass}`}>
          <p className={`text-xs ${theme.textSecondaryClass}`}>
            La confirmation d’un dépôt exige la référence opérateur réelle
            vérifiée. Contrôlez la référence joueur et la capture éventuelle
            avant de créditer le portefeuille.
          </p>
          <div className="divide-y divide-current/10">
            {data.deposits.map((d) => {
              const isActionable =
                d.status === 'EN_ATTENTE' || d.status === 'EN_ATTENTE_VALIDATION';
              return (
                <div
                  key={d.id}
                  className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-sm"
                >
                  <div className="space-y-1">
                    <div className="font-semibold">
                      {d.username} · {d.operator} · {formatFcfa(d.amountFcfa)}
                    </div>
                    <div className="text-xs font-mono-tabular opacity-80">
                      {d.reference} · {d.phoneNumber || 'Wave Lien'} · Statut :{' '}
                      <strong>{d.status}</strong>
                    </div>
                    {d.userTxRef && (
                      <div className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                        Réf. soumise par joueur :{' '}
                        <span className="font-mono-tabular">{d.userTxRef}</span>
                        {d.proofNote ? ` (${d.proofNote})` : ''}
                      </div>
                    )}
                    {d.proofImageData && (
                      <button
                        type="button"
                        onClick={() => setProofPreviewUrl(d.proofImageData)}
                        className="text-xs underline font-semibold cursor-pointer"
                      >
                        Voir la capture preuve de paiement
                      </button>
                    )}
                  </div>
                  {isActionable && (
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        value={txRefMap[d.id] ?? d.userTxRef ?? ''}
                        onChange={(e) =>
                          setTxRefMap((prev) => ({
                            ...prev,
                            [d.id]: e.target.value,
                          }))
                        }
                        placeholder="Réf. opérateur réelle..."
                        className={`rounded-xl border px-3 py-1.5 text-xs ${theme.inputClass}`}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          void runAdminAction(
                            () =>
                              apiRequest(`/api/admin/deposits/${d.id}/reconcile`, {
                                method: 'POST',
                                body: {
                                  action: 'CONFIRM',
                                  providerTxId: txRefMap[d.id] ?? d.userTxRef ?? '',
                                },
                              }).then(() => undefined),
                            `Dépôt ${d.reference} crédité.`
                          )
                        }
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                      >
                        Valider &amp; Créditer
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void runAdminAction(
                            () =>
                              apiRequest(`/api/admin/deposits/${d.id}/reconcile`, {
                                method: 'POST',
                                body: {
                                  action: 'FAIL',
                                  adminNote: 'Paiement introuvable lors du contrôle',
                                },
                              }).then(() => undefined),
                            `Dépôt ${d.reference} marqué échoué.`
                          )
                        }
                        className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold cursor-pointer"
                      >
                        Refuser
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {proofPreviewUrl && (
            <div
              className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
              onClick={() => setProofPreviewUrl(null)}
            >
              <div className="max-w-lg w-full bg-white dark:bg-slate-900 rounded-2xl p-4 space-y-3">
                <img
                  src={proofPreviewUrl}
                  alt="Preuve de paiement client"
                  className="w-full max-h-[75vh] object-contain rounded-xl"
                />
                <button
                  type="button"
                  onClick={() => setProofPreviewUrl(null)}
                  className={`w-full rounded-xl py-2.5 text-sm font-bold cursor-pointer ${theme.buttonSecondaryClass}`}
                >
                  Fermer l’aperçu
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {tab === 'WITHDRAWALS' && (
        <section className={`rounded-2xl border p-6 space-y-4 ${theme.cardClass}`}>
          <div className="divide-y divide-current/10">
            {data.withdrawals.map((w) => {
              const badge = getWithdrawalStatusBadge(w.status);
              const isOpen =
                w.status === 'EN_ATTENTE' ||
                w.status === 'EN_COURS_VERIFICATION' ||
                w.status === 'VALIDE';
              return (
                <div
                  key={w.id}
                  className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-sm"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">
                        {w.username} ({w.firstName} {w.lastName}) ·{' '}
                        {formatFcfa(w.amountFcfa)}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded border text-xs font-bold ${badge.classes}`}
                      >
                        {badge.label}
                      </span>
                    </div>
                    <div className="text-xs font-mono-tabular opacity-80">
                      {w.operator} · {w.phoneNumber} · {w.email} · {w.reference}
                    </div>
                    {w.rejectionReason && (
                      <div className="text-xs text-red-600 dark:text-red-400">
                        Motif : {w.rejectionReason}
                      </div>
                    )}
                  </div>

                  {isOpen && (
                    <div className="flex flex-wrap gap-2">
                      {w.status === 'EN_ATTENTE' && (
                        <button
                          type="button"
                          onClick={() =>
                            void runAdminAction(
                              () =>
                                apiRequest(`/api/admin/withdrawals/${w.id}/status`, {
                                  method: 'POST',
                                  body: { status: 'EN_COURS_VERIFICATION' },
                                }).then(() => undefined),
                              `Retrait ${w.reference} passé EN COURS DE VÉRIFICATION.`
                            )
                          }
                          className="px-3 py-1.5 rounded-lg bg-orange-600 text-white text-xs font-bold cursor-pointer"
                        >
                          Vérification (Orange)
                        </button>
                      )}
                      <input
                        type="text"
                        value={txRefMap[w.id] ?? ''}
                        onChange={(e) =>
                          setTxRefMap((prev) => ({
                            ...prev,
                            [w.id]: e.target.value,
                          }))
                        }
                        placeholder="Réf. transfert opérateur..."
                        className={`rounded-xl border px-3 py-1.5 text-xs ${theme.inputClass}`}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          void runAdminAction(
                            () =>
                              apiRequest(`/api/admin/withdrawals/${w.id}/status`, {
                                method: 'POST',
                                body: {
                                  status: 'RETRAIT_EFFECTUE',
                                  providerTxId: txRefMap[w.id] ?? '',
                                },
                              }).then(() => undefined),
                            `Retrait ${w.reference} marqué RETRAIT EFFECTUÉ.`
                          )
                        }
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                      >
                        Retrait effectué (Vert)
                      </button>
                      <input
                        type="text"
                        value={rejectionMap[w.id] ?? ''}
                        onChange={(e) =>
                          setRejectionMap((prev) => ({
                            ...prev,
                            [w.id]: e.target.value,
                          }))
                        }
                        placeholder="Motif si refus..."
                        className={`rounded-xl border px-3 py-1.5 text-xs ${theme.inputClass}`}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          void runAdminAction(
                            () =>
                              apiRequest(`/api/admin/withdrawals/${w.id}/status`, {
                                method: 'POST',
                                body: {
                                  status: 'REFUSE',
                                  rejectionReason:
                                    rejectionMap[w.id]?.trim() ||
                                    'Vérification non conforme',
                                },
                              }).then(() => undefined),
                            `Retrait ${w.reference} refusé et remboursé.`
                          )
                        }
                        className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold cursor-pointer"
                      >
                        Refuser + Rembourser
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {tab === 'GAMES' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className={`rounded-2xl border p-6 space-y-4 ${theme.cardClass}`}>
            <h2 className="font-display text-xl font-bold">
              Ajouter une question phonétique
            </h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAdminAction(
                  () =>
                    apiRequest('/api/admin/riddles', {
                      method: 'POST',
                      body: newRiddle,
                    }).then(() => {
                      setNewRiddle({
                        phonetic: '',
                        answer: '',
                        language: 'Français',
                        difficulty: 'Moyen',
                        meaning: '',
                      });
                    }),
                  'Nouvelle énigme ajoutée au catalogue.'
                );
              }}
              className="space-y-3"
            >
              <input
                type="text"
                required
                placeholder="Phonétique (ex. We art heure)"
                value={newRiddle.phonetic}
                onChange={(e) =>
                  setNewRiddle((p) => ({ ...p, phonetic: e.target.value }))
                }
                className={`w-full rounded-xl border px-3 py-2 text-sm ${theme.inputClass}`}
              />
              <input
                type="text"
                required
                placeholder="Réponse exacte (ex. Water)"
                value={newRiddle.answer}
                onChange={(e) =>
                  setNewRiddle((p) => ({ ...p, answer: e.target.value }))
                }
                className={`w-full rounded-xl border px-3 py-2 text-sm ${theme.inputClass}`}
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={newRiddle.language}
                  onChange={(e) =>
                    setNewRiddle((p) => ({
                      ...p,
                      language: e.target.value as Language,
                    }))
                  }
                  className={`rounded-xl border px-3 py-2 text-sm ${theme.inputClass}`}
                >
                  {LANGUAGES.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
                <select
                  value={newRiddle.difficulty}
                  onChange={(e) =>
                    setNewRiddle((p) => ({
                      ...p,
                      difficulty: e.target.value as Difficulty,
                    }))
                  }
                  className={`rounded-xl border px-3 py-2 text-sm ${theme.inputClass}`}
                >
                  {DIFFICULTIES.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <input
                type="text"
                placeholder="Signification / explication"
                value={newRiddle.meaning}
                onChange={(e) =>
                  setNewRiddle((p) => ({ ...p, meaning: e.target.value }))
                }
                className={`w-full rounded-xl border px-3 py-2 text-sm ${theme.inputClass}`}
              />
              <button
                type="submit"
                className={`w-full rounded-xl px-4 py-2.5 text-sm font-bold cursor-pointer ${theme.accentBgClass}`}
              >
                Ajouter l’énigme
              </button>
            </form>

            <div className="space-y-2 pt-2">
              <h3 className="text-sm font-bold">
                Questions personnalisées ({data.customRiddles.length})
              </h3>
              {data.customRiddles.map((r) => (
                <div
                  key={r.id}
                  className={`rounded-xl border p-3 flex items-center justify-between text-xs ${theme.cardMutedClass}`}
                >
                  <span>
                    « {r.phonetic} » → <strong>{r.answer}</strong> ({r.language} ·{' '}
                    {r.difficulty})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void runAdminAction(
                        () =>
                          apiRequest(`/api/admin/riddles/${r.id}`, {
                            method: 'DELETE',
                          }).then(() => undefined),
                        'Énigme supprimée.'
                      )
                    }
                    className="text-red-600 dark:text-red-400 font-semibold cursor-pointer"
                  >
                    Supprimer
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className={`rounded-2xl border p-6 space-y-3 ${theme.cardClass}`}>
            <h2 className="font-display text-xl font-bold">
              Dernières parties ({data.games.length})
            </h2>
            <div className="divide-y divide-current/10 max-h-[460px] overflow-y-auto">
              {data.games.map((g) => (
                <div
                  key={g.id}
                  className="py-2.5 flex justify-between text-xs gap-2"
                >
                  <div>
                    <strong>{g.hostUsername}</strong> · {g.mode} · {g.difficulty}
                    <div className="opacity-75 font-mono-tabular">{g.id}</div>
                  </div>
                  <div className="text-right font-mono-tabular">
                    <div>
                      Mise {formatFcfa(g.stakeFcfa)} → {formatFcfa(g.payoutFcfa)}
                    </div>
                    <div>{g.status}</div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {tab === 'FOOTBALL' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className={`rounded-2xl border p-6 space-y-4 ${theme.cardClass}`}>
              <h2 className="font-display text-xl font-bold">
                Championnats autorisés
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {data.competitions.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() =>
                      void runAdminAction(
                        () =>
                          apiRequest(`/api/admin/competitions/${c.id}`, {
                            method: 'PATCH',
                            body: { enabled: !c.enabled },
                          }).then(() => undefined),
                        `Compétition ${c.name} mise à jour.`
                      )
                    }
                    className={`rounded-xl border px-3 py-2 text-left text-xs font-semibold cursor-pointer flex justify-between ${
                      c.enabled
                        ? `${theme.accentSoftClass}`
                        : `${theme.buttonSecondaryClass} opacity-60`
                    }`}
                  >
                    <span>{c.name}</span>
                    <span>{c.enabled ? 'Actif' : 'Inactif'}</span>
                  </button>
                ))}
              </div>
            </section>

            <section className={`rounded-2xl border p-6 space-y-4 ${theme.cardClass}`}>
              <h2 className="font-display text-xl font-bold">
                Publier une rencontre officielle (Sports / FIFA / Esports)
              </h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const {
                    competitionId,
                    homeTeam,
                    awayTeam,
                    homeLogoUrl,
                    awayLogoUrl,
                    kickoffAt,
                    edition,
                    matchMode,
                    players,
                    ...explicitOdds
                  } = newMatch;
                  void runAdminAction(
                    () =>
                      apiRequest('/api/admin/matches', {
                        method: 'POST',
                        body: {
                          competitionId,
                          homeTeam,
                          awayTeam,
                          homeLogoUrl,
                          awayLogoUrl,
                          kickoffAt,
                          edition,
                          matchMode,
                          players,
                          explicitOdds,
                        },
                      }).then(() => {
                        setNewMatch((p) => ({
                          ...p,
                          homeTeam: '',
                          awayTeam: '',
                          homeLogoUrl: '',
                          awayLogoUrl: '',
                          kickoffAt: '',
                          players: '',
                          homeOdd: '',
                          drawOdd: '',
                          awayOdd: '',
                          dc1X: '',
                          dc12: '',
                          dcX2: '',
                          over25: '',
                          under25: '',
                          bttsYes: '',
                          bttsNo: '',
                          cornersOver85: '',
                          cornersUnder85: '',
                          cardsOver35: '',
                          cardsUnder35: '',
                          scorerOdd: '',
                        }));
                      }),
                    'Rencontre officielle publiée avec vos cotes explicites.'
                  );
                }}
                className="space-y-3"
              >
                <select
                  value={newMatch.competitionId}
                  onChange={(e) =>
                    setNewMatch((p) => ({ ...p, competitionId: e.target.value }))
                  }
                  className={`w-full rounded-xl border px-3 py-2 text-sm ${theme.inputClass}`}
                >
                  {data.competitions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.sportType})
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    placeholder="Équipe domicile"
                    value={newMatch.homeTeam}
                    onChange={(e) =>
                      setNewMatch((p) => ({ ...p, homeTeam: e.target.value }))
                    }
                    className={`rounded-xl border px-3 py-2 text-sm ${theme.inputClass}`}
                  />
                  <input
                    type="text"
                    required
                    placeholder="Équipe extérieure"
                    value={newMatch.awayTeam}
                    onChange={(e) =>
                      setNewMatch((p) => ({ ...p, awayTeam: e.target.value }))
                    }
                    className={`rounded-xl border px-3 py-2 text-sm ${theme.inputClass}`}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="url"
                    placeholder="URL logo domicile (optionnel)"
                    value={newMatch.homeLogoUrl}
                    onChange={(e) =>
                      setNewMatch((p) => ({ ...p, homeLogoUrl: e.target.value }))
                    }
                    className={`rounded-xl border px-3 py-2 text-xs ${theme.inputClass}`}
                  />
                  <input
                    type="url"
                    placeholder="URL logo extérieur (optionnel)"
                    value={newMatch.awayLogoUrl}
                    onChange={(e) =>
                      setNewMatch((p) => ({ ...p, awayLogoUrl: e.target.value }))
                    }
                    className={`rounded-xl border px-3 py-2 text-xs ${theme.inputClass}`}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="datetime-local"
                    required
                    value={newMatch.kickoffAt}
                    onChange={(e) =>
                      setNewMatch((p) => ({ ...p, kickoffAt: e.target.value }))
                    }
                    className={`rounded-xl border px-3 py-2 text-sm ${theme.inputClass}`}
                  />
                  <input
                    type="text"
                    placeholder="Édition / Mode (ex. FC 24 1v1)"
                    value={newMatch.matchMode}
                    onChange={(e) =>
                      setNewMatch((p) => ({ ...p, matchMode: e.target.value }))
                    }
                    className={`rounded-xl border px-3 py-2 text-sm ${theme.inputClass}`}
                  />
                </div>
                <input
                  type="text"
                  placeholder="Joueurs clés (séparés par virgule)"
                  value={newMatch.players}
                  onChange={(e) =>
                    setNewMatch((p) => ({ ...p, players: e.target.value }))
                  }
                  className={`w-full rounded-xl border px-3 py-2 text-sm ${theme.inputClass}`}
                />
                <div className="space-y-1.5 pt-1">
                  <div className="text-xs font-semibold">
                    Cotes officielles à ouvrir (laisser vide si non publié)
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <input
                      type="number"
                      step="0.01"
                      min="1.02"
                      placeholder="Cote 1"
                      value={newMatch.homeOdd}
                      onChange={(e) =>
                        setNewMatch((p) => ({ ...p, homeOdd: e.target.value }))
                      }
                      className={`rounded-lg border px-2.5 py-1.5 font-mono-tabular ${theme.inputClass}`}
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="1.02"
                      placeholder="Cote N"
                      value={newMatch.drawOdd}
                      onChange={(e) =>
                        setNewMatch((p) => ({ ...p, drawOdd: e.target.value }))
                      }
                      className={`rounded-lg border px-2.5 py-1.5 font-mono-tabular ${theme.inputClass}`}
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="1.02"
                      placeholder="Cote 2"
                      value={newMatch.awayOdd}
                      onChange={(e) =>
                        setNewMatch((p) => ({ ...p, awayOdd: e.target.value }))
                      }
                      className={`rounded-lg border px-2.5 py-1.5 font-mono-tabular ${theme.inputClass}`}
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="1.02"
                      placeholder="1X"
                      value={newMatch.dc1X}
                      onChange={(e) =>
                        setNewMatch((p) => ({ ...p, dc1X: e.target.value }))
                      }
                      className={`rounded-lg border px-2.5 py-1.5 font-mono-tabular ${theme.inputClass}`}
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="1.02"
                      placeholder="12"
                      value={newMatch.dc12}
                      onChange={(e) =>
                        setNewMatch((p) => ({ ...p, dc12: e.target.value }))
                      }
                      className={`rounded-lg border px-2.5 py-1.5 font-mono-tabular ${theme.inputClass}`}
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="1.02"
                      placeholder="X2"
                      value={newMatch.dcX2}
                      onChange={(e) =>
                        setNewMatch((p) => ({ ...p, dcX2: e.target.value }))
                      }
                      className={`rounded-lg border px-2.5 py-1.5 font-mono-tabular ${theme.inputClass}`}
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="1.02"
                      placeholder="+2,5 buts"
                      value={newMatch.over25}
                      onChange={(e) =>
                        setNewMatch((p) => ({ ...p, over25: e.target.value }))
                      }
                      className={`rounded-lg border px-2.5 py-1.5 font-mono-tabular ${theme.inputClass}`}
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="1.02"
                      placeholder="-2,5 buts"
                      value={newMatch.under25}
                      onChange={(e) =>
                        setNewMatch((p) => ({ ...p, under25: e.target.value }))
                      }
                      className={`rounded-lg border px-2.5 py-1.5 font-mono-tabular ${theme.inputClass}`}
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="1.02"
                      placeholder="BTTS Oui"
                      value={newMatch.bttsYes}
                      onChange={(e) =>
                        setNewMatch((p) => ({ ...p, bttsYes: e.target.value }))
                      }
                      className={`rounded-lg border px-2.5 py-1.5 font-mono-tabular ${theme.inputClass}`}
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  className={`w-full rounded-xl px-4 py-2.5 text-sm font-bold cursor-pointer ${theme.accentBgClass}`}
                >
                  Publier la rencontre officielle
                </button>
              </form>
            </section>
          </div>

          <section className={`rounded-2xl border p-6 space-y-4 ${theme.cardClass}`}>
            <h2 className="font-display text-xl font-bold">
              Règlement officiel des matchs &amp; Tickets ({data.tickets.length})
            </h2>
            {data.matches.map((m) => {
              const form = resultForm[m.id] ?? {
                status: 'FINISHED',
                homeScore: '',
                awayScore: '',
                halfTimeHome: '',
                halfTimeAway: '',
                totalCorners: '',
                yellowCards: '',
                redCards: '',
                scorers: '',
              };
              const updateForm = (patch: Partial<typeof form>) =>
                setResultForm((prev) => ({
                  ...prev,
                  [m.id]: { ...form, ...patch },
                }));
              return (
                <div
                  key={m.id}
                  className={`rounded-xl border p-4 space-y-3 ${theme.cardMutedClass}`}
                >
                  <div className="flex justify-between text-sm font-semibold">
                    <span>
                      {m.homeTeam} vs {m.awayTeam} ({m.competitionName})
                    </span>
                    <span>{m.status}</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                    <select
                      value={form.status}
                      onChange={(e) => updateForm({ status: e.target.value })}
                      className={`rounded-lg border px-2 py-1.5 ${theme.inputClass}`}
                    >
                      <option value="FINISHED">FINISHED (Terminé)</option>
                      <option value="POSTPONED">POSTPONED (Reporté)</option>
                      <option value="INTERRUPTED">INTERRUPTED (Interrompu)</option>
                      <option value="CANCELLED">CANCELLED (Annulé)</option>
                    </select>
                    <input
                      type="number"
                      placeholder="Score Dom."
                      value={form.homeScore}
                      onChange={(e) => updateForm({ homeScore: e.target.value })}
                      className={`rounded-lg border px-2 py-1.5 ${theme.inputClass}`}
                    />
                    <input
                      type="number"
                      placeholder="Score Ext."
                      value={form.awayScore}
                      onChange={(e) => updateForm({ awayScore: e.target.value })}
                      className={`rounded-lg border px-2 py-1.5 ${theme.inputClass}`}
                    />
                    <input
                      type="number"
                      placeholder="Total Corners"
                      value={form.totalCorners}
                      onChange={(e) => updateForm({ totalCorners: e.target.value })}
                      className={`rounded-lg border px-2 py-1.5 ${theme.inputClass}`}
                    />
                    <input
                      type="text"
                      placeholder="Buteurs (virgule)"
                      value={form.scorers}
                      onChange={(e) => updateForm({ scorers: e.target.value })}
                      className={`rounded-lg border px-2 py-1.5 ${theme.inputClass}`}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void runAdminAction(
                        () =>
                          apiRequest(`/api/admin/matches/${m.id}/result`, {
                            method: 'POST',
                            body: form,
                          }).then(() => undefined),
                        `Résultat officiel enregistré et tickets réglés automatiquement.`
                      )
                    }
                    className={`px-4 py-2 rounded-lg text-xs font-bold cursor-pointer ${theme.accentBgClass}`}
                  >
                    Publier le résultat officiel &amp; Régler les tickets
                  </button>
                </div>
              );
            })}
          </section>
        </div>
      )}

      {tab === 'CLAIMS' && (
        <section className={`rounded-2xl border p-6 space-y-4 ${theme.cardClass}`}>
          {data.claims.map((c) => (
            <div
              key={c.id}
              className={`rounded-xl border p-4 space-y-2 text-sm ${theme.cardMutedClass}`}
            >
              <div className="flex justify-between font-semibold">
                <span>
                  {c.username} · {c.subject} ({c.reference || 'Sans réf.'})
                </span>
                <span>{c.status}</span>
              </div>
              <p className="text-xs">{c.message}</p>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={claimReplyMap[c.id] ?? c.adminResponse ?? ''}
                  onChange={(e) =>
                    setClaimReplyMap((prev) => ({
                      ...prev,
                      [c.id]: e.target.value,
                    }))
                  }
                  placeholder="Réponse officielle..."
                  className={`flex-1 rounded-xl border px-3 py-1.5 text-xs ${theme.inputClass}`}
                />
                <button
                  type="button"
                  onClick={() =>
                    void runAdminAction(
                      () =>
                        apiRequest(`/api/admin/claims/${c.id}/respond`, {
                          method: 'POST',
                          body: {
                            status: 'RESOLUE',
                            adminResponse: claimReplyMap[c.id] ?? '',
                          },
                        }).then(() => undefined),
                      'Réclamation résolue.'
                    )
                  }
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                >
                  Résoudre
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      {tab === 'LIMITS' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className={`rounded-2xl border p-6 space-y-4 ${theme.cardClass}`}>
            <h2 className="font-display text-xl font-bold">
              Paramètres financiers &amp; Réglementation
            </h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAdminAction(
                  () =>
                    apiRequest<{ config: FinancialConfig }>('/api/admin/config', {
                      method: 'PATCH',
                      body: limitsForm,
                    }).then((res) => {
                      onConfigUpdated(res.config);
                    }),
                  'Paramètres financiers sauvegardés.'
                );
              }}
              className="space-y-3 text-sm"
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs mb-1">Mise min (FCFA)</label>
                  <input
                    type="number"
                    value={limitsForm.minBetFcfa}
                    onChange={(e) =>
                      setLimitsForm((p) =>
                        p ? { ...p, minBetFcfa: Number(e.target.value) } : p
                      )
                    }
                    className={`w-full rounded-xl border px-3 py-2 font-mono-tabular ${theme.inputClass}`}
                  />
                </div>
                <div>
                  <label className="block text-xs mb-1">Dépôt min (FCFA)</label>
                  <input
                    type="number"
                    value={limitsForm.minDepositFcfa}
                    onChange={(e) =>
                      setLimitsForm((p) =>
                        p ? { ...p, minDepositFcfa: Number(e.target.value) } : p
                      )
                    }
                    className={`w-full rounded-xl border px-3 py-2 font-mono-tabular ${theme.inputClass}`}
                  />
                </div>
                <div>
                  <label className="block text-xs mb-1">Retrait min (FCFA)</label>
                  <input
                    type="number"
                    value={limitsForm.minWithdrawalFcfa}
                    onChange={(e) =>
                      setLimitsForm((p) =>
                        p ? { ...p, minWithdrawalFcfa: Number(e.target.value) } : p
                      )
                    }
                    className={`w-full rounded-xl border px-3 py-2 font-mono-tabular ${theme.inputClass}`}
                  />
                </div>
                <div>
                  <label className="block text-xs mb-1">Retrait max (FCFA)</label>
                  <input
                    type="number"
                    value={limitsForm.maxWithdrawalFcfa}
                    onChange={(e) =>
                      setLimitsForm((p) =>
                        p ? { ...p, maxWithdrawalFcfa: Number(e.target.value) } : p
                      )
                    }
                    className={`w-full rounded-xl border px-3 py-2 font-mono-tabular ${theme.inputClass}`}
                  />
                </div>
                <div>
                  <label className="block text-xs mb-1">
                    Plafond gains/jour (FCFA)
                  </label>
                  <input
                    type="number"
                    value={limitsForm.dailyWinCapFcfa}
                    onChange={(e) =>
                      setLimitsForm((p) =>
                        p ? { ...p, dailyWinCapFcfa: Number(e.target.value) } : p
                      )
                    }
                    className={`w-full rounded-xl border px-3 py-2 font-mono-tabular ${theme.inputClass}`}
                  />
                </div>
                <div>
                  <label className="block text-xs mb-1">
                    Tarif assistance ami (FCFA)
                  </label>
                  <input
                    type="number"
                    value={limitsForm.assistanceFeeFcfa}
                    onChange={(e) =>
                      setLimitsForm((p) =>
                        p ? { ...p, assistanceFeeFcfa: Number(e.target.value) } : p
                      )
                    }
                    className={`w-full rounded-xl border px-3 py-2 font-mono-tabular ${theme.inputClass}`}
                  />
                </div>
              </div>
              <input
                type="text"
                value={limitsForm.regulatoryLicense}
                onChange={(e) =>
                  setLimitsForm((p) =>
                    p ? { ...p, regulatoryLicense: e.target.value } : p
                  )
                }
                placeholder="Numéro d’agrément officiel"
                className={`w-full rounded-xl border px-3 py-2 ${theme.inputClass}`}
              />
              <input
                type="url"
                value={limitsForm.apkDownloadUrl}
                onChange={(e) =>
                  setLimitsForm((p) =>
                    p ? { ...p, apkDownloadUrl: e.target.value } : p
                  )
                }
                placeholder="URL publique de l’APK Android signé (optionnel)"
                className={`w-full rounded-xl border px-3 py-2 ${theme.inputClass}`}
              />
              <label className="flex items-center gap-2.5 text-xs font-semibold cursor-pointer py-1">
                <input
                  type="checkbox"
                  checked={Boolean(limitsForm.casinoAuthorized)}
                  onChange={(e) =>
                    setLimitsForm((p) =>
                      p ? { ...p, casinoAuthorized: e.target.checked } : p
                    )
                  }
                />
                <span>
                  Autoriser l’onglet Casino dans le menu principal (uniquement si
                  licence dédiée active)
                </span>
              </label>
              <button
                type="submit"
                className={`w-full rounded-xl px-4 py-3 font-bold cursor-pointer ${theme.accentBgClass}`}
              >
                Mettre à jour la configuration
              </button>
            </form>
          </section>

          <section className={`rounded-2xl border p-6 space-y-4 ${theme.cardClass}`}>
            <h2 className="font-display text-xl font-bold">
              Opérateurs Mobile Money
            </h2>
            {data.operators.map((op) => (
              <div
                key={op.id}
                className={`rounded-xl border p-4 flex items-center justify-between gap-3 ${theme.cardMutedClass}`}
              >
                <div>
                  <div className="font-semibold">{op.name}</div>
                  <div className="text-xs opacity-75">
                    Clés serveur :{' '}
                    {op.apiConfigured ? 'Configurées' : 'Non configurées (.env)'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void runAdminAction(
                      () =>
                        apiRequest(`/api/admin/operators/${op.id}`, {
                          method: 'PATCH',
                          body: { enabled: !op.enabled },
                        }).then(() => undefined),
                      `${op.name} ${op.enabled ? 'désactivé' : 'activé'}.`
                    )
                  }
                  className={`px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer ${
                    op.enabled
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-600 text-white'
                  }`}
                >
                  {op.enabled ? 'Actif' : 'Désactivé'}
                </button>
              </div>
            ))}
          </section>
        </div>
      )}

      {tab === 'AUDIT' && (
        <section className={`rounded-2xl border p-6 space-y-3 ${theme.cardClass}`}>
          <p className={`text-xs ${theme.textSecondaryClass}`}>
            Journal immuable en lecture seule : aucune écriture financière ne
            peut être modifiée ou supprimée.
          </p>
          <div className="divide-y divide-current/10 max-h-[520px] overflow-y-auto text-xs">
            {data.auditLogs.map((log) => (
              <div key={log.id} className="py-2.5 flex justify-between gap-4">
                <div>
                  <strong className="font-mono-tabular">{log.action}</strong> par{' '}
                  <strong>{log.actorUsername}</strong> sur {log.targetType} (
                  <span className="font-mono-tabular">{log.targetId}</span>)
                  <div className="opacity-75 font-mono-tabular mt-0.5">
                    {log.detailsJson}
                  </div>
                </div>
                <div className="font-mono-tabular opacity-75 shrink-0">
                  {new Date(log.createdAt).toLocaleString('fr-FR')}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
