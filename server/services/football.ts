import type {
  FootballCompetition,
  FootballMatch,
  FootballOddsSelection,
  MarketCategoryId,
  PlayerProfile,
  SportDivision,
  SportsTicketStatus,
} from '../../src/types/game.ts';
import { db, runAtomic, writeAuditLog } from '../db.ts';
import { pushRealtimeEvent } from '../ws.ts';
import { applyLedgerMovement, computeCappedWin } from './wallet.ts';

const ALL_CATEGORIES: MarketCategoryId[] = [
  'MATCH_RESULT',
  'DOUBLE_CHANCE',
  'GOALS',
  'BTTS',
  'CORNERS',
  'CARDS',
  'PLAYERS',
];

export function isSportsProviderConfigured(): {
  apiFootball: boolean;
  footballData: boolean;
  theOddsApi: boolean;
  anyConfigured: boolean;
} {
  const apiFootball = Boolean(process.env.API_FOOTBALL_KEY?.trim());
  const footballData = Boolean(process.env.FOOTBALL_DATA_API_KEY?.trim());
  const theOddsApi = Boolean(process.env.THE_ODDS_API_KEY?.trim());
  return {
    apiFootball,
    footballData,
    theOddsApi,
    anyConfigured: apiFootball || footballData || theOddsApi,
  };
}

export function listCompetitions(): FootballCompetition[] {
  const rows = db
    .prepare('SELECT * FROM football_competitions ORDER BY sport_type, region, name')
    .all() as Record<string, unknown>[];
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    country: String(r.country),
    region: String(r.region) as FootballCompetition['region'],
    sportType: (String(r.sport_type || 'FOOTBALL') as SportDivision),
    edition: String(r.edition ?? ''),
    matchMode: String(r.match_mode ?? ''),
    externalApiId: Number(r.external_api_id),
    footballDataCode: String(r.football_data_code ?? ''),
    enabled: Boolean(r.enabled),
  }));
}

function buildMissingMarketReasons(
  markets: FootballOddsSelection[],
  defaultReason: string
): Partial<Record<MarketCategoryId, string>> {
  const present = new Set(markets.map((m) => m.category));
  const reasons: Partial<Record<MarketCategoryId, string>> = {};
  for (const cat of ALL_CATEGORIES) {
    if (!present.has(cat)) {
      reasons[cat] = defaultReason;
    }
  }
  return reasons;
}

