import crypto from 'node:crypto';
import { db, runAtomic, writeAuditLog } from '../db.ts';
import { pushRealtimeEvent } from '../ws.ts';
import { applyLedgerMovement, computeCappedWin } from './wallet.ts';
import type {
  FootballMatch,
  FootballOddsSelection,
  PlayerProfile,
  MarketCategoryId,
} from '../../src/types/game.ts';

const VIRTUAL_TEAMS: Array<{ name: string; league: string; crest: string }> = [
  { name: 'Abidjan City Esport', league: 'FIFA Virtual 4v4', crest: '🏛️' },
  { name: 'Yopougon Warriors', league: 'FIFA Virtual 4v4', crest: '⚔️' },
  { name: 'Cocody Strikers', league: 'FIFA Virtual 4v4', crest: '⚡' },
  { name: 'Plateau Titans', league: 'FIFA Virtual 4v4', crest: '🦁' },
  { name: 'Paris SG eSports', league: 'eChampions League', crest: '🗼' },
  { name: 'Real Madrid CF eSports', league: 'eChampions League', crest: '👑' },
  { name: 'Manchester City FC Pro', league: 'EA SPORTS FC 24 — FC Pro', crest: '🏙️' },
  { name: 'FC Bayern Munich eSports', league: 'EA SPORTS FC 24 — FC Pro', crest: '🛡️' },
  { name: 'AC Milan Virtual', league: 'eChampions League', crest: '🔴' },
  { name: 'FC Barcelona Pro', league: 'EA SPORTS FC 24 — FC Pro', crest: '🔵' },
  { name: 'Dakar Lions FC', league: 'CAN Virtual Pro', crest: '🦁' },
  { name: 'Accra Black Stars', league: 'CAN Virtual Pro', crest: '⭐' },
  { name: 'Kinshasa Leopards', league: 'CAN Virtual Pro', crest: '🐆' },
  { name: 'Cairo Pharaohs', league: 'CAN Virtual Pro', crest: '🏺' },
];

const VIRTUAL_PLAYERS = [
  'Kouassi Junior',
  'Ibrahim Diallo',
  'Marc N’Guessan',
  'Kevin De Bruyne Jr',
  'Kylian Mbappé Pro',
  'Erling Haaland V',
  'Sadio Mané Elite',
  'Mohamed Salah V',
  'Vinicius Jr Pro',
  'Bellingham V',
];

function generateCsprngMatchMarkets(params: {
  matchId: string;
  homeTeam: string;
  awayTeam: string;
  competitionName: string;
  kickoffAt: string;
  players: string[];
  rngSeed: Buffer;
}): { markets: FootballOddsSelection[]; marketReasons: Partial<Record<MarketCategoryId, string>> } {
  const updatedAt = new Date().toISOString();
  const label = `${params.homeTeam} vs ${params.awayTeam}`;
  const base = {
    matchId: params.matchId,
    matchLabel: label,
    competitionName: params.competitionName,
    kickoffAt: params.kickoffAt,
    updatedAt,
  };

  // Derive pseudo-odds from rngSeed bytes to ensure consistent reproducible cotes
  const b1 = params.rngSeed[0] % 30 + 120; // 1.20 to 1.50
  const b2 = params.rngSeed[1] % 40 + 250; // 2.50 to 2.90
  const b3 = params.rngSeed[2] % 35 + 180; // 1.80 to 2.15

  const homeOdd = b1 / 100;
  const drawOdd = b2 / 100;
  const awayOdd = b3 / 100;

  const markets: FootballOddsSelection[] = [
    { ...base, category: 'MATCH_RESULT', marketName: 'Résultat final (1N2)', selectionLabel: `Victoire ${params.homeTeam} (1)`, odds: homeOdd },
    { ...base, category: 'MATCH_RESULT', marketName: 'Résultat final (1N2)', selectionLabel: 'Match nul (N)', odds: drawOdd },
    { ...base, category: 'MATCH_RESULT', marketName: 'Résultat final (1N2)', selectionLabel: `Victoire ${params.awayTeam} (2)`, odds: awayOdd },
    { ...base, category: 'DOUBLE_CHANCE', marketName: 'Double chance', selectionLabel: `1X (${params.homeTeam} ou Nul)`, odds: 1.25 },
    { ...base, category: 'DOUBLE_CHANCE', marketName: 'Double chance', selectionLabel: '12 (Domicile ou Extérieur)', odds: 1.32 },
    { ...base, category: 'DOUBLE_CHANCE', marketName: 'Double chance', selectionLabel: `X2 (Nul ou ${params.awayTeam})`, odds: 1.45 },
    { ...base, category: 'GOALS', marketName: 'Total buts (2,5)', selectionLabel: 'Plus de 2,5 buts', odds: 1.85 },
    { ...base, category: 'GOALS', marketName: 'Total buts (2,5)', selectionLabel: 'Moins de 2,5 buts', odds: 1.92 },
    { ...base, category: 'BTTS', marketName: 'Les deux équipes marquent', selectionLabel: 'Oui (BTTS)', odds: 1.72 },
    { ...base, category: 'BTTS', marketName: 'Les deux équipes marquent', selectionLabel: 'Non', odds: 2.05 },
    { ...base, category: 'CORNERS', marketName: 'Total des corners (8,5)', selectionLabel: 'Plus de 8,5 corners', odds: 1.80 },
    { ...base, category: 'CARDS', marketName: 'Total cartons jaunes (3,5)', selectionLabel: 'Plus de 3,5 cartons jaunes', odds: 1.90 },
  ];

  if (params.players.length > 0) {
    const p = params.players[0];
    markets.push({
      ...base,
      category: 'PLAYERS',
      marketName: 'Buteur dans le match',
      selectionLabel: `${p} marque`,
      odds: 2.45,
    });
  }

  return {
    markets,
    marketReasons: {},
  };
}

