export type Language = 'Français' | 'Anglais' | 'Camfranglais' | 'Nouchi';

export type RiddleCategory = 'Toutes' | Language;

export type Difficulty = 'Facile' | 'Moyen' | 'Difficile' | 'Expert';

export type ThemeId =
  | 'classique'
  | 'savane'
  | 'tropical'
  | 'neon'
  | 'sombre';

export type GameScreen =
  | 'HOME'
  | 'SPORTS'
  | 'ESPORTS'
  | 'FIFA'
  | 'COUPON'
  | 'LOBBY'
  | 'PLAYING'
  | 'SUMMARY'
  | 'DUEL'
  | 'WALLET'
  | 'WITHDRAW'
  | 'HISTORY'
  | 'PROFILE'
  | 'ADMIN';

export type RankTitle = 'Débutant' | 'Déchiffreur' | 'Génie des sons';

export type MobileMoneyProvider =
  | 'Wave'
  | 'Orange Money'
  | 'MTN Mobile Money'
  | 'Moov Money';

export type KycStatus = 'NON_VERIFIE' | 'EN_ATTENTE' | 'VERIFIE' | 'REJETE';

export type DepositStatus =
  | 'EN_ATTENTE'
  | 'EN_ATTENTE_VALIDATION'
  | 'CONFIRME'
  | 'ECHOUE';

export type WithdrawalStatus =
  | 'EN_ATTENTE'
  | 'EN_COURS_VERIFICATION'
  | 'RETRAIT_EFFECTUE'
  | 'REFUSE'
  | 'VALIDE'
  | 'REJETE';

export type SportsTicketStatus =
  | 'EN_ATTENTE'
  | 'VALIDE'
  | 'GAGNANT'
  | 'PERDANT'
  | 'ANNULE'
  | 'REMBOURSE';

export interface Riddle {
  id: string;
  phonetic: string;
  answer: string;
  acceptedAnswers?: string[];
  language: Language;
  difficulty: Difficulty;
  meaning: string;
  isProcedural?: boolean;
}

export interface RoundAnswerRecord {
  riddle: Riddle;
  userAnswer: string;
  userLanguage: Language | '';
  isCorrect: boolean;
  wordMatched: boolean;
  languageMatched: boolean;
  pointsEarned: number;
  fcfaEarned: number;
  hintsUsed: number;
}

export interface FinancialConfig {
  minBetFcfa: number;
  minDepositFcfa: number;
  minWithdrawalFcfa: number;
  maxWithdrawalFcfa: number;
  dailyWinCapFcfa: number;
  assistanceFeeFcfa: number;
  minAge: number;
  regulatoryEntity: string;
  regulatoryLicense: string;
  regulatoryAuthority: string;
  apkDownloadUrl: string;
  casinoAuthorized?: boolean;
}

export interface OperatorConfig {
  id: string;
  name: MobileMoneyProvider;
  enabled: boolean;
  ussdCode: string;
  depositInstructions: string;
  paymentLink?: string;
  merchantPhone?: string;
  apiConfigured: boolean;
}

export interface DepositRecord {
  id: string;
  userId: string;
  operator: MobileMoneyProvider;
  amountFcfa: number;
  phoneNumber: string;
  reference: string;
  providerTxId: string | null;
  userTxRef: string | null;
  proofNote: string | null;
  proofImageData: string | null;
  status: DepositStatus;
  instructions: string;
  checkoutUrl: string | null;
  adminNote: string | null;
  createdAt: string;
  submittedByUserAt: string | null;
  confirmedAt: string | null;
}

export interface WithdrawalRecord {
  id: string;
  userId: string;
  operator: MobileMoneyProvider;
  firstName: string;
  lastName: string;
  phoneNumber: string;
  email: string;
  amountFcfa: number;
  reference: string;
  providerTxId: string | null;
  status: WithdrawalStatus;
  rejectionReason: string | null;
  createdAt: string;
  validatedAt: string | null;
  completedAt: string | null;
}

export interface LedgerEntry {
  id: string;
  userId: string;
  type: string;
  amountFcfa: number;
  balanceBefore: number;
  balanceAfter: number;
  lockedBefore: number;
  lockedAfter: number;
  reference: string;
  metadataJson: string;
  createdAt: string;
}

export interface WalletSummary {
  availableFcfa: number;
  pendingFcfa: number;
  totalDepositedFcfa: number;
  totalWithdrawnFcfa: number;
  totalWonFcfa: number;
  totalLostFcfa: number;
}

export interface GameSessionRecord {
  id: string;
  mode: 'SOLO' | 'DUEL';
  category: RiddleCategory;
  difficulty: Difficulty | 'Mixte';
  stage: number;
  stakeFcfa: number;
  potentialWinFcfa: number;
  payoutFcfa: number;
  hostUserId: string;
  hostUsername?: string;
  guestUserId: string | null;
  guestUsername?: string | null;
  hostScore: number;
  guestScore: number;
  winnerUserId: string | null;
  status: 'EN_ATTENTE' | 'EN_COURS' | 'TERMINEE' | 'ANNULEE';
  gradeOutOf20: number;
  rank: RankTitle;
  createdAt: string;
  finishedAt: string | null;
}