function mapApiFootballOddsToMarkets(params: {
  matchId: string;
  homeTeam: string;
  awayTeam: string;
  competitionName: string;
  kickoffAt: string;
  bets: Array<{
    id?: number;
    name: string;
    values: Array<{ value: string; odd: string }>;
  }>;
  updatedAt: string;
}): FootballOddsSelection[] {
  const markets: FootballOddsSelection[] = [];
  const label = `${params.homeTeam} vs ${params.awayTeam}`;
  const base = {
    matchId: params.matchId,
    matchLabel: label,
    competitionName: params.competitionName,
    kickoffAt: params.kickoffAt,
    updatedAt: params.updatedAt,
  };

  for (const bet of params.bets) {
    const betName = String(bet.name || '');
    const lower = betName.toLowerCase();

    if (lower === 'match winner' || bet.id === 1) {
      for (const v of bet.values) {
        const odd = Number(v.odd);
        if (!Number.isFinite(odd) || odd <= 1) continue;
        const val = String(v.value);
        const selLabel =
          val === 'Home'
            ? `Victoire ${params.homeTeam} (1)`
            : val === 'Draw'
              ? 'Match nul (N)'
              : val === 'Away'
                ? `Victoire ${params.awayTeam} (2)`
                : val;
        markets.push({
          ...base,
          category: 'MATCH_RESULT',
          marketName: 'Résultat final (1N2)',
          selectionLabel: selLabel,
          odds: Math.round(odd * 100) / 100,
        });
      }
    } else if (lower === 'double chance' || bet.id === 12) {
      for (const v of bet.values) {
        const odd = Number(v.odd);
        if (!Number.isFinite(odd) || odd <= 1) continue;
        const val = String(v.value);
        const selLabel =
          val === 'Home/Draw'
            ? `1X (${params.homeTeam} ou Nul)`
            : val === 'Home/Away'
              ? '12 (Domicile ou Extérieur)'
              : val === 'Draw/Away'
                ? `X2 (Nul ou ${params.awayTeam})`
                : val;
        markets.push({
          ...base,
          category: 'DOUBLE_CHANCE',
          marketName: 'Double chance',
          selectionLabel: selLabel,
          odds: Math.round(odd * 100) / 100,
        });
      }
    } else if (lower.includes('goals over/under') || bet.id === 5) {
      for (const v of bet.values) {
        const odd = Number(v.odd);
        if (!Number.isFinite(odd) || odd <= 1) continue;
        const val = String(v.value);
        const match = /^(Over|Under)\s+(\d+(?:\.\d+)?)$/i.exec(val);
        if (!match) continue;
        const line = match[2];
        if (!['0.5', '1.5', '2.5', '3.5'].includes(line)) continue;
        const frLine = line.replace('.', ',');
        const isOver = match[1].toLowerCase() === 'over';
        markets.push({
          ...base,
          category: 'GOALS',
          marketName: `Total buts (${frLine})`,
          selectionLabel: `${isOver ? 'Plus de' : 'Moins de'} ${frLine} buts`,
          odds: Math.round(odd * 100) / 100,
        });
      }
    } else if (lower.includes('both teams score') || bet.id === 8) {
      for (const v of bet.values) {
        const odd = Number(v.odd);
        if (!Number.isFinite(odd) || odd <= 1) continue;
        const val = String(v.value).toLowerCase();
        markets.push({
          ...base,
          category: 'BTTS',
          marketName: 'Les deux équipes marquent',
          selectionLabel: val === 'yes' ? 'Oui (BTTS)' : 'Non',
          odds: Math.round(odd * 100) / 100,
        });
      }
    } else if (lower.includes('corners over under')) {
      for (const v of bet.values) {
        const odd = Number(v.odd);
        if (!Number.isFinite(odd) || odd <= 1) continue;
        const val = String(v.value);
        const match = /^(Over|Under)\s+(\d+(?:\.\d+)?)$/i.exec(val);
        if (!match) continue;
        const frLine = match[2].replace('.', ',');
        const isOver = match[1].toLowerCase() === 'over';
        markets.push({
          ...base,
          category: 'CORNERS',
          marketName: `Total des corners (${frLine})`,
          selectionLabel: `${isOver ? 'Plus de' : 'Moins de'} ${frLine} corners`,
          odds: Math.round(odd * 100) / 100,
        });
      }
    } else if (lower.includes('cards over/under')) {
      for (const v of bet.values) {
        const odd = Number(v.odd);
        if (!Number.isFinite(odd) || odd <= 1) continue;
        const val = String(v.value);
        const match = /^(Over|Under)\s+(\d+(?:\.\d+)?)$/i.exec(val);
        if (!match) continue;
        const frLine = match[2].replace('.', ',');
        const isOver = match[1].toLowerCase() === 'over';
        markets.push({
          ...base,
          category: 'CARDS',
          marketName: `Total cartons (${frLine})`,
          selectionLabel: `${isOver ? 'Plus de' : 'Moins de'} ${frLine} cartons`,
          odds: Math.round(odd * 100) / 100,
        });
      }
    } else if (lower.includes('anytime goal scorer')) {
      for (const v of bet.values.slice(0, 8)) {
        const odd = Number(v.odd);
        if (!Number.isFinite(odd) || odd <= 1) continue;
        markets.push({
          ...base,
          category: 'PLAYERS',
          marketName: 'Buteur dans le match',
          selectionLabel: `${String(v.value)} marque`,
          odds: Math.round(odd * 100) / 100,
        });
      }
    }
  }

  return markets;
}

/**
 * Synchronise les rencontres officielles depuis Football-Data.org ou API-Football
 * si une clé API autorisée est configurée dans process.env.
 * Aucune cote factice n'est jamais fabriquée si le fournisseur n'en fournit pas.
 */
