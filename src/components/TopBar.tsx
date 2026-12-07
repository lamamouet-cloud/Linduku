import {
  Coins,
  FileText,
  Home,
  Moon,
  Search,
  Sun,
  Ticket,
  Trophy,
  User as UserIcon,
  X,
} from 'lucide-react';
import { ThemeConfig } from '../data/themes';
import { GameScreen, ThemeId } from '../types/game';
import { formatFcfa } from '../utils/phonetics';

interface TopBarProps {
  theme: ThemeConfig;
  activeScreen: GameScreen;
  availableFcfa: number;
  isAdmin: boolean;
  casinoAuthorized: boolean;
  searchQuery: string;
  slipCount: number;
  onSearchChange: (q: string) => void;
  onToggleDarkLight: (next: ThemeId) => void;
  onNavigate: (screen: GameScreen) => void;
  onOpenRecharge: () => void;
}

export function TopBar({
  theme,
  activeScreen,
  availableFcfa,
  isAdmin,
  casinoAuthorized,
  searchQuery,
  slipCount,
  onSearchChange,
  onToggleDarkLight,
  onNavigate,
  onOpenRecharge,
}: TopBarProps) {
  const menuItems: Array<{ id: GameScreen; label: string }> = [
    { id: 'HOME', label: 'Populaires' },
    { id: 'SPORTS', label: 'Sports' },
    { id: 'ESPORTS', label: 'Esports' },
    { id: 'FIFA', label: 'FIFA' },
    { id: 'LOBBY', label: 'Jeux' },
    { id: 'DUEL', label: 'Duels' },
  ];

  const isGameActive = (id: GameScreen) =>
    activeScreen === id ||
    (id === 'LOBBY' &&
      (activeScreen === 'PLAYING' || activeScreen === 'SUMMARY'));

  return (
    <header className={`sticky top-0 z-30 border-b ${theme.headerClass}`}>
      {/* Ligne 1 : Logo + Recherche + Recharger + Solde + Thème */}
      <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2.5 sm:gap-4">
        <button
          type="button"
          onClick={() => onNavigate('HOME')}
          className="flex items-center gap-2 font-display text-lg sm:text-2xl font-extrabold tracking-tight whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span
            className={`w-8 h-8 rounded-lg flex items-center justify-center text-sm font-black ${theme.accentBgClass}`}
          >
            IF
          </span>
          <span>INDUFUKU</span>
        </button>

        {/* Barre de recherche matchs / compétitions / joueurs */}
        <div className="order-3 sm:order-2 w-full sm:w-auto sm:flex-1 sm:max-w-md relative">
          <Search
            className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${theme.textSecondaryClass}`}
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Rechercher un match, compétition, joueur..."
            aria-label="Rechercher un match, une compétition ou un joueur"
            className={`w-full rounded-xl border pl-9 pr-8 py-2 text-xs sm:text-sm focus:outline-none focus:ring-2 ${theme.inputClass}`}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Effacer la recherche"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Actions droite : Recharger, Solde joueur, Thème clair/sombre */}
        <div className="order-2 sm:order-3 flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenRecharge}
            className={`inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap cursor-pointer min-h-[38px] ${theme.accentBgClass} ${theme.accentHoverClass}`}
          >
            <Coins className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Recharger</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('WALLET')}
            title="Ouvrir mon portefeuille FCFA"
            className={`px-3 py-2 rounded-xl border text-xs sm:text-sm font-mono-tabular font-bold whitespace-nowrap cursor-pointer min-h-[38px] ${
              activeScreen === 'WALLET' || activeScreen === 'WITHDRAW'
                ? theme.accentSoftClass
                : theme.buttonSecondaryClass
            }`}
          >
            {formatFcfa(availableFcfa)}
          </button>

          <button
            type="button"
            onClick={() =>
              onToggleDarkLight(theme.isDark ? 'classique' : 'sombre')
            }
            aria-label={
              theme.isDark ? 'Passer en mode clair' : 'Passer en mode sombre'
            }
            title={theme.isDark ? 'Mode Clair' : 'Mode Sombre'}
            className={`p-2 rounded-xl border cursor-pointer min-h-[38px] min-w-[38px] flex items-center justify-center ${theme.buttonSecondaryClass}`}
          >
            {theme.isDark ? (
              <Sun className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Ligne 2 : Menu principal (Populaires, Sports, Esports, FIFA, Jeux, Casino conditionnel) */}
      <div className={`border-t ${theme.borderClass}`}>
        <div className="max-w-7xl mx-auto px-3 sm:px-6 flex items-center justify-between gap-4 overflow-x-auto">
          <nav
            aria-label="Catégories principales"
            className="flex items-center gap-1 sm:gap-2 py-1.5"
          >
            {menuItems.map((item) => {
              const active = isGameActive(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active
                      ? `${theme.accentBgClass}`
                      : `opacity-80 hover:opacity-100`
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
            {casinoAuthorized && (
              <button
                type="button"
                onClick={() => onNavigate('LOBBY')}
                className="px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer opacity-80 hover:opacity-100"
              >
                Casino
              </button>
            )}
          </nav>

          <div className="hidden lg:flex items-center gap-3 text-xs font-semibold shrink-0 py-1.5">
            <button
              type="button"
              onClick={() => onNavigate('COUPON')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg cursor-pointer ${
                activeScreen === 'COUPON'
                  ? theme.accentSoftClass
                  : 'opacity-80 hover:opacity-100'
              }`}
            >
              <Ticket className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Coupon ({slipCount})</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('HISTORY')}
              className={`px-2.5 py-1.5 rounded-lg cursor-pointer ${
                activeScreen === 'HISTORY'
                  ? theme.accentSoftClass
                  : 'opacity-80 hover:opacity-100'
              }`}
            >
              Historique
            </button>
            <button
              type="button"
              onClick={() => onNavigate('PROFILE')}
              className={`px-2.5 py-1.5 rounded-lg cursor-pointer ${
                activeScreen === 'PROFILE'
                  ? theme.accentSoftClass
                  : 'opacity-80 hover:opacity-100'
              }`}
            >
              Profil
            </button>
            <button
              type="button"
              onClick={() => onNavigate('ADMIN')}
              className={`px-2.5 py-1.5 rounded-lg cursor-pointer ${
                activeScreen === 'ADMIN'
                  ? theme.accentSoftClass
                  : 'opacity-75 hover:opacity-100'
              }`}
            >
              {isAdmin ? 'Admin' : 'Administration'}
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}