/**
 * Génère automatiquement de nouvelles rencontres virtuelles si le stock est bas.
 */
export function ensureAutonomousVirtualMatches(): void {
  const competitions = db
    .prepare("SELECT * FROM football_competitions WHERE sport_type IN ('FIFA', 'ESPORTS') AND enabled = 1")
    .all() as Array<{ id: string; name: string; edition: string; match_mode: string; sport_type: string }>;

  if (competitions.length === 0) return;

  const upcomingCount = db
    .prepare("SELECT COUNT(*) AS cnt FROM football_matches WHERE sport_type IN ('FIFA', 'ESPORTS') AND status IN ('SCHEDULED', 'OPEN', 'RUNNING')")
    .get() as { cnt: number };

  if (upcomingCount.cnt >= 8) return; // Sufficient active virtual matches

  const now = Date.now();
  const createdNowIso = new Date(now).toISOString();

  // Create 4 new virtual matches staggered by 3 minutes
  for (let i = 0; i < 4; i++) {
    const comp = competitions[Math.floor(Math.random() * competitions.length)];
    const shuffledTeams = [...VIRTUAL_TEAMS].sort(() => Math.random() - 0.5);
    const home = shuffledTeams[0];
    const away = shuffledTeams[1];

    const matchId = `VIR-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const kickoffTime = new Date(now + (i + 1) * 180 * 1000); // 3 minutes apart
    const betCloseTime = new Date(kickoffTime.getTime() - 10000); // 10s before kickoff

    const seed = crypto.randomBytes(32);
    const seedCommitHash = crypto.createHash('sha256').update(seed).digest('hex');

    const players = VIRTUAL_PLAYERS.slice(0, 4);
    const profiles: PlayerProfile[] = players.map((name) => ({
      name,
      club: home.name,
      position: 'Attaquant Pro',
      photoUrl: null,
      statsLabel: 'Virtuel CSPRNG',
    }));

    const { markets, marketReasons } = generateCsprngMatchMarkets({
      matchId,
      homeTeam: home.name,
      awayTeam: away.name,
      competitionName: comp.name,
      kickoffAt: kickoffTime.toISOString(),
      players,
      rngSeed: seed,
    });

    db.prepare(
      `INSERT INTO football_matches (
        id, competition_id, competition_name, sport_type, edition, match_mode,
        home_team, away_team, home_logo_url, away_logo_url,
        kickoff_at, status, players_json, player_profiles_json,
        markets_json, market_reasons_json, odds_updated_at, odds_provider
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SCHEDULED', ?, ?, ?, ?, ?, 'Moteur Autonome CSPRNG')`
    ).run(
      matchId,
      comp.id,
      comp.name,
      comp.sport_type,
      comp.edition,
      comp.match_mode,
      home.name,
      away.name,
      home.crest,
      away.crest,
      kickoffTime.toISOString(),
      JSON.stringify(players),
      JSON.stringify(profiles),
      JSON.stringify(markets),
      JSON.stringify(marketReasons),
      createdNowIso
    );
  }
}

/**
 * Exécute un cycle complet d'évaluation temporelle et de simulation cryptographique des matchs virtuels.
 */