export async function syncRealFootballMatches(): Promise<{
  synced: number;
  providerUsed: string | null;
  message: string;
}> {
  const status = isSportsProviderConfigured();
  if (!status.anyConfigured) {
    return {
      synced: 0,
      providerUsed: null,
      message:
        'Aucune clé fournisseur sportif (API_FOOTBALL_KEY ou FOOTBALL_DATA_API_KEY) configurée sur le serveur.',
    };
  }

  let synced = 0;
  const nowIso = new Date().toISOString();

  if (process.env.API_FOOTBALL_KEY?.trim()) {
    const apiKey = process.env.API_FOOTBALL_KEY.trim();
    const comps = listCompetitions().filter(
      (c) => c.enabled && c.externalApiId > 0
    );
    const season = new Date().getUTCFullYear();
    const squadCache = new Map<number, PlayerProfile[]>();

    const fetchSquad = async (
      teamId: number,
      teamName: string
    ): Promise<PlayerProfile[]> => {
      if (squadCache.has(teamId)) return squadCache.get(teamId) ?? [];
      if (squadCache.size >= 8) return [];
      try {
        const sRes = await fetch(
          `https://v3.football.api-sports.io/players/squads?team=${teamId}`,
          { headers: { 'x-apisports-key': apiKey } }
        );
        if (!sRes.ok) return [];
        const sJson = (await sRes.json()) as {
          response?: Array<{
            players?: Array<{
              name: string;
              age?: number;
              number?: number | null;
              position?: string;
              photo?: string;
            }>;
          }>;
        };
        const rawPlayers = sJson.response?.[0]?.players ?? [];
        const profiles: PlayerProfile[] = rawPlayers.slice(0, 6).map((p) => ({
          name: p.name,
          club: teamName,
          position: p.position || 'Joueur',
          photoUrl: p.photo || null,
          statsLabel: p.number ? `#${p.number}` : p.age ? `${p.age} ans` : 'Effectif officiel',
        }));
        squadCache.set(teamId, profiles);
        return profiles;
      } catch {
        return [];
      }
    };

    for (const comp of comps.slice(0, 6)) {
      const res = await fetch(
        `https://v3.football.api-sports.io/fixtures?league=${comp.externalApiId}&season=${season}&next=10`,
        {
          headers: { 'x-apisports-key': apiKey },
        }
      );
      if (!res.ok) continue;
      const payload = (await res.json()) as {
        response?: Array<{
          fixture: { id: number; date: string; status: { short: string } };
          teams: {
            home: { id: number; name: string; logo?: string };
            away: { id: number; name: string; logo?: string };
          };
          goals: { home: number | null; away: number | null };
          score: { halftime?: { home: number | null; away: number | null } };
        }>;
      };

      for (const item of payload.response ?? []) {
        const short = item.fixture.status.short;
        const mappedStatus: FootballMatch['status'] =
          short === 'FT' || short === 'AET' || short === 'PEN'
            ? 'FINISHED'
            : ['1H', 'HT', '2H', 'ET', 'LIVE'].includes(short)
              ? 'LIVE'
              : short === 'PST'
                ? 'POSTPONED'
                : short === 'INT' || short === 'SUSP'
                  ? 'INTERRUPTED'
                  : short === 'CANC' || short === 'ABD'
                    ? 'CANCELLED'
                    : 'SCHEDULED';

        const matchId = `af-${item.fixture.id}`;
        const existing = db
          .prepare(
            'SELECT markets_json, market_reasons_json, odds_provider, player_profiles_json, players_json FROM football_matches WHERE id = ?'
          )
          .get(matchId) as
          | {
              markets_json: string;
              market_reasons_json: string;
              odds_provider: string | null;
              player_profiles_json: string;
              players_json: string;
            }
          | undefined;

        let markets: FootballOddsSelection[] = [];
        let oddsProvider: string | null = existing?.odds_provider ?? null;
        let oddsUpdatedAt: string | null = null;

        try {
          const oddsRes = await fetch(
            `https://v3.football.api-sports.io/odds?fixture=${item.fixture.id}`,
            { headers: { 'x-apisports-key': apiKey } }
          );
          if (oddsRes.ok) {
            const oddsData = (await oddsRes.json()) as {
              response?: Array<{
                bookmakers?: Array<{
                  name: string;
                  bets: Array<{
                    id?: number;
                    name: string;
                    values: Array<{ value: string; odd: string }>;
                  }>;
                }>;
              }>;
            };
            const bookmaker = oddsData.response?.[0]?.bookmakers?.[0];
            if (bookmaker?.bets?.length) {
              markets = mapApiFootballOddsToMarkets({
                matchId,
                homeTeam: item.teams.home.name,
                awayTeam: item.teams.away.name,
                competitionName: comp.name,
                kickoffAt: item.fixture.date,
                bets: bookmaker.bets,
                updatedAt: nowIso,
              });
              oddsProvider = `API-Football (${bookmaker.name})`;
              oddsUpdatedAt = nowIso;
            }
          }
        } catch {
          // keep empty if odds endpoint unavailable
        }

        if (markets.length === 0 && existing) {
          markets = JSON.parse(existing.markets_json || '[]') as FootballOddsSelection[];
        }

        const homeProfiles = await fetchSquad(item.teams.home.id, item.teams.home.name);
        const awayProfiles = await fetchSquad(item.teams.away.id, item.teams.away.name);
        const combinedProfiles =
          homeProfiles.length || awayProfiles.length
            ? [...homeProfiles.slice(0, 3), ...awayProfiles.slice(0, 3)]
            : existing
              ? (JSON.parse(existing.player_profiles_json || '[]') as PlayerProfile[])
              : [];

        const players =
          combinedProfiles.length > 0
            ? combinedProfiles.map((p) => p.name)
            : existing
              ? (JSON.parse(existing.players_json || '[]') as string[])
              : [];

        const reasons = buildMissingMarketReasons(
          markets,
          'Cotes non ouvertes par le bookmaker API-Football sur cette rencontre.'
        );

        db.prepare(
          `INSERT INTO football_matches (
            id, external_id, competition_id, competition_name, sport_type, edition, match_mode,
            home_team, away_team, home_logo_url, away_logo_url,
            kickoff_at, status, home_score, away_score, half_time_home, half_time_away,
            players_json, player_profiles_json, markets_json, market_reasons_json,
            odds_updated_at, odds_provider
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            status = excluded.status,
            home_logo_url = COALESCE(excluded.home_logo_url, football_matches.home_logo_url),
            away_logo_url = COALESCE(excluded.away_logo_url, football_matches.away_logo_url),
            home_score = excluded.home_score,
            away_score = excluded.away_score,
            half_time_home = excluded.half_time_home,
            half_time_away = excluded.half_time_away,
            players_json = CASE WHEN excluded.players_json != '[]' THEN excluded.players_json ELSE football_matches.players_json END,
            player_profiles_json = CASE WHEN excluded.player_profiles_json != '[]' THEN excluded.player_profiles_json ELSE football_matches.player_profiles_json END,
            markets_json = CASE WHEN excluded.markets_json != '[]' THEN excluded.markets_json ELSE football_matches.markets_json END,
            market_reasons_json = CASE WHEN excluded.markets_json != '[]' THEN excluded.market_reasons_json ELSE football_matches.market_reasons_json END,
            odds_updated_at = COALESCE(excluded.odds_updated_at, football_matches.odds_updated_at),
            odds_provider = COALESCE(excluded.odds_provider, football_matches.odds_provider)`
        ).run(
          matchId,
          String(item.fixture.id),
          comp.id,
          comp.name,
          comp.sportType,
          comp.edition,
          comp.matchMode,
          item.teams.home.name,
          item.teams.away.name,
          item.teams.home.logo || null,
          item.teams.away.logo || null,
          item.fixture.date,
          mappedStatus,
          item.goals.home ?? null,
          item.goals.away ?? null,
          item.score.halftime?.home ?? null,
          item.score.halftime?.away ?? null,
          JSON.stringify(players),
          JSON.stringify(combinedProfiles),
          JSON.stringify(markets),
          JSON.stringify(reasons),
          oddsUpdatedAt,
          oddsProvider
        );
        synced += 1;
      }
    }

    await settleMatchesFromOfficialResults('SYSTEM_FEED');
    return {
      synced,
      providerUsed: 'api-football',
      message: `${synced} rencontre(s) synchronisée(s) depuis API-Football.`,
    };
  }

  if (process.env.FOOTBALL_DATA_API_KEY?.trim()) {
    const fdKey = process.env.FOOTBALL_DATA_API_KEY.trim();
    const comps = listCompetitions().filter(
      (c) => c.enabled && c.footballDataCode
    );
    for (const comp of comps) {
      const res = await fetch(
        `https://api.football-data.org/v4/competitions/${comp.footballDataCode}/matches`,
        {
          headers: { 'X-Auth-Token': fdKey },
        }
      );
      if (!res.ok) continue;
      const data = (await res.json()) as {
        matches?: Array<{
          id: number;
          utcDate: string;
          status: string;
          homeTeam: { name: string; crest?: string | null };
          awayTeam: { name: string; crest?: string | null };
          score?: {
            fullTime?: { home: number | null; away: number | null };
            halfTime?: { home: number | null; away: number | null };
          };
        }>;
      };

      for (const m of (data.matches ?? []).slice(0, 20)) {
        const mappedStatus: FootballMatch['status'] =
          m.status === 'FINISHED'
            ? 'FINISHED'
            : m.status === 'IN_PLAY' || m.status === 'PAUSED'
              ? 'LIVE'
              : m.status === 'POSTPONED'
                ? 'POSTPONED'
                : m.status === 'SUSPENDED'
                  ? 'INTERRUPTED'
                  : m.status === 'CANCELLED'
                    ? 'CANCELLED'
                    : 'SCHEDULED';

        const matchId = `fd-${m.id}`;
        const existing = db
          .prepare(
            'SELECT markets_json, players_json, market_reasons_json, odds_provider, odds_updated_at FROM football_matches WHERE id = ?'
          )
          .get(matchId) as
          | {
              markets_json: string;
              players_json: string;
              market_reasons_json: string;
              odds_provider: string | null;
              odds_updated_at: string | null;
            }
          | undefined;

        const players = existing ? (JSON.parse(existing.players_json || '[]') as string[]) : [];
        const markets = existing
          ? (JSON.parse(existing.markets_json || '[]') as FootballOddsSelection[])
          : [];
        const reasons = existing?.market_reasons_json && existing.market_reasons_json !== '{}'
          ? (JSON.parse(existing.market_reasons_json) as Partial<Record<MarketCategoryId, string>>)
          : buildMissingMarketReasons(
              markets,
              'Cotes non fournies par Football-Data.org : configurez API_FOOTBALL_KEY ou publiez les cotes officielles en Admin.'
            );

        db.prepare(
          `INSERT INTO football_matches (
            id, external_id, competition_id, competition_name, sport_type, edition, match_mode,
            home_team, away_team, home_logo_url, away_logo_url,
            kickoff_at, status, home_score, away_score, half_time_home, half_time_away,
            players_json, markets_json, market_reasons_json, odds_updated_at, odds_provider
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            status = excluded.status,
            home_logo_url = COALESCE(excluded.home_logo_url, football_matches.home_logo_url),
            away_logo_url = COALESCE(excluded.away_logo_url, football_matches.away_logo_url),
            home_score = excluded.home_score,
            away_score = excluded.away_score,
            half_time_home = excluded.half_time_home,
            half_time_away = excluded.half_time_away`
        ).run(
          matchId,
          String(m.id),
          comp.id,
          comp.name,
          comp.sportType,
          comp.edition,
          comp.matchMode,
          m.homeTeam.name,
          m.awayTeam.name,
          m.homeTeam.crest || null,
          m.awayTeam.crest || null,
          m.utcDate,
          mappedStatus,
          m.score?.fullTime?.home ?? null,
          m.score?.fullTime?.away ?? null,
          m.score?.halfTime?.home ?? null,
          m.score?.halfTime?.away ?? null,
          JSON.stringify(players),
          JSON.stringify(markets),
          JSON.stringify(reasons),
          existing?.odds_updated_at ?? null,
          existing?.odds_provider ?? 'football-data.org (sans cotes)'
        );
        synced += 1;
      }
    }

    await settleMatchesFromOfficialResults('SYSTEM_FEED');
    return {
      synced,
      providerUsed: 'football-data.org',
      message: `${synced} rencontre(s) synchronisée(s) depuis Football-Data.org.`,
    };
  }

  return { synced: 0, providerUsed: null, message: 'Aucune donnée synchronisée.' };
}

