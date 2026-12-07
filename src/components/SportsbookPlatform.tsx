import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Coins,
  Gamepad2,
  RefreshCw,
  Swords,
  Trophy,
  Users,
} from 'lucide-react';
import esportsHeroImg from '../assets/images/esports_fifa_arena_1796587465314.jpg';
import sportsHeroImg from '../assets/images/sports_stadium_hero_1796587465459.jpg';
import { ThemeConfig } from '../data/themes';
import {
  FinancialConfig,
  FootballCompetition,
  FootballMatch,
  FootballOddsSelection,
  GameScreen,
  MarketCategoryId,
  SportDivision,
  SportsTicket,
  UserAccount,
} from '../types/game';
import { apiRequest } from '../utils/api';
import { formatFcfa } from '../utils/phonetics';
import { CouponPanel } from './CouponPanel';

interface SportsbookPlatformProps {
  theme: ThemeConfig;
  user: UserAccount;
  config: FinancialConfig;
  mode: 'HOME' | 'SPORTS' | 'FIFA' | 'ESPORTS';
  searchQuery: string;
  slip: FootballOddsSelection[];
  onToggleSelection: (sel: FootballOddsSelection) => void;
  onRemoveSelection: (sel: FootballOddsSelection) => void;
  onUpdateSelection: (sel: FootballOddsSelection) => void;
  onClearSlip: () => void;
  onTicketPlaced: (user: UserAccount, ticket: SportsTicket) => void;
  onNavigate: (screen: GameScreen) => void;
  onOpenRecharge: () => void;
}

const MARKET_CATEGORIES: Array<{
  id: MarketCategoryId;
  label: string;
}> = [
  { id: 'MATCH_RESULT', label: '1N2 / Résultat' },
  { id: 'DOUBLE_CHANCE', label: 'Double chance' },
  { id: 'GOALS', label: 'Buts (O/U)' },
  { id: 'BTTS', label: 'Les 2 marquent' },
  { id: 'CORNERS', label: 'Corners' },
  { id: 'CARDS', label: 'Cartons' },
  { id: 'PLAYERS', label: 'Joueurs' },
];

