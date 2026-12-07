import { FormEvent, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Lock,
  Palette,
  ShieldCheck,
  User as UserIcon,
  Volume2,
} from 'lucide-react';
import { THEME_LIST, THEMES } from '../data/themes';
import { FinancialConfig, ThemeId, UserAccount } from '../types/game';
import { apiRequest, setAuthToken } from '../utils/api';
import { speakPhoneticText } from '../utils/sound';

interface AuthScreenProps {
  themeId: ThemeId;
  config: FinancialConfig | null;
  onChangeTheme: (id: ThemeId) => void;
  onAuthenticated: (user: UserAccount) => void;
}

const DEMO_EXAMPLES = [
  { phonetic: 'yé eyes', answer: 'Yes', lang: 'Anglais' },
  { phonetic: 'la mat aire', answer: 'La mater', lang: 'Camfranglais' },
  { phonetic: 'Scout hall', answer: 'Secours', lang: 'Français' },
  { phonetic: 'Gou min', answer: 'Goumin', lang: 'Nouchi' },
];

export function AuthScreen({
  themeId,
  config,
  onChangeTheme,
  onAuthenticated,
}: AuthScreenProps) {
  const theme = THEMES[themeId];
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeExampleIdx, setActiveExampleIdx] = useState(0);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      if (mode === 'register') {
        const res = await apiRequest<{ token: string; user: UserAccount }>(
          '/api/auth/register',
          {
            method: 'POST',
            body: {
              username,
              password,
              birthDate,
              email,
              preferredTheme: themeId,
            },
          }
        );
        setAuthToken(res.token);
        onAuthenticated(res.user);
      } else {
        const res = await apiRequest<{ token: string; user: UserAccount }>(
          '/api/auth/login',
          {
            method: 'POST',
            body: { username, password },
          }
        );
        setAuthToken(res.token);
        onAuthenticated(res.user);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erreur d’authentification.'
      );
    } finally {
      setLoading(false);
    }
  };

  const currentDemo = DEMO_EXAMPLES[activeExampleIdx];

  return (
    <div className="min-h-screen flex flex-col justify-between px-4 py-6 sm:px-8 lg:px-12 max-w-6xl mx-auto">
      <header className="flex flex-wrap items-center justify-between gap-4 pb-6">
        <div className="flex items-center gap-3">
          <img
            src="/pwa-192x192.png"
            alt="Logo INDUFUKU"
            className="w-9 h-9 rounded-lg border border-black/10"
          />
          <span className="font-display text-2xl font-extrabold tracking-tight">
            INDUFUKU
          </span>
        </div>

        <div className="flex items-center gap-2">
          <Palette className="w-4 h-4 opacity-75" aria-hidden="true" />
          <label htmlFor="auth-theme-select" className="sr-only">
            Thème visuel
          </label>
          <select
            id="auth-theme-select"
            value={themeId}
            onChange={(e) => onChangeTheme(e.target.value as ThemeId)}
            className={`text-sm font-medium rounded-lg border px-3 py-2 min-h-[40px] cursor-pointer focus:outline-none focus:ring-2 ${theme.inputClass}`}
          >
            {THEME_LIST.map((item) => (
              <option key={item.id} value={item.id}>
                Thème : {item.name}
              </option>
            ))}
          </select>
        </div>
      </header>

      <main className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch my-auto py-4">
        <section className="lg:col-span-7 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <p className={`text-sm font-medium ${theme.accentTextClass}`}>
              INDUFUKU V3.0 · Jeux FCFA · Duels · Pronostics Football
            </p>
            <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight leading-[1.1] text-balance">
              Le jeu, la compétition et la performance en FCFA.
            </h1>
            <p
              className={`text-base sm:text-lg leading-relaxed max-w-xl ${theme.textSecondaryClass}`}
            >
              Déchiffre les énigmes phonétiques en Français, Anglais,
              Camfranglais et Nouchi, affronte tes amis en direct ou pronostique
              les grands championnats de football avec portefeuille FCFA
              sécurisé.
            </p>
          </div>

          <div className={`rounded-2xl border p-6 space-y-5 ${theme.cardClass}`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span
                className={`text-xs font-semibold uppercase tracking-wider ${theme.textSecondaryClass}`}
              >
                Démonstration phonétique
              </span>
              <div className="flex items-center gap-1.5">
                {DEMO_EXAMPLES.map((ex, idx) => (
                  <button
                    key={ex.answer}
                    type="button"
                    onClick={() => setActiveExampleIdx(idx)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      idx === activeExampleIdx
                        ? `${theme.accentBgClass}`
                        : `${theme.buttonSecondaryClass}`
                    }`}
                  >
                    Ex. {idx + 1}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1">
              <div>
                <p className={`text-xs mb-1 ${theme.textSecondaryClass}`}>
                  Suite à lire à voix haute
                </p>
                <p className="font-display text-3xl sm:text-4xl font-bold tracking-tight">
                  « {currentDemo.phonetic} »
                </p>
              </div>
              <button
                type="button"
                onClick={() => speakPhoneticText(currentDemo.phonetic)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[44px] ${theme.buttonSecondaryClass}`}
              >
                <Volume2 className="w-4 h-4" aria-hidden="true" />
                Écouter le son
              </button>
            </div>

            <div
              className={`flex flex-wrap items-center justify-between gap-2 pt-4 border-t text-sm ${theme.borderClass}`}
            >
              <span>
                Réponse :{' '}
                <strong className="font-display text-base">
                  {currentDemo.answer}
                </strong>
              </span>
              <span className={theme.textSecondaryClass}>
                Langue : <strong>{currentDemo.lang}</strong> · Dès{' '}
                {config?.minBetFcfa ?? 50} FCFA
              </span>
            </div>
          </div>

          <div
            className={`rounded-xl border px-4 py-3 text-xs flex items-start gap-2.5 ${theme.cardMutedClass}`}
          >
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <strong>Conformité &amp; Jeu Responsable ({config?.minAge ?? 18}+)</strong>{' '}
              — Exploité par {config?.regulatoryEntity || 'INDUFUKU Gaming SARL'}
              {config?.regulatoryLicense
                ? ` · Agrément n° ${config.regulatoryLicense}`
                : ''}{' '}
              ({config?.regulatoryAuthority || 'Régulation des Jeux'}). Fonds réels
              FCFA strictement séparés des points gratuits.
            </div>
          </div>
        </section>

        <section className="lg:col-span-5 flex flex-col justify-center">
          <div className={`rounded-2xl border p-6 sm:p-8 space-y-6 ${theme.cardClass}`}>
            <div className="space-y-1.5">
              <h2 className="font-display text-2xl font-bold tracking-tight">
                {mode === 'login' ? 'Connexion sécurisée' : 'Créer un compte joueur'}
              </h2>
              <p className={`text-sm ${theme.textSecondaryClass}`}>
                Identifiant unique LDF, portefeuille FCFA vérifié et historique
                comptable sécurisé côté serveur.
              </p>
            </div>

            <div
              className={`grid grid-cols-2 gap-1.5 p-1 rounded-xl border ${theme.cardMutedClass}`}
            >
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`py-2.5 px-3 rounded-lg text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'login'
                    ? `${theme.accentBgClass}`
                    : 'opacity-75 hover:opacity-100'
                }`}
              >
                Se connecter
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className={`py-2.5 px-3 rounded-lg text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'register'
                    ? `${theme.accentBgClass}`
                    : 'opacity-75 hover:opacity-100'
                }`}
              >
                Créer un compte
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="auth-username"
                  className="block text-sm font-semibold"
                >
                  Pseudo
                </label>
                <div className="relative">
                  <UserIcon
                    className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 ${theme.textSecondaryClass}`}
                    aria-hidden="true"
                  />
                  <input
                    id="auth-username"
                    type="text"
                    required
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Ex. KouameSon"
                    className={`w-full rounded-xl border pl-10 pr-4 py-3 text-base focus:outline-none focus:ring-2 ${theme.inputClass}`}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="auth-password"
                  className="block text-sm font-semibold"
                >
                  Mot de passe
                </label>
                <div className="relative">
                  <Lock
                    className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 ${theme.textSecondaryClass}`}
                    aria-hidden="true"
                  />
                  <input
                    id="auth-password"
                    type="password"
                    required
                    autoComplete={
                      mode === 'register' ? 'new-password' : 'current-password'
                    }
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 caractères"
                    className={`w-full rounded-xl border pl-10 pr-4 py-3 text-base focus:outline-none focus:ring-2 ${theme.inputClass}`}
                  />
                </div>
              </div>

              {mode === 'register' && (
                <>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="auth-birthdate"
                      className="block text-sm font-semibold"
                    >
                      Date de naissance (18+ requis pour mises FCFA)
                    </label>
                    <div className="relative">
                      <Calendar
                        className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 ${theme.textSecondaryClass}`}
                        aria-hidden="true"
                      />
                      <input
                        id="auth-birthdate"
                        type="date"
                        required
                        value={birthDate}
                        onChange={(e) => setBirthDate(e.target.value)}
                        className={`w-full rounded-xl border pl-10 pr-4 py-3 text-base focus:outline-none focus:ring-2 ${theme.inputClass}`}
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="auth-email"
                      className="block text-sm font-semibold"
                    >
                      Adresse e-mail (pour reçus de retrait)
                    </label>
                    <input
                      id="auth-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="nom@exemple.com"
                      className={`w-full rounded-xl border px-4 py-3 text-base focus:outline-none focus:ring-2 ${theme.inputClass}`}
                    />
                  </div>
                </>
              )}

              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm font-medium text-red-600 dark:text-red-400"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className={`w-full inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3.5 text-base font-bold transition-colors cursor-pointer min-h-[48px] disabled:opacity-60 ${theme.accentBgClass} ${theme.accentHoverClass}`}
              >
                <span>
                  {loading
                    ? 'Vérification...'
                    : mode === 'login'
                      ? 'Accéder à la plateforme'
                      : 'Créer mon compte'}
                </span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </form>
          </div>
        </section>
      </main>

      <footer
        className={`pt-6 text-xs flex flex-wrap items-center justify-between gap-2 ${theme.textSecondaryClass}`}
      >
        <span>INDUFUKU V3.0 · Jeux à mises FCFA, Duels &amp; Football</span>
        <span>Jeu réservé aux personnes majeures ({config?.minAge ?? 18}+)</span>
      </footer>
    </div>
  );
}