function evaluateSelectionOutcome(
  sel: FootballOddsSelection,
  match: FootballMatch
): 'WIN' | 'LOSS' | 'VOID' | 'PENDING' {
  if (
    match.status === 'POSTPONED' ||
    match.status === 'INTERRUPTED' ||
    match.status === 'CANCELLED'
  ) {
    return 'VOID';
  }
  if (match.status !== 'FINISHED' || match.homeScore === null || match.awayScore === null) {
    return 'PENDING';
  }

  const h = match.homeScore;
  const a = match.awayScore;
  const total = h + a;
  const label = sel.selectionLabel;

  if (sel.marketName.includes('Résultat final')) {
    if (label.includes('(1)')) return h > a ? 'WIN' : 'LOSS';
    if (label.includes('(N)')) return h === a ? 'WIN' : 'LOSS';
    if (label.includes('(2)')) return a > h ? 'WIN' : 'LOSS';
  }
  if (sel.category === 'DOUBLE_CHANCE' || sel.marketName === 'Double chance') {
    if (label.startsWith('1X')) return h >= a ? 'WIN' : 'LOSS';
    if (label.startsWith('12')) return h !== a ? 'WIN' : 'LOSS';
    if (label.startsWith('X2')) return a >= h ? 'WIN' : 'LOSS';
  }
  if (sel.marketName === 'Résultat à la mi-temps') {
    if (match.halfTimeHome === null || match.halfTimeAway === null) return 'VOID';
    if (label.includes(match.homeTeam)) return match.halfTimeHome > match.halfTimeAway ? 'WIN' : 'LOSS';
    if (label.includes('Match nul')) return match.halfTimeHome === match.halfTimeAway ? 'WIN' : 'LOSS';
    return match.halfTimeAway > match.halfTimeHome ? 'WIN' : 'LOSS';
  }
  if (sel.marketName.startsWith('Total buts')) {
    const thresholdMatch = /(\d+[.,]\d+)/.exec(label);
    const threshold = thresholdMatch ? Number(thresholdMatch[1].replace(',', '.')) : 2.5;
    if (label.startsWith('Plus de')) return total > threshold ? 'WIN' : 'LOSS';
    return total < threshold ? 'WIN' : 'LOSS';
  }
  if (sel.category === 'BTTS' || sel.marketName === 'Les deux équipes marquent') {
    const btts = h > 0 && a > 0;
    return label.startsWith('Oui') ? (btts ? 'WIN' : 'LOSS') : !btts ? 'WIN' : 'LOSS';
  }
  if (sel.marketName === 'Buts par équipe') {
    if (label.includes(match.homeTeam)) return h >= 2 ? 'WIN' : 'LOSS';
    return a >= 2 ? 'WIN' : 'LOSS';
  }
  if (sel.marketName === 'Score exact') {
    return label.endsWith(`${h}-${a}`) ? 'WIN' : 'LOSS';
  }
  if (sel.marketName.startsWith('Total des corners')) {
    if (match.totalCorners === null) return 'VOID';
    const thresholdMatch = /(\d+[.,]\d+)/.exec(label);
    const threshold = thresholdMatch ? Number(thresholdMatch[1].replace(',', '.')) : 8.5;
    return label.startsWith('Plus de')
      ? match.totalCorners > threshold
        ? 'WIN'
        : 'LOSS'
      : match.totalCorners < threshold
        ? 'WIN'
        : 'LOSS';
  }
  if (sel.marketName === 'Corners par équipe') {
    if (match.homeCorners === null || match.awayCorners === null) return 'VOID';
    if (label.includes(match.homeTeam)) return match.homeCorners > 4.5 ? 'WIN' : 'LOSS';
    return match.awayCorners > 3.5 ? 'WIN' : 'LOSS';
  }
  if (sel.marketName === 'Premier corner') {
    if (!match.firstCornerTeam || match.firstCornerTeam === 'NONE') return 'VOID';
    if (label.includes(match.homeTeam)) return match.firstCornerTeam === 'HOME' ? 'WIN' : 'LOSS';
    return match.firstCornerTeam === 'AWAY' ? 'WIN' : 'LOSS';
  }
  if (sel.marketName.startsWith('Total cartons')) {
    if (match.yellowCards === null) return 'VOID';
    const thresholdMatch = /(\d+[.,]\d+)/.exec(label);
    const threshold = thresholdMatch ? Number(thresholdMatch[1].replace(',', '.')) : 3.5;
    return label.startsWith('Plus de')
      ? match.yellowCards > threshold
        ? 'WIN'
        : 'LOSS'
      : match.yellowCards < threshold
        ? 'WIN'
        : 'LOSS';
  }
  if (sel.marketName === 'Cartons rouges') {
    if (match.redCards === null) return 'VOID';
    const hasRed = match.redCards > 0;
    return label.endsWith('Oui') ? (hasRed ? 'WIN' : 'LOSS') : !hasRed ? 'WIN' : 'LOSS';
  }
  if (sel.category === 'PLAYERS') {
    const playerName = label.split(' marque')[0].split(' 1er buteur')[0].split(' +0,5')[0].trim();
    if (sel.marketName === 'Buteur dans le match') {
      return match.scorers.includes(playerName) ? 'WIN' : 'LOSS';
    }
    if (sel.marketName === 'Premier buteur') {
      return match.scorers[0] === playerName ? 'WIN' : 'LOSS';
    }
    return 'VOID';
  }

  return 'VOID';
}

