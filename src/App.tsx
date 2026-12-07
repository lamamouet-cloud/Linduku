import { useEffect, useRef, useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard';
import { AuthScreen } from './components/AuthScreen';
import { ConfettiCanvas } from './components/ConfettiCanvas';
import { CouponPanel } from './components/CouponPanel';
import { DuelArena } from './components/DuelArena';
import { GameArena } from './components/GameArena';
import { HistoryView } from './components/HistoryView';
import { OfflineIndicator } from './components/PWAManager';
import { ProfileView } from './components/ProfileView';
import { RoundSummary } from './components/RoundSummary';
import { SportsbookPlatform } from './components/SportsbookPlatform';
import { ThemeBackground } from './components/ThemeBackground';
import { MobileBottomNav, TopBar } from './components/TopBar';
import { WalletDepositModal } from './components/WalletDepositModal';
import { WalletView } from './components/WalletView';
import { WithdrawPage } from './components/WithdrawPage';
import { THEMES } from './data/themes';
import {
  DepositRecord,
  Difficulty,
  FinancialConfig,
  FootballOddsSelection,
  FriendRelation,
  GameScreen,
  GameSessionRecord,
  LedgerEntry,
  OperatorConfig,
  RankTitle,
  Riddle,
  RiddleCategory,
  RoundAnswerRecord,
  SportsTicket,
  ThemeId,
  UserAccount,
  WalletSummary,
  WithdrawalRecord,
} from './types/game';
import { apiRequest, getAuthToken, setAuthToken } from './utils/api';
import { soundEngine } from './utils/sound';

const DEFAULT_CONFIG: FinancialConfig = {
  minBetFcfa: 50,
  minDepositFcfa: 150,
  minWithdrawalFcfa: 5000,
  maxWithdrawalFcfa: 300000,
  dailyWinCapFcfa: 600000,
  assistanceFeeFcfa: 200,
  minAge: 18,
  regulatoryEntity: 'INDUFUKU Gaming SARL',
  regulatoryLicense: '',
  regulatoryAuthority: 'Autorité Nationale de Régulation des Jeux',
  apkDownloadUrl: '',
  casinoAuthorized: false,
};

export default function App() {
  const [user, setUser] = useState<UserAccount | null>(null);
  const [config, setConfig] = useState<FinancialConfig>(DEFAULT_CONFIG);
  const [operators, setOperators] = useState<OperatorConfig[]>([]);
  const [needsAdminBootstrap, setNeedsAdminBootstrap] = useState(false);

  const [themeId, setThemeId] = useState<ThemeId>('sombre');
  const [screen, setScreen] = useState<GameScreen>('HOME');
  const [searchQuery, setSearchQuery] = useState('');

  // Persistent Sportsbook Coupon State
  const [slip, setSlip] = useState<FootballOddsSelection[]>([]);

  // Solo Game State
  const [selectedCategory, setSelectedCategory] =
    useState<RiddleCategory>('Toutes');
  const [selectedDifficulty, setSelectedDifficulty] = useState<
    Difficulty | 'Mixte'
  >('Mixte');
  const [selectedStage, setSelectedStage] = useState<number>(1);
  const [stakeFcfa, setStakeFcfa] = useState<number>(0);

  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [activePotentialWin, setActivePotentialWin] = useState<number>(0);
  const [roundRiddles, setRoundRiddles] = useState<Riddle[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [submittedAnswers, setSubmittedAnswers] = useState<
    Array<{ userAnswer: string; userLanguage: string; hintsUsed: number }>
  >([]);
  const [hintPenaltyPoints, setHintPenaltyPoints] = useState(0);

  const [summaryData, setSummaryData] = useState<{
    won: boolean;
    minCorrectToWin: number;
    records: RoundAnswerRecord[];
    gradeOutOf20: number;
    rank: RankTitle;
    freePointsEarned: number;
    payoutFcfa: number;
    netProfitFcfa: number;
  } | null>(null);

  // History, Wallet & Social State
  const [walletSummary, setWalletSummary] = useState<WalletSummary | null>(null);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [deposits, setDeposits] = useState<DepositRecord[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRecord[]>([]);
  const [gamesHistory, setGamesHistory] = useState<GameSessionRecord[]>([]);
  const [ticketsHistory, setTicketsHistory] = useState<SportsTicket[]>([]);
  const [friends, setFriends] = useState<FriendRelation[]>([]);
  const [duelRefreshSignal, setDuelRefreshSignal] = useState(0);
  const [incomingAssistHint, setIncomingAssistHint] = useState<string | null>(
    null
  );

  // UI Overlays & Effects
  const [rechargeOpen, setRechargeOpen] = useState(false);
  const [confettiKey, setConfettiKey] = useState(0);
  const [soundMuted, setSoundMuted] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const seenIdsRef = useRef<Set<string>>(new Set());
  const generationSeedRef = useRef(0);
  const theme = THEMES[themeId] ?? THEMES.sombre;

  const loadPublicConfig = async () => {
    try {
      const res = await apiRequest<{
        config: FinancialConfig;
        operators: OperatorConfig[];
        needsAdminBootstrap: boolean;
      }>('/api/config/public');
      setConfig(res.config);
      setOperators(res.operators);
      setNeedsAdminBootstrap(res.needsAdminBootstrap);
    } catch {
      // fallback to defaults
    }
  };

  const loadWalletAndSocial = async () => {
    try {
      const [hist, sum, fr, meRes] = await Promise.all([
        apiRequest<{
          deposits: DepositRecord[];
          withdrawals: WithdrawalRecord[];
          games: GameSessionRecord[];
          tickets: SportsTicket[];
          ledger: LedgerEntry[];
        }>('/api/wallet/history'),
        apiRequest<WalletSummary>('/api/wallet/summary'),
        apiRequest<{ friends: FriendRelation[] }>('/api/friends'),
        apiRequest<{ user: UserAccount }>('/api/me'),
      ]);
      setDeposits(hist.deposits);
      setWithdrawals(hist.withdrawals);
      setGamesHistory(hist.games);
      setTicketsHistory(hist.tickets);
      setLedger(hist.ledger);
      setWalletSummary(sum);
      setFriends(fr.friends);
      setUser(meRes.user);
    } catch {
      // ignore transient error
    }
  };

  useEffect(() => {
    void loadPublicConfig();
  }, []);

  useEffect(() => {
    if (theme.isDark) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [theme.isDark]);

  // WebSocket temps réel authentifié dès que l'utilisateur est connecté
  useEffect(() => {
    if (!user) return;
    const token = getAuthToken();
    if (!token) return;

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;
    const ws = new WebSocket(wsUrl);

    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(String(evt.data)) as {
          event: string;
          payload: Record<string, unknown>;
        };
        if (
          msg.event.startsWith('duel:') ||
          msg.event.startsWith('friend:') ||
          msg.event.startsWith('assist:')
        ) {
          setDuelRefreshSignal((n) => n + 1);
          void loadWalletAndSocial();
        }
        if (msg.event === 'assist:hint' && msg.payload.hint) {
          setIncomingAssistHint(
            `${String(msg.payload.from)} : « ${String(msg.payload.hint)} »`
          );
        }
        if (
          msg.event === 'wallet:updated' ||
          msg.event === 'withdrawal:updated'
        ) {
          void loadWalletAndSocial();
        }
      } catch {
        // ignore malformed frame
      }
    };

    return () => {
      ws.close();
    };
  }, [user?.id]);

  const handleThemeChange = (nextTheme: ThemeId) => {
    setThemeId(nextTheme);
    if (user) {
      void apiRequest<{ user: UserAccount }>('/api/me/profile', {
        method: 'PATCH',
        body: { preferredTheme: nextTheme },
      }).then((res) => setUser(res.user));
    }
  };

  const handleToggleMute = () => {
    const next = !soundMuted;
    setSoundMuted(next);
    soundEngine.setMuted(next);
  };

  const handleAuthenticated = (loggedUser: UserAccount) => {
    setUser(loggedUser);
    const preferred = loggedUser.preferredTheme as ThemeId;
    setThemeId(THEMES[preferred] ? preferred : 'sombre');
    setScreen('HOME');
    void loadWalletAndSocial();
  };

  const handleLogout = async () => {
    await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setAuthToken(null);
    setUser(null);
    setScreen('HOME');
    setRoundRiddles([]);
    setActiveSessionId(null);
    setSlip([]);
  };

  const toggleSlipSelection = (sel: FootballOddsSelection) => {
    setSlip((prev) => {
      const exists = prev.some(
        (s) =>
          s.matchId === sel.matchId &&
          s.marketName === sel.marketName &&
          s.selectionLabel === sel.selectionLabel
      );
      if (exists) {
        return prev.filter(
          (s) =>
            !(
              s.matchId === sel.matchId &&
              s.marketName === sel.marketName &&
              s.selectionLabel === sel.selectionLabel
            )
        );
      }
      // 1 sélection max par match
      return [...prev.filter((s) => s.matchId !== sel.matchId), sel];
    });
  };

  const removeSlipSelection = (sel: FootballOddsSelection) => {
    setSlip((prev) =>
      prev.filter(
        (s) =>
          !(
            s.matchId === sel.matchId &&
            s.marketName === sel.marketName &&
            s.selectionLabel === sel.selectionLabel
          )
      )
    );
  };

  const updateSlipSelection = (updated: FootballOddsSelection) => {
    setSlip((prev) =>
      prev.map((s) =>
        s.matchId === updated.matchId &&
        s.marketName === updated.marketName &&
        s.selectionLabel === updated.selectionLabel
          ? updated
          : s
      )
    );
  };

  const startSoloRound = async () => {
    setGlobalError(null);
    generationSeedRef.current += 1;
    try {
      const res = await apiRequest<{
        session: {
          id: string;
          potentialWinFcfa: number;
        };
        riddles: Riddle[];
        user: UserAccount;
      }>('/api/games/solo/start', {
        method: 'POST',
        body: {
          category: selectedCategory,
          difficulty: selectedDifficulty,
          stage: selectedStage,
          stakeFcfa,
          seenIds: Array.from(seenIdsRef.current),
          seed: generationSeedRef.current,
          idempotencyKey: crypto.randomUUID(),
        },
      });

      res.riddles.forEach((r) => seenIdsRef.current.add(r.id));
      if (seenIdsRef.current.size > 90) {
        seenIdsRef.current.clear();
      }

      setUser(res.user);
      setActiveSessionId(res.session.id);
      setActivePotentialWin(res.session.potentialWinFcfa);
      setRoundRiddles(res.riddles);
      setCurrentIndex(0);
      setSubmittedAnswers([]);
      setHintPenaltyPoints(0);
      setIncomingAssistHint(null);
      setSummaryData(null);
      setScreen('PLAYING');
      void loadWalletAndSocial();
    } catch (err) {
      setGlobalError(
        err instanceof Error ? err.message : 'Impossible de lancer la partie.'
      );
    }
  };

  const handleCancelSoloRound = async () => {
    if (!activeSessionId) return;
    try {
      const res = await apiRequest<{ user: UserAccount }>(
        `/api/games/solo/${activeSessionId}/cancel`,
        { method: 'POST' }
      );
      setUser(res.user);
      setActiveSessionId(null);
      setScreen('LOBBY');
      void loadWalletAndSocial();
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Erreur annulation.');
    }
  };

  const handleRecordAnswer = (record: RoundAnswerRecord) => {
    if (record.isCorrect) {
      setConfettiKey((k) => k + 1);
    }
    setSubmittedAnswers((prev) => [
      ...prev,
      {
        userAnswer: record.userAnswer,
        userLanguage: record.userLanguage,
        hintsUsed: record.hintsUsed,
      },
    ]);
  };

  const handleNextQuestion = async () => {
    if (currentIndex + 1 < roundRiddles.length) {
      setCurrentIndex((prev) => prev + 1);
      return;
    }

    if (!activeSessionId) return;
    try {
      const res = await apiRequest<{
        won: boolean;
        minCorrectToWin: number;
        records: RoundAnswerRecord[];
        gradeOutOf20: number;
        rank: RankTitle;
        freePointsEarned: number;
        payoutFcfa: number;
        netProfitFcfa: number;
        user: UserAccount;
      }>(`/api/games/solo/${activeSessionId}/finish`, {
        method: 'POST',
        body: {
          answers: submittedAnswers,
          hintPenaltyPoints,
        },
      });

      if (res.won) {
        soundEngine.playVictory();
        setConfettiKey((k) => k + 1);
      }

      setUser(res.user);
      setSummaryData({
        won: res.won,
        minCorrectToWin: res.minCorrectToWin,
        records: res.records,
        gradeOutOf20: res.gradeOutOf20,
        rank: res.rank,
        freePointsEarned: res.freePointsEarned,
        payoutFcfa: res.payoutFcfa,
        netProfitFcfa: res.netProfitFcfa,
      });
      setActiveSessionId(null);
      setScreen('SUMMARY');
      void loadWalletAndSocial();
    } catch (err) {
      setGlobalError(
        err instanceof Error ? err.message : 'Erreur clôture de partie.'
      );
    }
  };

  const handleNavigate = (target: GameScreen) => {
    setGlobalError(null);
    if (target === 'LOBBY' && activeSessionId) {
      setScreen('PLAYING');
    } else {
      setScreen(target);
    }
    if (
      target === 'HISTORY' ||
      target === 'WALLET' ||
      target === 'WITHDRAW' ||
      target === 'PROFILE' ||
      target === 'COUPON'
    ) {
      void loadWalletAndSocial();
    }
  };

  if (!user) {
    return (
      <div
        className={`min-h-screen relative transition-colors duration-200 ${theme.pageBgClass}`}
      >
        <ThemeBackground theme={theme} />
        <OfflineIndicator />
        <AuthScreen
          themeId={themeId}
          config={config}
          onChangeTheme={handleThemeChange}
          onAuthenticated={handleAuthenticated}
        />
      </div>
    );
  }

  return (
    <div
      className={`min-h-screen flex flex-col relative transition-colors duration-200 ${theme.pageBgClass}`}
    >
      <ThemeBackground theme={theme} />
      <ConfettiCanvas burstKey={confettiKey} />
      <OfflineIndicator />

      <TopBar
        theme={theme}
        activeScreen={screen}
        availableFcfa={user.availableFcfa}
        isAdmin={user.role === 'admin'}
        casinoAuthorized={Boolean(config.casinoAuthorized)}
        searchQuery={searchQuery}
        slipCount={slip.length}
        onSearchChange={(q) => {
          setSearchQuery(q);
          if (
            q.trim() &&
            screen !== 'HOME' &&
            screen !== 'SPORTS' &&
            screen !== 'FIFA' &&
            screen !== 'ESPORTS'
          ) {
            setScreen('SPORTS');
          }
        }}
        onToggleDarkLight={handleThemeChange}
        onNavigate={handleNavigate}
        onOpenRecharge={() => setRechargeOpen(true)}
      />

      <main className="flex-1 px-4 sm:px-6 py-5 sm:py-7 pb-24 lg:pb-8">
        {globalError && (
          <div
            role="alert"
            className="max-w-7xl mx-auto mb-5 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm font-medium text-red-600 dark:text-red-400"
          >
            {globalError}
          </div>
        )}

        {(screen === 'HOME' ||
          screen === 'SPORTS' ||
          screen === 'FIFA' ||
          screen === 'ESPORTS') && (
          <SportsbookPlatform
            theme={theme}
            user={user}
            config={config}
            mode={screen}
            searchQuery={searchQuery}
            slip={slip}
            onToggleSelection={toggleSlipSelection}
            onRemoveSelection={removeSlipSelection}
            onUpdateSelection={updateSlipSelection}
            onClearSlip={() => setSlip([])}
            onTicketPlaced={(updatedUser, newTicket) => {
              setUser(updatedUser);
              setTicketsHistory((prev) => [newTicket, ...prev]);
              void loadWalletAndSocial();
            }}
            onNavigate={handleNavigate}
            onOpenRecharge={() => setRechargeOpen(true)}
          />
        )}

        {screen === 'COUPON' && (
          <CouponPanel
            theme={theme}
            user={user}
            config={config}
            slip={slip}
            tickets={ticketsHistory}
            onRemoveSelection={removeSlipSelection}
            onUpdateSelection={updateSlipSelection}
            onClearSlip={() => setSlip([])}
            onTicketPlaced={(updatedUser, newTicket) => {
              setUser(updatedUser);
              setTicketsHistory((prev) => [newTicket, ...prev]);
              void loadWalletAndSocial();
            }}
            onOpenRecharge={() => setRechargeOpen(true)}
            fullPage
          />
        )}

        {(screen === 'LOBBY' || screen === 'PLAYING') && (
          <GameArena
            theme={theme}
            user={user}
            config={config}
            mode={screen}
            selectedCategory={selectedCategory}
            selectedDifficulty={selectedDifficulty}
            selectedStage={selectedStage}
            stakeFcfa={stakeFcfa}
            activeSessionId={activeSessionId}
            activePotentialWin={activePotentialWin}
            riddles={roundRiddles}
            currentIndex={currentIndex}
            soundMuted={soundMuted}
            friends={friends}
            incomingAssistHint={incomingAssistHint}
            onToggleMute={handleToggleMute}
            onChangeTheme={handleThemeChange}
            onSelectCategory={setSelectedCategory}
            onSelectDifficulty={(d) => {
              setSelectedDifficulty(d);
              setSelectedStage(1);
            }}
            onSelectStage={setSelectedStage}
            onChangeStake={setStakeFcfa}
            onStartOrRegenerate={() => void startSoloRound()}
            onCancelSession={() => void handleCancelSoloRound()}
            onUseHintCost={(cost) =>
              setHintPenaltyPoints((prev) => prev + cost)
            }
            onRecordAnswer={handleRecordAnswer}
            onNextQuestion={() => void handleNextQuestion()}
            onOpenRecharge={() => setRechargeOpen(true)}
            onOpenWithdraw={() => setScreen('WITHDRAW')}
            onOpenDuel={() => setScreen('DUEL')}
            onUserUpdated={setUser}
          />
        )}

        {screen === 'SUMMARY' && summaryData && (
          <RoundSummary
            theme={theme}
            difficulty={selectedDifficulty}
            stage={selectedStage}
            stakeFcfa={stakeFcfa}
            won={summaryData.won}
            minCorrectToWin={summaryData.minCorrectToWin}
            records={summaryData.records}
            gradeOutOf20={summaryData.gradeOutOf20}
            rank={summaryData.rank}
            freePointsEarned={summaryData.freePointsEarned}
            payoutFcfa={summaryData.payoutFcfa}
            netProfitFcfa={summaryData.netProfitFcfa}
            availableFcfa={user.availableFcfa}
            onGenerateNewRound={() => void startSoloRound()}
            onOpenWithdraw={() => setScreen('WITHDRAW')}
            onBackToLobby={() => setScreen('LOBBY')}
          />
        )}

        {screen === 'DUEL' && (
          <DuelArena
            theme={theme}
            user={user}
            config={config}
            friends={friends}
            duelRefreshSignal={duelRefreshSignal}
            onRefreshFriends={() => void loadWalletAndSocial()}
            onUserUpdated={setUser}
          />
        )}

        {screen === 'WALLET' && (
          <WalletView
            theme={theme}
            user={user}
            config={config}
            summary={walletSummary}
            ledger={ledger}
            deposits={deposits}
            withdrawals={withdrawals}
            onOpenRecharge={() => setRechargeOpen(true)}
            onOpenWithdraw={() => setScreen('WITHDRAW')}
            onNavigate={handleNavigate}
            onRefresh={() => void loadWalletAndSocial()}
          />
        )}

        {screen === 'WITHDRAW' && (
          <WithdrawPage
            theme={theme}
            user={user}
            config={config}
            operators={operators}
            withdrawals={withdrawals}
            onBack={() => setScreen('WALLET')}
            onWithdrawalCreated={(updatedUser, wdr) => {
              setUser(updatedUser);
              setWithdrawals((prev) => [wdr, ...prev]);
              void loadWalletAndSocial();
            }}
            onGoToProfile={() => setScreen('PROFILE')}
          />
        )}

        {screen === 'HISTORY' && (
          <HistoryView
            theme={theme}
            games={gamesHistory}
            deposits={deposits}
            withdrawals={withdrawals}
            tickets={ticketsHistory}
            ledger={ledger}
            onRefresh={() => void loadWalletAndSocial()}
          />
        )}

        {screen === 'PROFILE' && (
          <ProfileView
            theme={theme}
            user={user}
            onChangeTheme={handleThemeChange}
            onUserUpdated={setUser}
            onOpenWithdraw={() => setScreen('WITHDRAW')}
            onLogout={() => void handleLogout()}
          />
        )}

        {screen === 'ADMIN' && (
          <AdminDashboard
            theme={theme}
            user={user}
            needsAdminBootstrap={needsAdminBootstrap}
            onUserUpdated={(u) => {
              setUser(u);
              setNeedsAdminBootstrap(false);
            }}
            onConfigUpdated={(cfg) => {
              setConfig(cfg);
              void loadPublicConfig();
            }}
          />
        )}
      </main>

      <footer
        className={`border-t px-4 sm:px-6 py-4 pb-20 lg:pb-4 text-xs ${theme.borderClass} ${theme.textSecondaryClass}`}
      >
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <span>
            {config.regulatoryEntity}
            {config.regulatoryLicense
              ? ` · Agrément ${config.regulatoryLicense}`
              : ''}{' '}
            · {config.regulatoryAuthority}
          </span>
          <span>Jeu responsable {config.minAge}+ · Côte d’Ivoire · INDUFUKU</span>
        </div>
      </footer>

      <MobileBottomNav
        theme={theme}
        activeScreen={screen}
        slipCount={slip.length}
        onNavigate={handleNavigate}
      />

      {rechargeOpen && (
        <WalletDepositModal
          theme={theme}
          config={config}
          operators={operators}
          onClose={() => setRechargeOpen(false)}
          onDepositCreated={(dep) => {
            setDeposits((prev) => [dep, ...prev]);
            void loadWalletAndSocial();
          }}
          onDepositUpdated={(updated) => {
            setDeposits((prev) =>
              prev.map((d) => (d.id === updated.id ? updated : d))
            );
            void loadWalletAndSocial();
          }}
        />
      )}
    </div>
  );
}