export interface FriendRelation {
  id: string;
  userId: string;
  friendId: string;
  friendUsername: string;
  friendAvatarUrl: string | null;
  friendRank: RankTitle;
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED';
  direction: 'INCOMING' | 'OUTGOING';
  createdAt: string;
}

export interface AssistanceRequestRecord {
  id: string;
  gameSessionId: string;
  requesterId: string;
  requesterUsername?: string;
  helperId: string;
  helperUsername?: string;
  feeFcfa: number;
  durationSeconds: number;
  status: 'PAID_PENDING' | 'ACTIVE' | 'COMPLETED' | 'REFUNDED' | 'REJECTED';
  startedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export type SportDivision = 'FOOTBALL' | 'ESPORTS' | 'FIFA';

export interface FootballCompetition {
  id: string;
  name: string;
  country: string;
  region: 'Europe' | 'Afrique' | 'International';
  sportType: SportDivision;
  edition: string;
  matchMode: string;
  externalApiId: number;
  footballDataCode: string;
  enabled: boolean;
}

export type MarketCategoryId =
  | 'MATCH_RESULT'
  | 'DOUBLE_CHANCE'
  | 'GOALS'
  | 'BTTS'
  | 'CORNERS'
  | 'CARDS'
  | 'PLAYERS';

export interface FootballOddsSelection {
  matchId: string;
  matchLabel: string;
  competitionName: string;
  kickoffAt: string;
  category: MarketCategoryId;
  marketName: string;
  selectionLabel: string;
  odds: number;
  updatedAt?: string;
}

export interface PlayerProfile {
  name: string;
  club: string;
  position: string;
  photoUrl: string | null;
  statsLabel: string;
}

export interface FootballMatch {
  id: string;
  externalId: string | null;
  competitionId: string;
  competitionName: string;
  sportType: SportDivision;
  edition: string;
  matchMode: string;
  homeTeam: string;
  awayTeam: string;
  homeLogoUrl: string | null;
  awayLogoUrl: string | null;
  kickoffAt: string;
  status:
    | 'SCHEDULED'
    | 'OPEN'
    | 'RUNNING'
    | 'CLOSED'
    | 'LIVE'
    | 'FINISHED'
    | 'SETTLED'
    | 'POSTPONED'
    | 'INTERRUPTED'
    | 'CANCELLED';
  homeScore: number | null;
  awayScore: number | null;
  halfTimeHome: number | null;
  halfTimeAway: number | null;
  totalCorners: number | null;
  homeCorners: number | null;
  awayCorners: number | null;
  firstCornerTeam: 'HOME' | 'AWAY' | 'NONE' | null;
  yellowCards: number | null;
  redCards: number | null;
  scorers: string[];
  players: string[];
  playerProfiles: PlayerProfile[];
  markets: FootballOddsSelection[];
  marketReasons: Partial<Record<MarketCategoryId, string>>;
  oddsUpdatedAt: string | null;
  oddsProvider: string | null;
  settledAt: string | null;
}

export interface SportsTicket {
  id: string;
  userId: string;
  username?: string;
  selections: FootballOddsSelection[];
  totalOdds: number;
  stakeFcfa: number;
  potentialWinFcfa: number;
  payoutFcfa: number;
  status: SportsTicketStatus;
  createdAt: string;
  settledAt: string | null;
}

export interface ClaimRecord {
  id: string;
  userId: string;
  username?: string;
  subject: string;
  reference: string;
  message: string;
  status: 'OUVERTE' | 'EN_COURS' | 'RESOLUE';
  adminResponse: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface AuditLogEntry {
  id: string;
  actorUserId: string;
  actorUsername?: string;
  action: string;
  targetType: string;
  targetId: string;
  detailsJson: string;
  ipAddress: string;
  createdAt: string;
}

export interface LeaderboardEntry {
  id: string;
  username: string;
  avatarUrl: string | null;
  rankTitle: RankTitle;
  wins: number;
  games: number;
  wonFcfa: number;
  freePoints: number;
  avgGrade: number;
}

export interface UserAccount {
  id: string;
  username: string;
  role: 'player' | 'admin';
  suspended?: boolean;
  avatarUrl: string | null;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  birthDate: string;
  kycStatus: KycStatus;
  kycDocumentRef: string;
  selfExcludedUntil: string | null;
  dailyDepositLimit: number;
  dailyBetLimit: number;
  availableFcfa: number;
  lockedFcfa: number;
  freePoints: number;
  totalWins: number;
  totalLosses: number;
  totalGames: number;
  totalWonFcfa: number;
  totalLostFcfa: number;
  totalWithdrawnFcfa: number;
  totalCorrect: number;
  totalAnswered: number;
  bestStreak: number;
  preferredTheme: ThemeId;
  rankTitle: RankTitle;
  flaggedSuspicious: boolean;
  flagReason: string | null;
  createdAt: string;
}