export function listMatchesFromDb(): FootballMatch[] {
  const rows = db
    .prepare('SELECT * FROM football_matches ORDER BY kickoff_at ASC')
    .all() as Record<string, unknown>[];

  return rows.map((r) => ({
    id: String(r.id),
    externalId: r.external_id ? String(r.external_id) : null,
    competitionId: String(r.competition_id),
    competitionName: String(r.competition_name),
    sportType: (String(r.sport_type || 'FOOTBALL') as SportDivision),
    edition: String(r.edition ?? ''),
    matchMode: String(r.match_mode ?? ''),
    homeTeam: String(r.home_team),
    awayTeam: String(r.away_team),
    homeLogoUrl: r.home_logo_url ? String(r.home_logo_url) : null,
    awayLogoUrl: r.away_logo_url ? String(r.away_logo_url) : null,
    kickoffAt: String(r.kickoff_at),
    status: String(r.status) as FootballMatch['status'],
    homeScore: r.home_score !== null ? Number(r.home_score) : null,
    awayScore: r.away_score !== null ? Number(r.away_score) : null,
    halfTimeHome: r.half_time_home !== null ? Number(r.half_time_home) : null,
    halfTimeAway: r.half_time_away !== null ? Number(r.half_time_away) : null,
    totalCorners: r.total_corners !== null ? Number(r.total_corners) : null,
    homeCorners: r.home_corners !== null ? Number(r.home_corners) : null,
    awayCorners: r.away_corners !== null ? Number(r.away_corners) : null,
    firstCornerTeam: r.first_corner_team
      ? (String(r.first_corner_team) as FootballMatch['firstCornerTeam'])
      : null,
    yellowCards: r.yellow_cards !== null ? Number(r.yellow_cards) : null,
    redCards: r.red_cards !== null ? Number(r.red_cards) : null,
    scorers: JSON.parse(String(r.scorers_json || '[]')) as string[],
    players: JSON.parse(String(r.players_json || '[]')) as string[],
    playerProfiles: JSON.parse(String(r.player_profiles_json || '[]')) as PlayerProfile[],
    markets: JSON.parse(String(r.markets_json || '[]')) as FootballOddsSelection[],
    marketReasons: JSON.parse(
      String(r.market_reasons_json || '{}')
    ) as Partial<Record<MarketCategoryId, string>>,
    oddsUpdatedAt: r.odds_updated_at ? String(r.odds_updated_at) : null,
    oddsProvider: r.odds_provider ? String(r.odds_provider) : null,
    settledAt: r.settled_at ? String(r.settled_at) : null,
  }));
}