function TeamCrest({
  name,
  logoUrl,
  theme,
}: {
  name: string;
  logoUrl: string | null;
  theme: ThemeConfig;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');

  if (logoUrl && !imgFailed) {
    return (
      <img
        src={logoUrl}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className="w-8 h-8 rounded-lg object-contain bg-white/90 p-0.5 border border-black/10 shrink-0"
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`w-8 h-8 rounded-lg border flex items-center justify-center text-[11px] font-display font-extrabold shrink-0 ${theme.cardMutedClass}`}
    >
      {initials || 'FC'}
    </div>
  );
}

function MatchChronometer({ kickoffAt }: { kickoffAt: string }) {
  const [elapsed, setElapsed] = useState<string>('0\'');
  useEffect(() => {
    const update = () => {
      const diffMs = Date.now() - new Date(kickoffAt).getTime();
      const diffMin = Math.floor(diffMs / 60000);
      if (diffMin < 0) setElapsed('0\'');
      else if (diffMin > 90) setElapsed('90\'+');
      else setElapsed(`${diffMin}'`);
    };
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [kickoffAt]);
  return <span className="font-mono-tabular font-bold text-red-500 animate-pulse">{elapsed}</span>;
}

export function SportsbookPlatform({
  theme,
  user,
  config,
  mode,
  searchQuery,
  slip,
  onToggleSelection,
  onRemoveSelection,
  onUpdateSelection,
  onClearSlip,
  onTicketPlaced,
  onNavigate,
  onOpenRecharge,
}: SportsbookPlatformProps) {
  const [competitions, setCompetitions] = useState<FootballCompetition[]>([]);
  const [matches, setMatches] = useState<FootballMatch[]>([]);
  const [tickets, setTickets] = useState<SportsTicket[]>([]);
  const [providerStatus, setProviderStatus] = useState<{
    apiFootball: boolean;
    footballData: boolean;
    theOddsApi?: boolean;
    anyConfigured: boolean;
  }>({ apiFootball: false, footballData: false, anyConfigured: false });

  const [selectedCompId, setSelectedCompId] = useState<string>('ALL');
  const [matchTab, setMatchTab] = useState<'UPCOMING' | 'LIVE' | 'FINISHED'>('UPCOMING');
  const [selectedMarketCat, setSelectedMarketCat] =
    useState<MarketCategoryId>('MATCH_RESULT');
  const [expandedMatchIds, setExpandedMatchIds] = useState<Record<string, boolean>>({});
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = async () => {
    try {
      const res = await apiRequest<{
        providerStatus: {
          apiFootball: boolean;
          footballData: boolean;
          theOddsApi?: boolean;
          anyConfigured: boolean;
        };
        competitions: FootballCompetition[];
        matches: FootballMatch[];
        tickets: SportsTicket[];
      }>('/api/football/overview');
      setProviderStatus(res.providerStatus);
      setCompetitions(res.competitions);
      setMatches(res.matches);
      setTickets(res.tickets);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement paris.');
    }
  };

  useEffect(() => {
    void loadOverview();
  }, [mode]);

  useEffect(() => {
    setSelectedCompId('ALL');
  }, [mode]);

  const handleSync = async () => {
    setSyncing(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiRequest<{ message: string }>('/api/football/sync', {
        method: 'POST',
      });
      setMessage(res.message);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur synchronisation.');
    } finally {
      setSyncing(false);
    }
  };

  const targetDivision: SportDivision | null =
    mode === 'FIFA' ? 'FIFA' : mode === 'ESPORTS' ? 'ESPORTS' : mode === 'SPORTS' ? 'FOOTBALL' : null;

  const visibleCompetitions = competitions.filter(
    (c) => c.enabled && (!targetDivision || c.sportType === targetDivision)
  );

  const normalizedSearch = searchQuery.trim().toLowerCase();

  const baseFilteredMatches = matches.filter((m) => {
    if (targetDivision && m.sportType !== targetDivision) return false;
    if (selectedCompId !== 'ALL' && m.competitionId !== selectedCompId) return false;
    if (normalizedSearch) {
      const hay = [
        m.homeTeam,
        m.awayTeam,
        m.competitionName,
        m.edition,
        ...m.players,
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(normalizedSearch)) return false;
    }
    return true;
  });

  const upcomingMatches = baseFilteredMatches.filter(
    (m) => m.status === 'SCHEDULED' || m.status === 'OPEN'
  );
  const liveMatches = baseFilteredMatches.filter(
    (m) => m.status === 'RUNNING' || m.status === 'LIVE'
  );
  const finishedMatches = baseFilteredMatches.filter(
    (m) => m.status === 'FINISHED' || m.status === 'CLOSED' || m.status === 'SETTLED'
  );

  const filteredMatches =
    matchTab === 'UPCOMING'
      ? upcomingMatches
      : matchTab === 'LIVE'
        ? liveMatches
        : finishedMatches;

  const isEsportsOrFifa = mode === 'FIFA' || mode === 'ESPORTS';

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Bannière d'accueil ou section */}
      {mode === 'HOME' && (
        <section className={`rounded-2xl border overflow-hidden grid grid-cols-1 lg:grid-cols-12 ${theme.cardClass}`}>
          <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-5">
            <div className="space-y-3">
              <div className={`text-xs font-bold uppercase tracking-wider ${theme.accentTextClass}`}>
                Plateforme INDUFUKU · FCFA Réel &amp; Compétition
              </div>
              <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight text-balance">
                Paris sportifs, FIFA / EA FC 24, Esports et Défis Phonétiques.
              </h1>
              <p className={`text-sm sm:text-base max-w-xl ${theme.textSecondaryClass}`}>
                Retrouvez les compétitions européennes et africaines, les tournois
                EA SPORTS FC 24 et vos parties rémunérées avec dépôts Wave &amp;
                Orange Money vérifiés.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('SPORTS')}
                className={`rounded-xl px-3.5 py-3 text-left font-semibold text-xs sm:text-sm cursor-pointer flex items-center justify-between ${theme.accentBgClass} ${theme.accentHoverClass}`}
              >
                <span>Sports</span>
                <Trophy className="w-4 h-4 shrink-0" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('FIFA')}
                className={`rounded-xl border px-3.5 py-3 text-left font-semibold text-xs sm:text-sm cursor-pointer flex items-center justify-between ${theme.buttonSecondaryClass}`}
              >
                <span>FIFA / FC 24</span>
                <Gamepad2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('LOBBY')}
                className={`rounded-xl border px-3.5 py-3 text-left font-semibold text-xs sm:text-sm cursor-pointer flex items-center justify-between ${theme.buttonSecondaryClass}`}
              >
                <span>Jeux Phonétiques</span>
                <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('DUEL')}
                className={`rounded-xl border px-3.5 py-3 text-left font-semibold text-xs sm:text-sm cursor-pointer flex items-center justify-between ${theme.buttonSecondaryClass}`}
              >
                <span>Duels Amis</span>
                <Swords className="w-4 h-4 shrink-0" aria-hidden="true" />
              </button>
            </div>

            <div className={`pt-3 border-t flex flex-wrap items-center justify-between gap-3 text-xs ${theme.borderClass}`}>
              <div className="font-mono-tabular">
                Disponible : <strong>{formatFcfa(user.availableFcfa)}</strong> · Bloqué :{' '}
                <strong>{formatFcfa(user.lockedFcfa)}</strong> · Gains :{' '}
                <strong className="text-emerald-600 dark:text-emerald-400">
                  {formatFcfa(user.totalWonFcfa)}
                </strong>
              </div>
              <button
                type="button"
                onClick={onOpenRecharge}
                className="inline-flex items-center gap-1 font-bold underline cursor-pointer"
              >
                <Coins className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Recharger via Wave / Orange Money</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-5 relative min-h-[210px] lg:min-h-full">
            <img
              src={sportsHeroImg}
              alt="Stade de football INDUFUKU en nocturne"
              className="w-full h-full object-cover"
            />
          </div>
        </section>
      )}

      {isEsportsOrFifa && (
        <section className={`rounded-2xl border overflow-hidden grid grid-cols-1 lg:grid-cols-12 ${theme.cardClass}`}>
          <div className="lg:col-span-7 p-6 space-y-3 flex flex-col justify-center">
            <div className={`text-xs font-bold uppercase tracking-wider ${theme.accentTextClass}`}>
              {mode === 'FIFA'
                ? 'EA SPORTS FC 24 · FIFA Virtual 4v4 & FC Pro'
                : 'eChampions League & Compétitions Esports'}
            </div>
            <h1 className="font-display text-3xl font-extrabold tracking-tight">
              {mode === 'FIFA'
                ? 'Rencontres FIFA & EA SPORTS FC 24'
                : 'Tournois Esports Officiels'}
            </h1>
            <p className={`text-sm ${theme.textSecondaryClass}`}>
              Consultez les éditions officielles, modes de match, logos des clubs,
              profils des joueurs et marchés ouverts en temps réel.
            </p>
          </div>
          <div className="lg:col-span-5 relative min-h-[170px]">
            <img
              src={esportsHeroImg}
              alt="Arène FIFA EA SPORTS FC 24 et Esports"
              className="w-full h-full object-cover"
            />
          </div>
        </section>
      )}

      {/* En-tête actions Sports + Sync */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-extrabold tracking-tight">
            {mode === 'HOME'
              ? 'Matchs Populaires & À l’affiche'
              : mode === 'SPORTS'
                ? 'Football · Toutes les compétitions'
                : mode === 'FIFA'
                  ? 'FIFA / EA SPORTS FC 24'
                  : 'Esports'}
          </h2>
          <p className={`text-xs mt-0.5 ${theme.textSecondaryClass}`}>
            {filteredMatches.length} rencontre(s) affichée(s) · Zéro donnée simulée
          </p>
        </div>

        <button
          type="button"
          disabled={syncing}
          onClick={() => void handleSync()}
          className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs sm:text-sm font-semibold cursor-pointer min-h-[40px] disabled:opacity-60 ${theme.buttonSecondaryClass}`}
        >
          <RefreshCw
            className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>Synchroniser flux officiels</span>
        </button>
      </div>

      {!providerStatus.anyConfigured && (
        <div
          className={`rounded-2xl border p-4 text-xs sm:text-sm flex items-start gap-3 ${theme.cardMutedClass}`}
        >
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <strong>Flux externe non connecté :</strong> configurez{' '}
            <code className="font-mono">API_FOOTBALL_KEY</code> ou{' '}
            <code className="font-mono">FOOTBALL_DATA_API_KEY</code> sur le serveur
            pour importer automatiquement les matchs et cotes officielles, ou
            publiez des rencontres officielles avec leurs cotes depuis l’espace{' '}
            <button
              type="button"
              onClick={() => onNavigate('ADMIN')}
              className="underline font-bold cursor-pointer"
            >
              Administration
            </button>
            .
          </div>
        </div>
      )}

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

      {/* Filtres compétitions */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSelectedCompId('ALL')}
          className={`px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
            selectedCompId === 'ALL' ? theme.accentBgClass : theme.buttonSecondaryClass
          }`}
        >
          Toutes ({visibleCompetitions.length})
        </button>
        {visibleCompetitions.map((comp) => (
          <button
            key={comp.id}
            type="button"
            onClick={() => setSelectedCompId(comp.id)}
            className={`px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
              selectedCompId === comp.id
                ? theme.accentBgClass
                : theme.buttonSecondaryClass
            }`}
          >
            {comp.name}
          </button>
        ))}
      </div>

      {/* Grille principale Matchs (8 cols) + Coupon sticky desktop (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-4">
          {/* 3 Sections Distinctes : Matchs à venir / En direct / Terminés */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setMatchTab('UPCOMING')}
              className={`rounded-xl border p-3 text-center cursor-pointer transition-all ${
                matchTab === 'UPCOMING'
                  ? `${theme.accentBgClass} font-bold shadow-sm`
                  : theme.buttonSecondaryClass
              }`}
            >
              <div className="text-xs uppercase tracking-wider opacity-80">À venir</div>
              <div className="font-display text-lg font-extrabold">{upcomingMatches.length}</div>
            </button>
            <button
              type="button"
              onClick={() => setMatchTab('LIVE')}
              className={`rounded-xl border p-3 text-center cursor-pointer transition-all ${
                matchTab === 'LIVE'
                  ? 'bg-red-500 text-white border-red-500 font-bold shadow-sm'
                  : theme.buttonSecondaryClass
              }`}
            >
              <div className="text-xs uppercase tracking-wider opacity-80">En direct</div>
              <div className="font-display text-lg font-extrabold">{liveMatches.length}</div>
            </button>
            <button
              type="button"
              onClick={() => setMatchTab('FINISHED')}
              className={`rounded-xl border p-3 text-center cursor-pointer transition-all ${
                matchTab === 'FINISHED'
                  ? `${theme.accentBgClass} font-bold shadow-sm`
                  : theme.buttonSecondaryClass
              }`}
            >
              <div className="text-xs uppercase tracking-wider opacity-80">Terminés</div>
              <div className="font-display text-lg font-extrabold">{finishedMatches.length}</div>
            </button>
          </div>

          {/* 7 catégories de marchés */}
          <div className="flex flex-wrap gap-1.5">
            {MARKET_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedMarketCat(cat.id)}
                className={`px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                  selectedMarketCat === cat.id
                    ? theme.accentBgClass
                    : theme.buttonSecondaryClass
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {filteredMatches.length === 0 ? (
            <div className={`rounded-2xl border p-8 text-center space-y-3 ${theme.cardClass}`}>
              <p className="font-display text-lg font-bold">
                Aucune rencontre disponible pour ce filtre
              </p>
              <p className={`text-sm max-w-lg mx-auto ${theme.textSecondaryClass}`}>
                {normalizedSearch
                  ? `Aucun résultat ne correspond à « ${searchQuery} ».`
                  : 'Aucune rencontre officielle n’a encore été importée ou publiée dans cette division.'}
              </p>
              {user.role === 'admin' && (
                <button
                  type="button"
                  onClick={() => onNavigate('ADMIN')}
                  className={`px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer ${theme.accentBgClass}`}
                >
                  Publier une rencontre dans Admin
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {filteredMatches.map((m) => {
                const catMarkets = m.markets.filter(
                  (mk) => mk.category === selectedMarketCat
                );
                const missingReason =
                  m.marketReasons?.[selectedMarketCat] ||
                  'Aucune cote officielle publiée pour cette catégorie sur cette rencontre.';
                const showProfiles = Boolean(expandedMatchIds[m.id] || isEsportsOrFifa);

                return (
                  <article
                    key={m.id}
                    className={`rounded-2xl border p-5 space-y-4 ${theme.cardClass}`}
                  >
                    {/* En-tête rencontre avec logos et score */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-2 min-w-0">
                        <div className={`text-xs flex flex-wrap items-center gap-2 ${theme.textSecondaryClass}`}>
                          <span className="font-semibold">{m.competitionName}</span>
                          {m.edition && <span>· {m.edition}</span>}
                          {m.matchMode && <span>· {m.matchMode}</span>}
                          <span>
                            · {new Date(m.kickoffAt).toLocaleString('fr-FR')}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                          <div className="flex items-center gap-2">
                            <TeamCrest
                              name={m.homeTeam}
                              logoUrl={m.homeLogoUrl}
                              theme={theme}
                            />
                            <span className="font-display text-base sm:text-lg font-bold">
                              {m.homeTeam}
                            </span>
                          </div>
                          <span className={`text-xs font-bold ${theme.textSecondaryClass}`}>
                            vs
                          </span>
                          <div className="flex items-center gap-2">
                            <TeamCrest
                              name={m.awayTeam}
                              logoUrl={m.awayLogoUrl}
                              theme={theme}
                            />
                            <span className="font-display text-base sm:text-lg font-bold">
                              {m.awayTeam}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="text-left sm:text-right font-mono-tabular shrink-0 flex flex-col sm:items-end gap-1">
                        <div className="flex items-center gap-2">
                          {(m.status === 'LIVE' || m.status === 'RUNNING') && (
                            <MatchChronometer kickoffAt={m.kickoffAt} />
                          )}
                          <span
                            className={`inline-block px-2.5 py-1 rounded-lg border text-xs font-bold ${
                              m.status === 'LIVE' || m.status === 'RUNNING'
                                ? 'border-red-500/40 bg-red-500/15 text-red-600 dark:text-red-400'
                                : m.status === 'FINISHED' || m.status === 'SETTLED'
                                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                  : theme.cardMutedClass
                            }`}
                          >
                            {m.status === 'LIVE' || m.status === 'RUNNING'
                              ? 'EN DIRECT'
                              : m.status === 'SCHEDULED' || m.status === 'OPEN'
                                ? 'À VENIR'
                                : m.status === 'FINISHED' || m.status === 'SETTLED'
                                  ? 'TERMINÉ'
                                  : m.status}
                          </span>
                        </div>
                        {m.homeScore !== null && m.awayScore !== null && (
                          <div className="text-xl font-extrabold mt-1">
                            {m.homeScore} - {m.awayScore}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Cotes du marché actif */}
                    {m.status !== 'SCHEDULED' ? (
                      <div className={`rounded-xl border px-3.5 py-2.5 text-xs ${theme.cardMutedClass}`}>
                        Paris clôturés pour cette rencontre ({m.status}).
                      </div>
                    ) : catMarkets.length === 0 ? (
                      <div className={`rounded-xl border px-3.5 py-2.5 text-xs ${theme.cardMutedClass}`}>
                        {missingReason}
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                        {catMarkets.map((mk) => {
                          const picked = slip.some(
                            (s) =>
                              s.matchId === mk.matchId &&
                              s.marketName === mk.marketName &&
                              s.selectionLabel === mk.selectionLabel
                          );
                          return (
                            <button
                              key={`${mk.marketName}-${mk.selectionLabel}`}
                              type="button"
                              onClick={() => onToggleSelection(mk)}
                              className={`rounded-xl border px-3 py-2.5 text-left flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                                picked
                                  ? `${theme.accentBgClass} border-transparent`
                                  : theme.buttonSecondaryClass
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="text-[11px] opacity-75 truncate">
                                  {mk.marketName}
                                </div>
                                <div className="text-xs font-semibold truncate">
                                  {mk.selectionLabel}
                                </div>
                              </div>
                              <span className="font-mono-tabular text-sm font-bold shrink-0">
                                {mk.odds.toFixed(2)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Profils joueurs & horodatage cotes */}
                    <div className={`pt-2 border-t flex flex-wrap items-center justify-between gap-2 text-[11px] ${theme.borderClass} ${theme.textSecondaryClass}`}>
                      <div>
                        {m.oddsUpdatedAt ? (
                          <span>
                            Cotes mises à jour le{' '}
                            {new Date(m.oddsUpdatedAt).toLocaleString('fr-FR')}
                            {m.oddsProvider ? ` · ${m.oddsProvider}` : ''}
                          </span>
                        ) : (
                          <span>Source : {m.oddsProvider || 'Officielle'}</span>
                        )}
                      </div>

                      {m.playerProfiles.length > 0 && !isEsportsOrFifa && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedMatchIds((p) => ({
                              ...p,
                              [m.id]: !p[m.id],
                            }))
                          }
                          className="inline-flex items-center gap-1 font-semibold underline cursor-pointer"
                        >
                          <Users className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            {showProfiles
                              ? 'Masquer les joueurs'
                              : `Voir les joueurs (${m.playerProfiles.length})`}
                          </span>
                        </button>
                      )}
                    </div>

                    {showProfiles && m.playerProfiles.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 pt-1">
                        {m.playerProfiles.map((p) => (
                          <div
                            key={`${m.id}-${p.name}-${p.club}`}
                            className={`rounded-xl border p-2.5 flex items-center gap-2.5 ${theme.cardMutedClass}`}
                          >
                            {p.photoUrl ? (
                              <img
                                src={p.photoUrl}
                                alt={p.name}
                                referrerPolicy="no-referrer"
                                className="w-10 h-10 rounded-lg object-cover shrink-0 border border-black/10"
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-lg flex items-center justify-center font-display text-xs font-bold border border-current/20 shrink-0">
                                {p.name.slice(0, 2).toUpperCase()}
                              </div>
                            )}
                            <div className="min-w-0 text-xs">
                              <div className="font-bold truncate">{p.name}</div>
                              <div className="opacity-80 truncate">
                                {p.club} · {p.position}
                              </div>
                              <div className="font-mono-tabular text-[11px] opacity-70 truncate">
                                {p.statsLabel}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Colonne droite desktop : Coupon sticky */}
        <aside className="hidden lg:block lg:col-span-4 lg:sticky lg:top-28">
          <CouponPanel
            theme={theme}
            user={user}
            config={config}
            slip={slip}
            tickets={tickets}
            onRemoveSelection={onRemoveSelection}
            onUpdateSelection={onUpdateSelection}
            onClearSlip={onClearSlip}
            onTicketPlaced={onTicketPlaced}
            onOpenRecharge={onOpenRecharge}
          />
        </aside>
      </div>
    </div>
  );
}
