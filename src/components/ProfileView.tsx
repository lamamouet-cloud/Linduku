import { FormEvent, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  MessageSquare,
  Palette,
  ShieldCheck,
  Trophy,
} from 'lucide-react';
import { THEME_LIST, ThemeConfig } from '../data/themes';
import {
  ClaimRecord,
  LeaderboardEntry,
  ThemeId,
  UserAccount,
} from '../types/game';
import { apiRequest } from '../utils/api';
import { calculateGradeOutOf20, formatFcfa } from '../utils/phonetics';

interface ProfileViewProps {
  theme: ThemeConfig;
  user: UserAccount;
  onChangeTheme: (id: ThemeId) => void;
  onUserUpdated: (user: UserAccount) => void;
  onOpenWithdraw: () => void;
  onLogout: () => void;
}

export function ProfileView({
  theme,
  user,
  onChangeTheme,
  onUserUpdated,
  onOpenWithdraw,
  onLogout,
}: ProfileViewProps) {
  const [firstName, setFirstName] = useState(user.firstName);
  const [lastName, setLastName] = useState(user.lastName);
  const [email, setEmail] = useState(user.email);
  const [phone, setPhone] = useState(user.phone);
  const [birthDate, setBirthDate] = useState(user.birthDate);
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl ?? '');
  const [dailyDepositLimit, setDailyDepositLimit] = useState(
    String(user.dailyDepositLimit)
  );
  const [dailyBetLimit, setDailyBetLimit] = useState(
    String(user.dailyBetLimit)
  );

  const [docRef, setDocRef] = useState(user.kycDocumentRef);
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly' | 'general'>(
    'general'
  );
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);

  const [claims, setClaims] = useState<ClaimRecord[]>([]);
  const [claimSubject, setClaimSubject] = useState('');
  const [claimRef, setClaimRef] = useState('');
  const [claimMessage, setClaimMessage] = useState('');

  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadExtras = async (p: string) => {
    try {
      const [lbRes, clRes] = await Promise.all([
        apiRequest<{ entries: LeaderboardEntry[] }>(
          `/api/leaderboard?period=${p}`
        ),
        apiRequest<{ claims: ClaimRecord[] }>('/api/claims/mine'),
      ]);
      setLeaderboard(lbRes.entries);
      setClaims(clRes.claims);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadExtras(period);
  }, [period]);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      const res = await apiRequest<{ user: UserAccount }>('/api/me/profile', {
        method: 'PATCH',
        body: {
          firstName,
          lastName,
          email,
          phone,
          birthDate,
          avatarUrl,
          dailyDepositLimit: Number(dailyDepositLimit),
          dailyBetLimit: Number(dailyBetLimit),
        },
      });
      onUserUpdated(res.user);
      setFeedback('Profil et limites mis à jour.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur profil.');
    }
  };

  const handleSubmitKyc = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      const res = await apiRequest<{ user: UserAccount }>('/api/me/kyc', {
        method: 'POST',
        body: {
          firstName,
          lastName,
          birthDate,
          documentRef: docRef,
        },
      });
      onUserUpdated(res.user);
      setFeedback('Dossier KYC soumis pour validation administrateur.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur KYC.');
    }
  };

  const handleSelfExclude = async (duration: '24h' | '7d' | '30d' | 'permanent') => {
    setError(null);
    try {
      const res = await apiRequest<{ user: UserAccount }>('/api/me/self-exclude', {
        method: 'POST',
        body: { duration },
      });
      onUserUpdated(res.user);
      setFeedback('Auto-exclusion activée sur votre compte.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.');
    }
  };

  const handleSubmitClaim = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/api/claims', {
        method: 'POST',
        body: {
          subject: claimSubject,
          reference: claimRef,
          message: claimMessage,
        },
      });
      setClaimSubject('');
      setClaimRef('');
      setClaimMessage('');
      setFeedback('Réclamation enregistrée.');
      await loadExtras(period);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur réclamation.');
    }
  };

  const avgGrade = calculateGradeOutOf20(user.totalCorrect, user.totalAnswered);

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Carte Profil Principal */}
      <section className={`rounded-2xl border p-6 sm:p-8 space-y-6 ${theme.cardClass}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            {user.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={user.username}
                referrerPolicy="no-referrer"
                className="w-16 h-16 rounded-2xl object-cover border border-black/10"
              />
            ) : (
              <div
                className={`w-16 h-16 rounded-2xl flex items-center justify-center font-display text-2xl font-extrabold ${theme.accentBgClass}`}
              >
                {user.username.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div>
              <h1 className="font-display text-3xl font-extrabold tracking-tight">
                {user.username}
              </h1>
              <p className={`text-sm ${theme.textSecondaryClass}`}>
                ID : <strong className="font-mono-tabular">{user.id}</strong> ·
                Rang : <strong>{user.rankTitle}</strong> · KYC :{' '}
                <strong>{user.kycStatus}</strong>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onOpenWithdraw}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold cursor-pointer ${theme.accentBgClass}`}
            >
              <Banknote className="w-4 h-4" aria-hidden="true" />
              <span>Retirer ({formatFcfa(user.availableFcfa)})</span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              className={`rounded-xl px-4 py-2.5 text-sm font-semibold cursor-pointer ${theme.buttonSecondaryClass}`}
            >
              Déconnexion
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
          <div className={`rounded-xl border p-3.5 ${theme.cardMutedClass}`}>
            <div className={`text-xs ${theme.textSecondaryClass}`}>Parties</div>
            <div className="font-mono-tabular text-xl font-bold mt-1">
              {user.totalGames}
            </div>
          </div>
          <div className={`rounded-xl border p-3.5 ${theme.cardMutedClass}`}>
            <div className={`text-xs ${theme.textSecondaryClass}`}>Victoires</div>
            <div className="font-mono-tabular text-xl font-bold mt-1">
              {user.totalWins}
            </div>
          </div>
          <div className={`rounded-xl border p-3.5 ${theme.cardMutedClass}`}>
            <div className={`text-xs ${theme.textSecondaryClass}`}>Défaites</div>
            <div className="font-mono-tabular text-xl font-bold mt-1">
              {user.totalLosses}
            </div>
          </div>
          <div className={`rounded-xl border p-3.5 ${theme.cardMutedClass}`}>
            <div className={`text-xs ${theme.textSecondaryClass}`}>Note moyenne</div>
            <div className="font-mono-tabular text-xl font-bold mt-1">
              {avgGrade} / 20
            </div>
          </div>
          <div className={`rounded-xl border p-3.5 ${theme.cardMutedClass}`}>
            <div className={`text-xs ${theme.textSecondaryClass}`}>Gains cumulés</div>
            <div className="font-mono-tabular text-lg font-bold mt-1">
              {formatFcfa(user.totalWonFcfa)}
            </div>
          </div>
          <div className={`rounded-xl border p-3.5 ${theme.cardMutedClass}`}>
            <div className={`text-xs ${theme.textSecondaryClass}`}>
              Retraits effectués
            </div>
            <div className="font-mono-tabular text-lg font-bold mt-1">
              {formatFcfa(user.totalWithdrawnFcfa)}
            </div>
          </div>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm font-medium text-red-600 dark:text-red-400"
        >
          {error}
        </div>
      )}
      {feedback && (
        <div className={`rounded-xl border px-4 py-3 text-sm font-semibold ${theme.accentSoftClass}`}>
          {feedback}
        </div>
      )}

      {/* Classement multi-périodes */}
      <section className={`rounded-2xl border p-6 space-y-4 ${theme.cardClass}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Trophy className="w-5 h-5" aria-hidden="true" />
            <h2 className="font-display text-xl font-bold">Classement</h2>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['daily', 'Journalier'],
                ['weekly', 'Hebdomadaire'],
                ['monthly', 'Mensuel'],
                ['general', 'Général'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setPeriod(id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  period === id
                    ? `${theme.accentBgClass}`
                    : `${theme.buttonSecondaryClass}`
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className={`border-b ${theme.borderClass} ${theme.textSecondaryClass}`}>
                <th className="py-2 pr-3">#</th>
                <th className="py-2 pr-3">Joueur</th>
                <th className="py-2 pr-3">Rang</th>
                <th className="py-2 pr-3 text-right">Victoires</th>
                <th className="py-2 pr-3 text-right">Note moy.</th>
                <th className="py-2 text-right">Gains FCFA</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-current/10">
              {leaderboard.map((row, idx) => (
                <tr key={row.id}>
                  <td className="py-2.5 pr-3 font-mono-tabular font-bold">
                    {idx + 1}
                  </td>
                  <td className="py-2.5 pr-3 font-semibold">{row.username}</td>
                  <td className="py-2.5 pr-3">{row.rankTitle}</td>
                  <td className="py-2.5 pr-3 text-right font-mono-tabular">
                    {row.wins}/{row.games}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono-tabular">
                    {row.avgGrade}/20
                  </td>
                  <td className="py-2.5 text-right font-mono-tabular font-bold">
                    {formatFcfa(row.wonFcfa)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Informations personnelles & Limites de jeu */}
        <section className={`rounded-2xl border p-6 space-y-4 ${theme.cardClass}`}>
          <h2 className="font-display text-xl font-bold">
            Identité, Photo &amp; Limites responsables
          </h2>
          <form onSubmit={handleSaveProfile} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Nom"
                className={`rounded-xl border px-3 py-2.5 text-sm ${theme.inputClass}`}
              />
              <input
                type="text"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="Prénom"
                className={`rounded-xl border px-3 py-2.5 text-sm ${theme.inputClass}`}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="E-mail"
                className={`rounded-xl border px-3 py-2.5 text-sm ${theme.inputClass}`}
              />
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Téléphone"
                className={`rounded-xl border px-3 py-2.5 text-sm ${theme.inputClass}`}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs mb-1">Date de naissance (18+)</label>
                <input
                  type="date"
                  value={birthDate}
                  onChange={(e) => setBirthDate(e.target.value)}
                  className={`w-full rounded-xl border px-3 py-2 text-sm ${theme.inputClass}`}
                />
              </div>
              <div>
                <label className="block text-xs mb-1">URL photo de profil</label>
                <input
                  type="url"
                  value={avatarUrl}
                  onChange={(e) => setAvatarUrl(e.target.value)}
                  placeholder="https://..."
                  className={`w-full rounded-xl border px-3 py-2 text-sm ${theme.inputClass}`}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs mb-1">
                  Limite dépôt / jour (FCFA)
                </label>
                <input
                  type="number"
                  value={dailyDepositLimit}
                  onChange={(e) => setDailyDepositLimit(e.target.value)}
                  className={`w-full rounded-xl border px-3 py-2 text-sm font-mono-tabular ${theme.inputClass}`}
                />
              </div>
              <div>
                <label className="block text-xs mb-1">
                  Limite mise / jour (FCFA)
                </label>
                <input
                  type="number"
                  value={dailyBetLimit}
                  onChange={(e) => setDailyBetLimit(e.target.value)}
                  className={`w-full rounded-xl border px-3 py-2 text-sm font-mono-tabular ${theme.inputClass}`}
                />
              </div>
            </div>
            <button
              type="submit"
              className={`w-full rounded-xl px-4 py-3 text-sm font-bold cursor-pointer ${theme.accentBgClass}`}
            >
              Enregistrer mon profil
            </button>
          </form>
        </section>

        {/* KYC & Auto-exclusion */}
        <section className={`rounded-2xl border p-6 space-y-5 ${theme.cardClass}`}>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            <h2 className="font-display text-xl font-bold">
              Vérification KYC &amp; Auto-exclusion
            </h2>
          </div>

          <form onSubmit={handleSubmitKyc} className="space-y-3">
            <p className={`text-xs ${theme.textSecondaryClass}`}>
              Statut actuel : <strong>{user.kycStatus}</strong>. Nécessaire
              pour effectuer des retraits Mobile Money.
            </p>
            <input
              type="text"
              required
              value={docRef}
              onChange={(e) => setDocRef(e.target.value)}
              placeholder="Numéro CNI / Passeport / Attestation"
              className={`w-full rounded-xl border px-3 py-2.5 text-sm ${theme.inputClass}`}
            />
            <button
              type="submit"
              className={`w-full rounded-xl px-4 py-2.5 text-sm font-semibold cursor-pointer ${theme.buttonSecondaryClass}`}
            >
              Soumettre mon justificatif d’identité
            </button>
          </form>

          <div className={`pt-4 border-t space-y-2.5 ${theme.borderClass}`}>
            <div className="flex items-center gap-2 text-sm font-semibold">
              <AlertTriangle className="w-4 h-4 text-amber-500" aria-hidden="true" />
              <span>Outils d’auto-exclusion</span>
            </div>
            {user.selfExcludedUntil && (
              <p className="text-xs text-red-600 dark:text-red-400">
                Auto-exclusion active jusqu’au{' '}
                {new Date(user.selfExcludedUntil).toLocaleString('fr-FR')}.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['24h', 'Pause 24h'],
                  ['7d', '7 jours'],
                  ['30d', '30 jours'],
                  ['permanent', 'Permanente'],
                ] as const
              ).map(([dur, label]) => (
                <button
                  key={dur}
                  type="button"
                  onClick={() => void handleSelfExclude(dur)}
                  className="px-3 py-2 rounded-xl border border-red-500/40 text-xs font-semibold text-red-600 dark:text-red-400 cursor-pointer"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Thèmes visuels & Réclamations */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className={`rounded-2xl border p-6 space-y-4 ${theme.cardClass}`}>
          <div className="flex items-center gap-2">
            <Palette className="w-5 h-5" aria-hidden="true" />
            <h2 className="font-display text-xl font-bold">
              Thèmes visuels (5 ambiances)
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {THEME_LIST.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeTheme(item.id)}
                className={`rounded-xl border p-3 text-left cursor-pointer ${
                  item.id === theme.id
                    ? `${theme.accentSoftClass} border-2`
                    : `${theme.buttonSecondaryClass}`
                }`}
              >
                <div className="font-semibold text-sm">{item.name}</div>
                <div className="text-xs opacity-75">{item.subtitle}</div>
              </button>
            ))}
          </div>
        </section>

        <section className={`rounded-2xl border p-6 space-y-4 ${theme.cardClass}`}>
          <div className="flex items-center gap-2">
            <MessageSquare className="w-5 h-5" aria-hidden="true" />
            <h2 className="font-display text-xl font-bold">
              Réclamations &amp; Support
            </h2>
          </div>
          <form onSubmit={handleSubmitClaim} className="space-y-2.5">
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                required
                value={claimSubject}
                onChange={(e) => setClaimSubject(e.target.value)}
                placeholder="Objet (ex. Dépôt / Ticket)"
                className={`rounded-xl border px-3 py-2 text-sm ${theme.inputClass}`}
              />
              <input
                type="text"
                value={claimRef}
                onChange={(e) => setClaimRef(e.target.value)}
                placeholder="Référence (ex. WDR-...)"
                className={`rounded-xl border px-3 py-2 text-sm ${theme.inputClass}`}
              />
            </div>
            <textarea
              required
              rows={2}
              value={claimMessage}
              onChange={(e) => setClaimMessage(e.target.value)}
              placeholder="Décrivez votre demande..."
              className={`w-full rounded-xl border px-3 py-2 text-sm ${theme.inputClass}`}
            />
            <button
              type="submit"
              className={`rounded-xl px-4 py-2.5 text-sm font-bold cursor-pointer ${theme.accentBgClass}`}
            >
              Envoyer la réclamation
            </button>
          </form>

          {claims.length > 0 && (
            <div className="space-y-2 pt-2">
              {claims.map((c) => (
                <div
                  key={c.id}
                  className={`rounded-xl border p-3 text-xs ${theme.cardMutedClass}`}
                >
                  <div className="flex justify-between font-semibold">
                    <span>{c.subject}</span>
                    <span>{c.status}</span>
                  </div>
                  {c.adminResponse && (
                    <div className="mt-1 opacity-85">
                      Réponse admin : {c.adminResponse}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