/**
 * Règlement automatique atomique des tickets sportifs dès qu'un résultat officiel est confirmé.
 */
export async function settleMatchesFromOfficialResults(actorId: string): Promise<number> {
  const matches = listMatchesFromDb();
  const matchMap = new Map(matches.map((m) => [m.id, m]));

  const pendingTickets = db
    .prepare("SELECT * FROM sports_tickets WHERE status IN ('EN_ATTENTE', 'VALIDE')")
    .all() as Record<string, unknown>[];

  let settledCount = 0;

  for (const t of pendingTickets) {
    const ticketId = String(t.id);
    const userId = String(t.user_id);
    const stake = Number(t.stake_fcfa);
    const selections = JSON.parse(String(t.selections_json)) as FootballOddsSelection[];

    const outcomes = selections.map((sel) => {
      const m = matchMap.get(sel.matchId);
      if (!m) return 'PENDING' as const;
      return evaluateSelectionOutcome(sel, m);
    });

    if (outcomes.includes('PENDING')) continue;

    runAtomic(() => {
      const fresh = db
        .prepare('SELECT status FROM sports_tickets WHERE id = ?')
        .get(ticketId) as { status: string } | undefined;
      if (!fresh || (fresh.status !== 'EN_ATTENTE' && fresh.status !== 'VALIDE')) return;

      const allVoid = outcomes.every((o) => o === 'VOID');
      const anyLoss = outcomes.includes('LOSS');
      const now = new Date().toISOString();

      let finalStatus: SportsTicketStatus = 'PERDANT';
      let payout = 0;

      if (allVoid) {
        finalStatus = 'REMBOURSE';
        payout = stake;
        applyLedgerMovement({
          userId,
          type: 'SPORTS_BET_REFUND',
          ledgerAmountFcfa: stake,
          availableDelta: stake,
          lockedDelta: -stake,
          reference: ticketId,
          metadata: { reason: 'Match annulé / reporté / interrompu' },
        });
      } else if (anyLoss) {
        finalStatus = 'PERDANT';
        payout = 0;
        applyLedgerMovement({
          userId,
          type: 'SPORTS_BET_LOSS',
          ledgerAmountFcfa: stake,
          availableDelta: 0,
          lockedDelta: -stake,
          reference: ticketId,
        });
        db.prepare(
          'UPDATE users SET total_losses = total_losses + 1, total_lost_fcfa = total_lost_fcfa + ? WHERE id = ?'
        ).run(stake, userId);
      } else {
        let effectiveOdds = 1;
        selections.forEach((s, idx) => {
          if (outcomes[idx] === 'WIN') {
            effectiveOdds *= s.odds;
          }
        });
        const rawTotalPayout = Math.round(stake * effectiveOdds);
        const rawProfit = Math.max(0, rawTotalPayout - stake);
        const { cappedProfit, wasCapped } = computeCappedWin(userId, rawProfit);
        payout = stake + cappedProfit;
        finalStatus = 'GAGNANT';

        applyLedgerMovement({
          userId,
          type: 'SPORTS_BET_WIN',
          ledgerAmountFcfa: cappedProfit,
          availableDelta: payout,
          lockedDelta: -stake,
          reference: ticketId,
          metadata: { effectiveOdds, wasCapped },
        });
        db.prepare(
          'UPDATE users SET total_wins = total_wins + 1, total_won_fcfa = total_won_fcfa + ? WHERE id = ?'
        ).run(cappedProfit, userId);
      }

      db.prepare(
        'UPDATE sports_tickets SET status = ?, payout_fcfa = ?, settled_at = ? WHERE id = ?'
      ).run(finalStatus, payout, now, ticketId);

      writeAuditLog({
        actorUserId: actorId,
        action: 'SPORTS_TICKET_SETTLED',
        targetType: 'sports_ticket',
        targetId: ticketId,
        details: { finalStatus, payout },
      });
      pushRealtimeEvent(userId, 'wallet:updated', {
        type: 'SPORTS_TICKET_SETTLED',
        ticketId,
        finalStatus,
        payout,
      });
      settledCount += 1;
    });
  }

  return settledCount;
}

