import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function createSessionToken(userId: string): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const expires = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 7);
  db.prepare(
    `INSERT INTO sessions (token_hash, user_id, expires_at, created_at)
     VALUES (?, ?, ?, ?)`
  ).run(tokenHash, userId, expires.toISOString(), now.toISOString());
  return rawToken;
}

export function getUserByToken(rawToken: string): Record<string, unknown> | null {
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const session = db
    .prepare(
      `SELECT user_id, expires_at FROM sessions WHERE token_hash = ?`
    )
    .get(tokenHash) as { user_id: string; expires_at: string } | undefined;

  if (!session) return null;
  if (new Date(session.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }

  const user = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(session.user_id) as Record<string, unknown> | undefined;
  return user ?? null;
}

export interface AuthedRequest extends Request {
  authUser?: Record<string, unknown>;
}

export function requireAuth(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  if (!match) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }
  const user = getUserByToken(match[1].trim());
  if (!user) {
    res.status(401).json({ error: 'Session expirée ou invalide.' });
    return;
  }
  if (Boolean(user.suspended)) {
    res.status(403).json({
      error: `Compte suspendu par l’administration${user.suspended_reason ? ` : ${String(user.suspended_reason)}` : '.'}`,
    });
    return;
  }
  req.authUser = user;
  next();
}

export function requireAdmin(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): void {
  requireAuth(req, res, () => {
    if (req.authUser?.role !== 'admin') {
      res.status(403).json({ error: 'Accès administrateur requis.' });
      return;
    }
    next();
  });
}

export function calculateAgeYears(birthDateStr: string): number | null {
  if (!birthDateStr) return null;
  const parsed = new Date(birthDateStr);
  if (Number.isNaN(parsed.getTime())) return null;
  const today = new Date();
  let age = today.getUTCFullYear() - parsed.getUTCFullYear();
  const m = today.getUTCMonth() - parsed.getUTCMonth();
  if (m < 0 || (m === 0 && today.getUTCDate() < parsed.getUTCDate())) {
    age -= 1;
  }
  return age;
}

export function getTodayUtcPrefix(): string {
  return new Date().toISOString().slice(0, 10);
}

export function getUserDailyTotals(userId: string): {
  depositsToday: number;
  betsToday: number;
  winsToday: number;
} {
  const dayStart = `${getTodayUtcPrefix()}T00:00:00.000Z`;
  const dep = db
    .prepare(
      `SELECT COALESCE(SUM(amount_fcfa), 0) AS total FROM deposits
       WHERE user_id = ? AND created_at >= ? AND status != 'ECHOUE'`
    )
    .get(userId, dayStart) as { total: number };

  const bets = db
    .prepare(
      `SELECT COALESCE(SUM(amount_fcfa), 0) AS total FROM ledger_entries
       WHERE user_id = ? AND created_at >= ? AND type IN ('BET_LOCK', 'SPORTS_BET_LOCK')`
    )
    .get(userId, dayStart) as { total: number };

  const wins = db
    .prepare(
      `SELECT COALESCE(SUM(amount_fcfa), 0) AS total FROM ledger_entries
       WHERE user_id = ? AND created_at >= ? AND type IN ('BET_WIN', 'SPORTS_BET_WIN')`
    )
    .get(userId, dayStart) as { total: number };

  return {
    depositsToday: dep.total,
    betsToday: bets.total,
    winsToday: wins.total,
  };
}

export function checkAndFlagSuspicious(userId: string): void {
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const recentWithdrawals = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM withdrawals WHERE user_id = ? AND created_at >= ?`
    )
    .get(userId, oneHourAgo) as { cnt: number };

  const recentDeposits = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM deposits WHERE user_id = ? AND created_at >= ?`
    )
    .get(userId, oneHourAgo) as { cnt: number };

  if (recentWithdrawals.cnt >= 5 || recentDeposits.cnt >= 10) {
    db.prepare(
      `UPDATE users SET flagged_suspicious = 1, flag_reason = ? WHERE id = ?`
    ).run(
      recentWithdrawals.cnt >= 5
        ? 'Fréquence élevée de retraits en 1 heure'
        : 'Fréquence élevée de dépôts en 1 heure',
      userId
    );
  }
}

export function sanitizeUserRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    username: String(row.username),
    role: row.role === 'admin' ? 'admin' : 'player',
    suspended: Boolean(row.suspended),
    suspendedReason: row.suspended_reason ? String(row.suspended_reason) : null,
    avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
    firstName: String(row.first_name ?? ''),
    lastName: String(row.last_name ?? ''),
    email: String(row.email ?? ''),
    phone: String(row.phone ?? ''),
    birthDate: String(row.birth_date ?? ''),
    kycStatus: String(row.kyc_status ?? 'NON_VERIFIE'),
    kycDocumentRef: String(row.kyc_document_ref ?? ''),
    selfExcludedUntil: row.self_excluded_until
      ? String(row.self_excluded_until)
      : null,
    dailyDepositLimit: Number(row.daily_deposit_limit ?? 500000),
    dailyBetLimit: Number(row.daily_bet_limit ?? 300000),
    availableFcfa: Number(row.available_fcfa ?? 0),
    lockedFcfa: Number(row.locked_fcfa ?? 0),
    freePoints: Number(row.free_points ?? 0),
    totalWins: Number(row.total_wins ?? 0),
    totalLosses: Number(row.total_losses ?? 0),
    totalGames: Number(row.total_games ?? 0),
    totalWonFcfa: Number(row.total_won_fcfa ?? 0),
    totalLostFcfa: Number(row.total_lost_fcfa ?? 0),
    totalWithdrawnFcfa: Number(row.total_withdrawn_fcfa ?? 0),
    totalCorrect: Number(row.total_correct ?? 0),
    totalAnswered: Number(row.total_answered ?? 0),
    bestStreak: Number(row.best_streak ?? 0),
    preferredTheme: String(row.preferred_theme ?? 'sombre'),
    rankTitle: String(row.rank_title ?? 'Débutant'),
    flaggedSuspicious: Boolean(row.flagged_suspicious),
    flagReason: row.flag_reason ? String(row.flag_reason) : null,
    createdAt: String(row.created_at),
  };
}
