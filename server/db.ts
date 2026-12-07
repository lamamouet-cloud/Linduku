import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dataDir = path.resolve(process.cwd(), 'data');
fs.mkdirSync(dataDir, { recursive: true });
const dbPath = path.join(dataDir, 'indufuku.db');

export const db = new DatabaseSync(dbPath);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');

export function runAtomic<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore rollback failure if already rolled back
    }
    throw err;
  }
}

function ensureColumn(
  table: string,
  column: string,
  definition: string
): void {
  const cols = db
    .prepare(`PRAGMA table_info(${table})`)
    .all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      username_key TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'player',
      suspended INTEGER NOT NULL DEFAULT 0,
      suspended_reason TEXT,
      avatar_url TEXT,
      first_name TEXT NOT NULL DEFAULT '',
      last_name TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      birth_date TEXT NOT NULL DEFAULT '',
      kyc_status TEXT NOT NULL DEFAULT 'NON_VERIFIE',
      kyc_document_ref TEXT NOT NULL DEFAULT '',
      self_excluded_until TEXT,
      daily_deposit_limit INTEGER NOT NULL DEFAULT 500000,
      daily_bet_limit INTEGER NOT NULL DEFAULT 300000,
      available_fcfa INTEGER NOT NULL DEFAULT 0 CHECK (available_fcfa >= 0),
      locked_fcfa INTEGER NOT NULL DEFAULT 0 CHECK (locked_fcfa >= 0),
      free_points INTEGER NOT NULL DEFAULT 0 CHECK (free_points >= 0),
      total_wins INTEGER NOT NULL DEFAULT 0,
      total_losses INTEGER NOT NULL DEFAULT 0,
      total_games INTEGER NOT NULL DEFAULT 0,
      total_won_fcfa INTEGER NOT NULL DEFAULT 0,
      total_lost_fcfa INTEGER NOT NULL DEFAULT 0,
      total_withdrawn_fcfa INTEGER NOT NULL DEFAULT 0,
      total_correct INTEGER NOT NULL DEFAULT 0,
      total_answered INTEGER NOT NULL DEFAULT 0,
      best_streak INTEGER NOT NULL DEFAULT 0,
      preferred_theme TEXT NOT NULL DEFAULT 'sombre',
      rank_title TEXT NOT NULL DEFAULT 'Débutant',
      flagged_suspicious INTEGER NOT NULL DEFAULT 0,
      flag_reason TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS admin_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      min_bet_fcfa INTEGER NOT NULL DEFAULT 50,
      min_deposit_fcfa INTEGER NOT NULL DEFAULT 150,
      min_withdrawal_fcfa INTEGER NOT NULL DEFAULT 5000,
      max_withdrawal_fcfa INTEGER NOT NULL DEFAULT 300000,
      daily_win_cap_fcfa INTEGER NOT NULL DEFAULT 600000,
      assistance_fee_fcfa INTEGER NOT NULL DEFAULT 200,
      min_age INTEGER NOT NULL DEFAULT 18,
      regulatory_entity TEXT NOT NULL DEFAULT 'INDUFUKU Gaming SARL',
      regulatory_license TEXT NOT NULL DEFAULT '',
      regulatory_authority TEXT NOT NULL DEFAULT 'Autorité Nationale de Régulation des Jeux',
      apk_download_url TEXT NOT NULL DEFAULT '',
      casino_authorized INTEGER NOT NULL DEFAULT 0,
      admin_passcode_hash TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS operators (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      enabled INTEGER NOT NULL DEFAULT 1,
      ussd_code TEXT NOT NULL DEFAULT '',
      deposit_instructions TEXT NOT NULL DEFAULT '',
      payment_link TEXT NOT NULL DEFAULT '',
      merchant_phone TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ledger_entries (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      type TEXT NOT NULL,
      amount_fcfa INTEGER NOT NULL,
      balance_before INTEGER NOT NULL,
      balance_after INTEGER NOT NULL,
      locked_before INTEGER NOT NULL,
      locked_after INTEGER NOT NULL,
      reference TEXT NOT NULL,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS deposits (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      operator TEXT NOT NULL,
      amount_fcfa INTEGER NOT NULL CHECK (amount_fcfa > 0),
      phone_number TEXT NOT NULL,
      reference TEXT NOT NULL UNIQUE,
      idempotency_key TEXT NOT NULL UNIQUE,
      provider_tx_id TEXT,
      user_tx_ref TEXT,
      proof_note TEXT,
      proof_image_data TEXT,
      status TEXT NOT NULL DEFAULT 'EN_ATTENTE',
      instructions TEXT NOT NULL DEFAULT '',
      checkout_url TEXT,
      admin_note TEXT,
      created_at TEXT NOT NULL,
      submitted_by_user_at TEXT,
      confirmed_at TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS withdrawals (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      operator TEXT NOT NULL,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      phone_number TEXT NOT NULL,
      email TEXT NOT NULL,
      amount_fcfa INTEGER NOT NULL CHECK (amount_fcfa > 0),
      reference TEXT NOT NULL UNIQUE,
      idempotency_key TEXT NOT NULL UNIQUE,
      provider_tx_id TEXT,
      status TEXT NOT NULL DEFAULT 'EN_ATTENTE',
      rejection_reason TEXT,
      created_at TEXT NOT NULL,
      validated_at TEXT,
      completed_at TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS game_sessions (
      id TEXT PRIMARY KEY,
      mode TEXT NOT NULL,
      category TEXT NOT NULL,
      difficulty TEXT NOT NULL,
      stage INTEGER NOT NULL DEFAULT 1,
      stake_fcfa INTEGER NOT NULL DEFAULT 0,
      potential_win_fcfa INTEGER NOT NULL DEFAULT 0,
      payout_fcfa INTEGER NOT NULL DEFAULT 0,
      host_user_id TEXT NOT NULL,
      guest_user_id TEXT,
      riddles_json TEXT NOT NULL,
      host_answers_json TEXT NOT NULL DEFAULT '[]',
      guest_answers_json TEXT NOT NULL DEFAULT '[]',
      host_score INTEGER NOT NULL DEFAULT 0,
      guest_score INTEGER NOT NULL DEFAULT 0,
      winner_user_id TEXT,
      status TEXT NOT NULL DEFAULT 'EN_ATTENTE',
      grade_out_of_20 REAL NOT NULL DEFAULT 0,
      rank_title TEXT NOT NULL DEFAULT 'Débutant',
      idempotency_key TEXT,
      created_at TEXT NOT NULL,
      finished_at TEXT,
      FOREIGN KEY (host_user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS friends (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      friend_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      created_at TEXT NOT NULL,
      UNIQUE(user_id, friend_id),
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (friend_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS assistance_requests (
      id TEXT PRIMARY KEY,
      game_session_id TEXT NOT NULL,
      requester_id TEXT NOT NULL,
      helper_id TEXT NOT NULL,
      fee_fcfa INTEGER NOT NULL,
      idempotency_key TEXT NOT NULL UNIQUE,
      duration_seconds INTEGER NOT NULL DEFAULT 90,
      status TEXT NOT NULL DEFAULT 'PAID_PENDING',
      started_at TEXT,
      expires_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (game_session_id) REFERENCES game_sessions(id),
      FOREIGN KEY (requester_id) REFERENCES users(id),
      FOREIGN KEY (helper_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS custom_riddles (
      id TEXT PRIMARY KEY,
      phonetic TEXT NOT NULL,
      answer TEXT NOT NULL,
      accepted_answers_json TEXT NOT NULL DEFAULT '[]',
      language TEXT NOT NULL,
      difficulty TEXT NOT NULL,
      meaning TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS football_competitions (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      country TEXT NOT NULL,
      region TEXT NOT NULL,
      sport_type TEXT NOT NULL DEFAULT 'FOOTBALL',
      edition TEXT NOT NULL DEFAULT '',
      match_mode TEXT NOT NULL DEFAULT '',
      external_api_id INTEGER NOT NULL,
      football_data_code TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS football_matches (
      id TEXT PRIMARY KEY,
      external_id TEXT UNIQUE,
      competition_id TEXT NOT NULL,
      competition_name TEXT NOT NULL,
      sport_type TEXT NOT NULL DEFAULT 'FOOTBALL',
      edition TEXT NOT NULL DEFAULT '',
      match_mode TEXT NOT NULL DEFAULT '',
      home_team TEXT NOT NULL,
      away_team TEXT NOT NULL,
      home_logo_url TEXT,
      away_logo_url TEXT,
      kickoff_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'SCHEDULED',
      home_score INTEGER,
      away_score INTEGER,
      half_time_home INTEGER,
      half_time_away INTEGER,
      total_corners INTEGER,
      home_corners INTEGER,
      away_corners INTEGER,
      first_corner_team TEXT,
      yellow_cards INTEGER,
      red_cards INTEGER,
      scorers_json TEXT NOT NULL DEFAULT '[]',
      players_json TEXT NOT NULL DEFAULT '[]',
      player_profiles_json TEXT NOT NULL DEFAULT '[]',
      markets_json TEXT NOT NULL DEFAULT '[]',
      market_reasons_json TEXT NOT NULL DEFAULT '{}',
      odds_updated_at TEXT,
      odds_provider TEXT,
      settled_at TEXT,
      FOREIGN KEY (competition_id) REFERENCES football_competitions(id)
    );

    CREATE TABLE IF NOT EXISTS sports_tickets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      selections_json TEXT NOT NULL,
      total_odds REAL NOT NULL,
      stake_fcfa INTEGER NOT NULL CHECK (stake_fcfa > 0),
      potential_win_fcfa INTEGER NOT NULL,
      payout_fcfa INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'EN_ATTENTE',
      idempotency_key TEXT NOT NULL UNIQUE,
      settled_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS claims (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      subject TEXT NOT NULL,
      reference TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'OUVERTE',
      admin_response TEXT,
      created_at TEXT NOT NULL,
      resolved_at TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_user_id TEXT NOT NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      details_json TEXT NOT NULL DEFAULT '{}',
      ip_address TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_ledger_user ON ledger_entries(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_deposits_user ON deposits(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_withdrawals_user ON withdrawals(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_tickets_user ON sports_tickets(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_games_host ON game_sessions(host_user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
  `);

  // Idempotent migrations for existing indufuku.db databases
  ensureColumn('users', 'suspended', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('users', 'suspended_reason', 'TEXT');
  ensureColumn('admin_config', 'casino_authorized', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('operators', 'payment_link', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('operators', 'merchant_phone', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('deposits', 'user_tx_ref', 'TEXT');
  ensureColumn('deposits', 'proof_note', 'TEXT');
  ensureColumn('deposits', 'proof_image_data', 'TEXT');
  ensureColumn('deposits', 'submitted_by_user_at', 'TEXT');
  ensureColumn('deposits', 'admin_note', 'TEXT');
  ensureColumn('game_sessions', 'idempotency_key', 'TEXT');
  ensureColumn('football_competitions', 'sport_type', "TEXT NOT NULL DEFAULT 'FOOTBALL'");
  ensureColumn('football_competitions', 'edition', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('football_competitions', 'match_mode', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('football_matches', 'sport_type', "TEXT NOT NULL DEFAULT 'FOOTBALL'");
  ensureColumn('football_matches', 'edition', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('football_matches', 'match_mode', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('football_matches', 'home_logo_url', 'TEXT');
  ensureColumn('football_matches', 'away_logo_url', 'TEXT');
  ensureColumn('football_matches', 'player_profiles_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('football_matches', 'market_reasons_json', "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn('football_matches', 'odds_updated_at', 'TEXT');
  ensureColumn('football_matches', 'odds_provider', 'TEXT');

  db.exec(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_game_sessions_idem ON game_sessions(idempotency_key) WHERE idempotency_key IS NOT NULL'
  );

  const now = new Date().toISOString();

  // Seed singleton financial config if missing
  const configRow = db
    .prepare('SELECT id FROM admin_config WHERE id = 1')
    .get();
  if (!configRow) {
    db.prepare(
      `INSERT INTO admin_config (
        id, min_bet_fcfa, min_deposit_fcfa, min_withdrawal_fcfa, max_withdrawal_fcfa,
        daily_win_cap_fcfa, assistance_fee_fcfa, min_age,
        regulatory_entity, regulatory_license, regulatory_authority, apk_download_url,
        casino_authorized, updated_at
      ) VALUES (1, 50, 150, 5000, 300000, 600000, 200, 18, ?, ?, ?, ?, 0, ?)`
    ).run(
      process.env.REGULATORY_ENTITY || 'INDUFUKU Gaming SARL',
      process.env.REGULATORY_LICENSE_NUMBER || '',
      process.env.REGULATORY_AUTHORITY || 'Autorité Nationale de Régulation des Jeux',
      process.env.APK_DOWNLOAD_URL || '',
      now
    );
  }

  // Seed operators & keep official Wave / Orange Money links synced
  const seedOperators = [
    {
      id: 'wave',
      name: 'Wave',
      ussd: 'Paiement Marchand Wave Côte d’Ivoire',
      paymentLink: 'https://pay.wave.com/m/M_ci_AZuHMwU5nfB4/c/ci/',
      merchantPhone: '',
      instructions:
        'Ouvrez le lien officiel Wave ci-dessous pour régler le montant exact, puis revenez sur INDUFUKU et soumettez votre référence de transaction pour vérification.',
    },
    {
      id: 'orange_money',
      name: 'Orange Money',
      ussd: '#144*82# · 0712629007',
      paymentLink: '',
      merchantPhone: '0712629007',
      instructions:
        'Effectuez le transfert Orange Money vers le numéro officiel 0712629007 pour le montant exact, saisissez la référence de transaction et cliquez sur « J’ai effectué mon paiement ».',
    },
    {
      id: 'mtn_momo',
      name: 'MTN Mobile Money',
      ussd: '*133# / *126#',
      paymentLink: '',
      merchantPhone: '',
      instructions:
        'Validez la demande MTN MoMo reçue par USSD (*133# / *126#) ou soumettez votre référence de transaction pour vérification.',
    },
    {
      id: 'moov_money',
      name: 'Moov Money',
      ussd: '*155#',
      paymentLink: '',
      merchantPhone: '',
      instructions:
        'Validez le paiement Moov Money via *155# avec la référence unique affichée. Crédit effectué uniquement après confirmation réelle.',
    },
  ];

  const insertOp = db.prepare(
    `INSERT OR IGNORE INTO operators (id, name, enabled, ussd_code, deposit_instructions, payment_link, merchant_phone, updated_at)
     VALUES (?, ?, 1, ?, ?, ?, ?, ?)`
  );
  for (const op of seedOperators) {
    insertOp.run(
      op.id,
      op.name,
      op.ussd,
      op.instructions,
      op.paymentLink,
      op.merchantPhone,
      now
    );
  }

  // Ensure official Wave link and Orange Money merchant phone are set on existing DBs
  db.prepare(
    `UPDATE operators SET payment_link = ?, ussd_code = ?, deposit_instructions = ? WHERE id = 'wave'`
  ).run(
    'https://pay.wave.com/m/M_ci_AZuHMwU5nfB4/c/ci/',
    'Paiement Marchand Wave Côte d’Ivoire',
    seedOperators[0].instructions
  );
  db.prepare(
    `UPDATE operators SET merchant_phone = ?, ussd_code = ?, deposit_instructions = ? WHERE id = 'orange_money'`
  ).run(
    '0712629007',
    '#144*82# · 0712629007',
    seedOperators[1].instructions
  );

  // Seed official football, FIFA / EA SPORTS FC 24 & Esports competitions
  const competitions = [
    { id: 'ligue-1', name: 'Ligue 1', country: 'France', region: 'Europe', sportType: 'FOOTBALL', edition: 'Saison Officielle', matchMode: '11v11', extId: 61, fdCode: 'FL1' },
    { id: 'premier-league', name: 'Premier League', country: 'Angleterre', region: 'Europe', sportType: 'FOOTBALL', edition: 'Saison Officielle', matchMode: '11v11', extId: 39, fdCode: 'PL' },
    { id: 'la-liga', name: 'La Liga', country: 'Espagne', region: 'Europe', sportType: 'FOOTBALL', edition: 'Saison Officielle', matchMode: '11v11', extId: 140, fdCode: 'PD' },
    { id: 'bundesliga', name: 'Bundesliga', country: 'Allemagne', region: 'Europe', sportType: 'FOOTBALL', edition: 'Saison Officielle', matchMode: '11v11', extId: 78, fdCode: 'BL1' },
    { id: 'serie-a', name: 'Serie A', country: 'Italie', region: 'Europe', sportType: 'FOOTBALL', edition: 'Saison Officielle', matchMode: '11v11', extId: 135, fdCode: 'SA' },
    { id: 'champions-league', name: 'UEFA Champions League', country: 'Europe', region: 'International', sportType: 'FOOTBALL', edition: 'UEFA Officiel', matchMode: '11v11', extId: 2, fdCode: 'CL' },
    { id: 'europa-league', name: 'UEFA Europa League', country: 'Europe', region: 'International', sportType: 'FOOTBALL', edition: 'UEFA Officiel', matchMode: '11v11', extId: 3, fdCode: '' },
    { id: 'can', name: 'Coupe d’Afrique des Nations (CAN)', country: 'Afrique', region: 'Afrique', sportType: 'FOOTBALL', edition: 'CAF Officiel', matchMode: '11v11', extId: 6, fdCode: '' },
    { id: 'caf-cl', name: 'Ligue des champions de la CAF', country: 'Afrique', region: 'Afrique', sportType: 'FOOTBALL', edition: 'CAF Officiel', matchMode: '11v11', extId: 12, fdCode: '' },
    { id: 'caf-confed', name: 'Coupe de la Confédération CAF', country: 'Afrique', region: 'Afrique', sportType: 'FOOTBALL', edition: 'CAF Officiel', matchMode: '11v11', extId: 20, fdCode: '' },
    { id: 'ligue-1-ci', name: 'Ligue 1 Lonaci (Côte d’Ivoire)', country: 'Côte d’Ivoire', region: 'Afrique', sportType: 'FOOTBALL', edition: 'FIF Officiel', matchMode: '11v11', extId: 386, fdCode: '' },
    { id: 'elite-one-cm', name: 'Elite One (Cameroun)', country: 'Cameroun', region: 'Afrique', sportType: 'FOOTBALL', edition: 'FECAFOOT Officiel', matchMode: '11v11', extId: 407, fdCode: '' },
    { id: 'ea-fc-24-pro', name: 'EA SPORTS FC 24 — FC Pro', country: 'International', region: 'International', sportType: 'FIFA', edition: 'EA SPORTS FC 24', matchMode: 'Club Pro 1v1', extId: 0, fdCode: '' },
    { id: 'fifa-virtual-4v4', name: 'FIFA Virtual 4v4 — Championnat', country: 'International', region: 'International', sportType: 'FIFA', edition: 'EA SPORTS FC 24', matchMode: '4v4 Virtuel', extId: 0, fdCode: '' },
    { id: 'echampions-league', name: 'eChampions League Esports', country: 'Europe', region: 'International', sportType: 'ESPORTS', edition: 'eSports Officiel', matchMode: 'Tournoi Pro', extId: 0, fdCode: '' },
  ];

  const insertComp = db.prepare(
    `INSERT OR IGNORE INTO football_competitions (
      id, name, country, region, sport_type, edition, match_mode, external_api_id, football_data_code, enabled
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
  );
  for (const c of competitions) {
    insertComp.run(
      c.id,
      c.name,
      c.country,
      c.region,
      c.sportType,
      c.edition,
      c.matchMode,
      c.extId,
      c.fdCode
    );
  }
}

export function writeAuditLog(params: {
  actorUserId: string;
  action: string;
  targetType: string;
  targetId: string;
  details?: Record<string, unknown>;
  ipAddress?: string;
}): void {
  const id = `aud-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  db.prepare(
    `INSERT INTO audit_logs (id, actor_user_id, action, target_type, target_id, details_json, ip_address, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    params.actorUserId,
    params.action,
    params.targetType,
    params.targetId,
    JSON.stringify(params.details ?? {}),
    params.ipAddress ?? '',
    new Date().toISOString()
  );
}