interface MobileBottomNavProps {
  theme: ThemeConfig;
  activeScreen: GameScreen;
  slipCount: number;
  onNavigate: (screen: GameScreen) => void;
}

export function MobileBottomNav({
  theme,
  activeScreen,
  slipCount,
  onNavigate,
}: MobileBottomNavProps) {
  const items: Array<{
    id: GameScreen;
    label: string;
    icon: typeof Home;
    badge?: number;
  }> = [
    { id: 'HOME', label: 'Accueil', icon: Home },
    { id: 'SPORTS', label: 'Sports', icon: Trophy },
    { id: 'COUPON', label: 'Coupon', icon: Ticket, badge: slipCount },
    { id: 'HISTORY', label: 'Historique', icon: FileText },
    { id: 'PROFILE', label: 'Profil', icon: UserIcon },
  ];

  return (
    <nav
      aria-label="Navigation mobile"
      className={`lg:hidden fixed bottom-0 inset-x-0 z-40 h-16 border-t grid grid-cols-5 ${theme.headerClass}`}
    >
      {items.map((item) => {
        const Icon = item.icon;
        const active =
          activeScreen === item.id ||
          (item.id === 'SPORTS' &&
            (activeScreen === 'FIFA' || activeScreen === 'ESPORTS'));
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onNavigate(item.id)}
            className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold cursor-pointer ${
              active ? theme.accentTextClass : theme.textSecondaryClass
            }`}
          >
            <div className="relative">
              <Icon className="w-5 h-5" aria-hidden="true" />
              {typeof item.badge === 'number' && item.badge > 0 && (
                <span
                  className={`absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full text-[10px] font-mono-tabular font-bold flex items-center justify-center ${theme.accentBgClass}`}
                >
                  {item.badge}
                </span>
              )}
            </div>
            <span className="truncate max-w-full px-1">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