export async function tickAutonomousVirtualEngine(): Promise<{ settledMatches: number }> {
  ensureAutonomousVirtualMatches();

  const now = Date.now();
  const nowIso = new Date(now).toISOString();

  // 1. Transition SCHEDULED -> OPEN (when kickoff - 10 mins <= now)
  db.prepare(
    `UPDATE football_matches SET status = 'OPEN'
     WHERE sport_type IN ('FIFA', 'ESPORTS')
       AND status = 'SCHEDULED'
       AND datetime(kickoff_at) <= datetime('now', '+10 minutes')`
  ).run();

  // 2. Transition OPEN -> CLOSED (when kickoff <= now)
  db.prepare(
    `UPDATE football_matches SET status = 'CLOSED'
     WHERE sport_type IN ('FIFA', 'ESPORTS')
       AND status = 'OPEN'
       AND datetime(kickoff_at) <= datetime('now')`
  ).run();

  // 3. Transition CLOSED -> RUNNING (brief live state)
  db.prepare(
    `UPDATE football_matches SET status = 'RUNNING'
     WHERE sport_type IN ('FIFA', 'ESPORTS')
       AND status = 'CLOSED'
       AND datetime(kickoff_at) <= datetime('now')`
  ).run();

  // 4. Find matches that are RUNNING or past kickoff + 90 seconds and need FINISHED & SETTLED simulation
  const matchesToSettle = db
    .prepare(
      `SELECT * FROM football_matches
       WHERE sport_type IN ('FIFA', 'ESPORTS')
         AND status IN ('CLOSED', 'RUNNING')
         AND datetime(kickoff_at) <= datetime('now', '-90 seconds')
         AND settled_at IS NULL`
    )
    .all() as Record<string, unknown>[];

  let settledCount = 0;

  for (const m of matchesToSettle) {
    const matchId = String(m.id);
    const homeTeam = String(m.home_team);
    const awayTeam = String(m.away_team);
    const players = JSON.parse(String(m.players_json || '[]')) as string[];

    // Cryptographic CSPRNG outcome determination
    const roundSeed = crypto.randomBytes(32);
    const homeScore = roundSeed[0] % 4; // 0 to 3 goals
    const awayScore = roundSeed[1] % 4; // 0 to 3 goals
    const htHome = Math.floor(homeScore / 2);
    const htAway = Math.floor(awayScore / 2);
    const corners = (roundSeed[2] % 7) + 6; // 6 to 12
    const yellow = roundSeed[3] % 6; // 0 to 5
    const red = roundSeed[4] > 240 ? 1 : 0;

    const scorers: string[] = [];
    if (homeScore > 0 && players.length > 0) {
      scorers.push(players[0]);
    }
    if (awayScore > 0 && players.length > 1) {
      scorers.push(players[1]);
    }

    const proof = crypto.createHash('sha256').update(roundSeed).digest('hex');

    runAtomic(() => {
      // Update match result
      db.prepare(
        `UPDATE football_matches SET
          status = 'FINISHED',
          home_score = ?,
          away_score = ?,
          half_time_home = ?,
          half_time_away = ?,
          total_corners = ?,
          yellow_cards = ?,
          red_cards = ?,
          scorers_json = ?,
          settled_at = ?
         WHERE id = ? AND settled_at IS NULL`
      ).run(
        homeScore,
        awayScore,
        htHome,
        htAway,
        corners,
        yellow,
        red,
        JSON.stringify(scorers),
        nowIso,
        matchId
      );
    });

    // Settle all sports tickets associated with this match
    const pendingTickets = db
      .prepare("SELECT * FROM sports_tickets WHERE status IN ('EN_ATTENTE', 'VALIDE')")
      .all() as Record<string, unknown>[];

    const updatedMatch = db
      .prepare('SELECT * FROM football_matches WHERE id = ?')
      .get(matchId) as Record<string, unknown>;

    const matchObj: FootballMatch = {
      id: matchId,
      externalId: null,
      competitionId: String(m.competition_id),
      competitionName: String(m.competition_name),
      sportType: 'FIFA',
      edition: String(m.edition || ''),
      matchMode: String(m.match_mode || ''),
      homeTeam,
      awayTeam,
      homeLogoUrl: null,
      awayLogoUrl: null,
      kickoffAt: String(m.kickoff_at),
      status: 'FINISHED',
      homeScore,
      awayScore,
      halfTimeHome: htHome,
      halfTimeAway: htAway,
      totalCorners: corners,
      homeCorners: Math.round(corners / 2),
      awayCorners: corners - Math.round(corners / 2),
      firstCornerTeam: 'HOME',
      yellowCards: yellow,
      redCards: red,
      scorers,
      players,
      playerProfiles: [],
      markets: JSON.parse(String(m.markets_json || '[]')),
      marketReasons: {},
      oddsUpdatedAt: null,
      oddsProvider: 'CSPRNG Autonome',
      settledAt: nowIso,
    };

    for (const t of pendingTickets) {
      const ticketId = String(t.id);
      const userId = String(t.user_id);
      const stake = Number(t.stake_fcfa);
      const selections = JSON.parse(String(t.selections_json)) as FootballOddsSelection[];

      const involvesMatch = selections.some((s) => s.matchId === matchId);
      if (!involvesMatch) continue;

      // Evaluate selections
      let allWon = true;
      let anyLost = false;

      for (const sel of selections) {
        if (sel.matchId !== matchId) continue;
        const label = sel.selectionLabel;
        if (sel.marketName.includes('Résultat final')) {
          if (label.includes('(1)') && homeScore <= awayScore) anyLost = true;
          if (label.includes('(N)') && homeScore !== awayScore) anyLost = true;
          if (label.includes('(2)') && awayScore <= homeScore) anyLost = true;
        } else if (sel.category === 'GOALS') {
          const total = homeScore + awayScore;
          if (label.startsWith('Plus de') && total <= 2.5) anyLost = true;
          if (label.startsWith('Moins de') && total > 2.5) anyLost = true;
        } else if (sel.category === 'BTTS') {
          const both = homeScore > 0 && awayScore > 0;
          if (label.startsWith('Oui') && !both) anyLost = true;
          if (label.startsWith('Non') && both) anyLost = true;
        } else if (sel.category === 'PLAYERS') {
          const pName = label.split(' marque')[0].trim();
          if (!scorers.includes(pName)) anyLost = true;
        }
      }

      runAtomic(() => {
        const freshTkt = db
          .prepare("SELECT status FROM sports_tickets WHERE id = ? AND status IN ('EN_ATTENTE', 'VALIDE')")
          .get(ticketId) as { status: string } | undefined;
        if (!freshTkt) return;

        if (anyLost) {
          db.prepare("UPDATE sports_tickets SET status = 'PERDANT', settled_at = ? WHERE id = ?").run(nowIso, ticketId);
          applyLedgerMovement({
            userId,
            type: 'SPORTS_BET_LOSS',
            ledgerAmountFcfa: stake,
            availableDelta: 0,
            lockedDelta: -stake,
            reference: ticketId,
          });
          db.prepare('UPDATE users SET total_losses = total_losses + 1, total_lost_fcfa = total_lost_fcfa + ? WHERE id = ?').run(stake, userId);
        } else {
          // Calculate effective odds
          const totalOdds = Number(t.total_odds);
          const rawPayout = Math.round(stake * totalOdds);
          const rawProfit = Math.max(0, rawPayout - stake);
          const { cappedProfit } = computeCappedWin(userId, rawProfit);
          const payout = stake + cappedProfit;

          db.prepare("UPDATE sports_tickets SET status = 'GAGNANT', payout_fcfa = ?, settled_at = ? WHERE id = ?").run(payout, nowIso, ticketId);
          applyLedgerMovement({
            userId,
            type: 'SPORTS_BET_WIN',
            ledgerAmountFcfa: cappedProfit,
            availableDelta: payout,
            lockedDelta: -stake,
            reference: ticketId,
            metadata: { proof },
          });
          db.prepare('UPDATE users SET total_wins = total_wins + 1, total_won_fcfa = total_won_fcfa + ? WHERE id = ?').run(cappedProfit, userId);
          pushRealtimeEvent(userId, 'wallet:updated', { type: 'VIRTUAL_WIN', ticketId, payout });
        }
      });
    }

    writeAuditLog({
      actorUserId: 'AUTONOMOUS_ENGINE',
      action: 'VIRTUAL_MATCH_SIMULATED_AND_SETTLED',
      targetType: 'football_match',
      targetId: matchId,
      details: { homeTeam, awayTeam, homeScore, awayScore, proof },
    });

    settledCount += 1;
  }

  if (settledCount > 0) {
    pushRealtimeEvent('ALL', 'virtual:matches-updated', { settledCount });
  }

  return { settledMatches: settledCount };
}

let engineInterval: NodeJS.Timeout | null = null;

export function initAutonomousVirtualEngine(): void {
  // Run immediately on boot
  void tickAutonomousVirtualEngine().catch(() => {});

  if (!engineInterval) {
    engineInterval = setInterval(() => {
      void tickAutonomousVirtualEngine().catch(() => {});
    }, 10000); // every 10 seconds
  }
}