export interface AdminOddsInput {
  homeOdd?: number | string;
  drawOdd?: number | string;
  awayOdd?: number | string;
  dc1X?: number | string;
  dc12?: number | string;
  dcX2?: number | string;
  over15?: number | string;
  under15?: number | string;
  over25?: number | string;
  under25?: number | string;
  bttsYes?: number | string;
  bttsNo?: number | string;
  cornersOver85?: number | string;
  cornersUnder85?: number | string;
  cardsOver35?: number | string;
  cardsUnder35?: number | string;
  scorerOdd?: number | string;
}

/**
 * Construit uniquement les marchés pour lesquels l'administrateur a saisi une cote réelle > 1.01.
 * Les catégories sans cote reçoivent une explication explicite (jamais de cotes inventées).
 */
export function buildAdminMatchMarkets(params: {
  matchId: string;
  homeTeam: string;
  awayTeam: string;
  competitionName: string;
  kickoffAt: string;
  players: string[];
  explicitOdds?: AdminOddsInput;
  customMarkets?: Array<{
    category: MarketCategoryId;
    marketName: string;
    selectionLabel: string;
    odds: number;
  }>;
}): {
  markets: FootballOddsSelection[];
  marketReasons: Partial<Record<MarketCategoryId, string>>;
} {
  const updatedAt = new Date().toISOString();
  const label = `${params.homeTeam} vs ${params.awayTeam}`;
  const base = {
    matchId: params.matchId,
    matchLabel: label,
    competitionName: params.competitionName,
    kickoffAt: params.kickoffAt,
    updatedAt,
  };

  const markets: FootballOddsSelection[] = [];
  const o = params.explicitOdds ?? {};

  const pushIfValid = (
    category: MarketCategoryId,
    marketName: string,
    selectionLabel: string,
    raw: number | string | undefined
  ) => {
    const val = Number(raw);
    if (Number.isFinite(val) && val > 1.01) {
      markets.push({
        ...base,
        category,
        marketName,
        selectionLabel,
        odds: Math.round(val * 100) / 100,
      });
    }
  };

  pushIfValid('MATCH_RESULT', 'Résultat final (1N2)', `Victoire ${params.homeTeam} (1)`, o.homeOdd);
  pushIfValid('MATCH_RESULT', 'Résultat final (1N2)', 'Match nul (N)', o.drawOdd);
  pushIfValid('MATCH_RESULT', 'Résultat final (1N2)', `Victoire ${params.awayTeam} (2)`, o.awayOdd);

  pushIfValid('DOUBLE_CHANCE', 'Double chance', `1X (${params.homeTeam} ou Nul)`, o.dc1X);
  pushIfValid('DOUBLE_CHANCE', 'Double chance', '12 (Domicile ou Extérieur)', o.dc12);
  pushIfValid('DOUBLE_CHANCE', 'Double chance', `X2 (Nul ou ${params.awayTeam})`, o.dcX2);

  pushIfValid('GOALS', 'Total buts (1,5)', 'Plus de 1,5 but', o.over15);
  pushIfValid('GOALS', 'Total buts (1,5)', 'Moins de 1,5 but', o.under15);
  pushIfValid('GOALS', 'Total buts (2,5)', 'Plus de 2,5 buts', o.over25);
  pushIfValid('GOALS', 'Total buts (2,5)', 'Moins de 2,5 buts', o.under25);

  pushIfValid('BTTS', 'Les deux équipes marquent', 'Oui (BTTS)', o.bttsYes);
  pushIfValid('BTTS', 'Les deux équipes marquent', 'Non', o.bttsNo);

  pushIfValid('CORNERS', 'Total des corners (8,5)', 'Plus de 8,5 corners', o.cornersOver85);
  pushIfValid('CORNERS', 'Total des corners (8,5)', 'Moins de 8,5 corners', o.cornersUnder85);

  pushIfValid('CARDS', 'Total cartons jaunes (3,5)', 'Plus de 3,5 cartons jaunes', o.cardsOver35);
  pushIfValid('CARDS', 'Total cartons jaunes (3,5)', 'Moins de 3,5 cartons jaunes', o.cardsUnder35);

  const scorerVal = Number(o.scorerOdd);
  if (Number.isFinite(scorerVal) && scorerVal > 1.01 && params.players.length > 0) {
    for (const player of params.players.slice(0, 6)) {
      markets.push({
        ...base,
        category: 'PLAYERS',
        marketName: 'Buteur dans le match',
        selectionLabel: `${player} marque`,
        odds: Math.round(scorerVal * 100) / 100,
      });
    }
  }

  if (Array.isArray(params.customMarkets)) {
    for (const cm of params.customMarkets) {
      const odd = Number(cm.odds);
      if (
        ALL_CATEGORIES.includes(cm.category) &&
        cm.marketName &&
        cm.selectionLabel &&
        Number.isFinite(odd) &&
        odd > 1.01
      ) {
        markets.push({
          ...base,
          category: cm.category,
          marketName: String(cm.marketName).trim(),
          selectionLabel: String(cm.selectionLabel).trim(),
          odds: Math.round(odd * 100) / 100,
        });
      }
    }
  }

  const marketReasons = buildMissingMarketReasons(
    markets,
    "Cotes non publiées pour ce marché par l'administrateur."
  );

  return { markets, marketReasons };
}
