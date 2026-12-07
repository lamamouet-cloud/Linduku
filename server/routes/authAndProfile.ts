import crypto from 'node:crypto';
import { Router } from 'express';
import { db, writeAuditLog } from '../db.ts';
import {
  type AuthedRequest,
  calculateAgeYears,
  createSessionToken,
  hashPassword,
  hashToken,
  requireAuth,
  sanitizeUserRow,
  verifyPassword,
} from '../security.ts';
import { isOperatorApiConfigured } from '../services/payments.ts';
import { getFinancialConfig } from '../services/wallet.ts';

export const authAndProfileRouter = Router();

authAndProfileRouter.get('/config/public', (_req, res) => {
  const config = getFinancialConfig();
  const operators = db
    .prepare(
      'SELECT id, name, enabled, ussd_code, deposit_instructions, payment_link, merchant_phone FROM operators'
    )
    .all() as Record<string, unknown>[];

  const adminRow = db
    .prepare('SELECT admin_passcode_hash FROM admin_config WHERE id = 1')
    .get() as { admin_passcode_hash: string } | undefined;

  const envPasscodeConfigured = Boolean(process.env.ADMIN_PASSCODE?.trim());
  const needsBootstrap =
    !envPasscodeConfigured && !adminRow?.admin_passcode_hash;

  res.json({
    config,
    needsAdminBootstrap: needsBootstrap,
    envPasscodeConfigured,
    operators: operators.map((op) => ({
      id: String(op.id),
      name: String(op.name),
      enabled: Boolean(op.enabled),
      ussdCode: String(op.ussd_code),
      depositInstructions: String(op.deposit_instructions),
      paymentLink: String(op.payment_link ?? ''),
      merchantPhone: String(op.merchant_phone ?? ''),
      apiConfigured: isOperatorApiConfigured(String(op.name)),
    })),
  });
});

authAndProfileRouter.post('/auth/register', (req, res) => {
  const { username, password, email, phone, birthDate, preferredTheme } =
    req.body ?? {};
  const cleanName = String(username ?? '').trim();
  const key = cleanName.toLowerCase();

  if (cleanName.length < 3 || cleanName.length > 24) {
    res.status(400).json({
      error: 'Le pseudo doit contenir entre 3 et 24 caractères.',
    });
    return;
  }
  if (String(password ?? '').length < 6) {
    res.status(400).json({
      error: 'Le mot de passe doit contenir au moins 6 caractères.',
    });
    return;
  }

  if (birthDate) {
    const age = calculateAgeYears(String(birthDate));
    const cfg = getFinancialConfig();
    if (age === null || age < cfg.minAge) {
      res.status(403).json({
        error: `Inscription refusée : vous devez avoir au moins ${cfg.minAge} ans pour accéder aux jeux d’argent réel.`,
      });
      return;
    }
  }

  const existing = db
    .prepare('SELECT id FROM users WHERE username_key = ?')
    .get(key);
  if (existing) {
    res.status(409).json({
      error: 'Ce pseudo est déjà pris. Choisis-en un autre ou connecte-toi.',
    });
    return;
  }

  const id = `LDF-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();
  const pwHash = hashPassword(String(password));

  db.prepare(
    `INSERT INTO users (
      id, username, username_key, password_hash, role, email, phone, birth_date,
      preferred_theme, created_at
    ) VALUES (?, ?, ?, ?, 'player', ?, ?, ?, ?, ?)`
  ).run(
    id,
    cleanName,
    key,
    pwHash,
    String(email ?? '').trim(),
    String(phone ?? '').trim(),
    String(birthDate ?? '').trim(),
    String(preferredTheme ?? 'sombre'),
    now
  );

  const token = createSessionToken(id);
  const createdUser = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(id) as Record<string, unknown>;

  writeAuditLog({
    actorUserId: id,
    action: 'USER_REGISTER',
    targetType: 'user',
    targetId: id,
    ipAddress: req.ip,
  });

  res.status(201).json({
    token,
    user: sanitizeUserRow(createdUser),
  });
});

authAndProfileRouter.post('/auth/login', (req, res) => {
  const { username, password } = req.body ?? {};
  const cleanName = String(username ?? '').trim();
  const key = cleanName.toLowerCase();

  if (!cleanName || !password) {
    res.status(400).json({ error: 'Pseudo et mot de passe requis.' });
    return;
  }

  const user = db
    .prepare('SELECT * FROM users WHERE username_key = ?')
    .get(key) as Record<string, unknown> | undefined;

  if (!user || !verifyPassword(String(password), String(user.password_hash))) {
    res.status(401).json({ error: 'Identifiants invalides.' });
    return;
  }
  if (Boolean(user.suspended)) {
    res.status(403).json({
      error: `Compte suspendu par l’administration${user.suspended_reason ? ` : ${String(user.suspended_reason)}` : '.'}`,
    });
    return;
  }

  const token = createSessionToken(String(user.id));
  res.json({
    token,
    user: sanitizeUserRow(user),
  });
});

authAndProfileRouter.post('/auth/logout', (req, res) => {
  const authHeader = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  if (match) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(
      hashToken(match[1].trim())
    );
  }
  res.json({ ok: true });
});

authAndProfileRouter.get('/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: sanitizeUserRow(req.authUser!) });
});

authAndProfileRouter.patch(
  '/me/profile',
  requireAuth,
  (req: AuthedRequest, res) => {
    const userId = String(req.authUser!.id);
    const {
      firstName,
      lastName,
      email,
      phone,
      birthDate,
      avatarUrl,
      preferredTheme,
      dailyDepositLimit,
      dailyBetLimit,
    } = req.body ?? {};

    if (avatarUrl && typeof avatarUrl === 'string') {
      const trimmed = avatarUrl.trim();
      if (trimmed && !/^https?:\/\//i.test(trimmed)) {
        res.status(400).json({
          error: 'L’URL de la photo de profil doit commencer par http:// ou https://.',
        });
        return;
      }
    }

    if (birthDate) {
      const age = calculateAgeYears(String(birthDate));
      const cfg = getFinancialConfig();
      if (age === null || age < cfg.minAge) {
        res.status(400).json({
          error: `Âge minimum légal requis : ${cfg.minAge} ans.`,
        });
        return;
      }
    }

    const depLimit =
      dailyDepositLimit !== undefined
        ? Math.max(150, Math.min(5000000, Number(dailyDepositLimit) || 500000))
        : Number(req.authUser!.daily_deposit_limit);
    const betLimit =
      dailyBetLimit !== undefined
        ? Math.max(50, Math.min(5000000, Number(dailyBetLimit) || 300000))
        : Number(req.authUser!.daily_bet_limit);

    db.prepare(
      `UPDATE users SET
        first_name = COALESCE(?, first_name),
        last_name = COALESCE(?, last_name),
        email = COALESCE(?, email),
        phone = COALESCE(?, phone),
        birth_date = COALESCE(?, birth_date),
        avatar_url = COALESCE(?, avatar_url),
        preferred_theme = COALESCE(?, preferred_theme),
        daily_deposit_limit = ?,
        daily_bet_limit = ?
      WHERE id = ?`
    ).run(
      firstName !== undefined ? String(firstName).trim() : null,
      lastName !== undefined ? String(lastName).trim() : null,
      email !== undefined ? String(email).trim() : null,
      phone !== undefined ? String(phone).trim() : null,
      birthDate !== undefined ? String(birthDate).trim() : null,
      avatarUrl !== undefined ? String(avatarUrl).trim() : null,
      preferredTheme !== undefined ? String(preferredTheme).trim() : null,
      depLimit,
      betLimit,
      userId
    );

    const updated = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(userId) as Record<string, unknown>;
    res.json({ user: sanitizeUserRow(updated) });
  }
);

authAndProfileRouter.post(
  '/me/kyc',
  requireAuth,
  (req: AuthedRequest, res) => {
    const userId = String(req.authUser!.id);
    const { firstName, lastName, birthDate, documentRef } = req.body ?? {};

    if (!firstName || !lastName || !birthDate || !documentRef) {
      res.status(400).json({
        error:
          'Nom, prénom, date de naissance et numéro de pièce d’identité requis.',
      });
      return;
    }

    const cfg = getFinancialConfig();
    const age = calculateAgeYears(String(birthDate));
    if (age === null || age < cfg.minAge) {
      res.status(403).json({
        error: `Contrôle d’âge : vous devez avoir au moins ${cfg.minAge} ans pour valider votre identité.`,
      });
      return;
    }

    db.prepare(
      `UPDATE users SET
        first_name = ?, last_name = ?, birth_date = ?,
        kyc_document_ref = ?, kyc_status = 'EN_ATTENTE'
      WHERE id = ?`
    ).run(
      String(firstName).trim(),
      String(lastName).trim(),
      String(birthDate).trim(),
      String(documentRef).trim(),
      userId
    );

    writeAuditLog({
      actorUserId: userId,
      action: 'KYC_SUBMITTED',
      targetType: 'user',
      targetId: userId,
      details: { age },
      ipAddress: req.ip,
    });

    const updated = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(userId) as Record<string, unknown>;
    res.json({ user: sanitizeUserRow(updated) });
  }
);

authAndProfileRouter.post(
  '/me/self-exclude',
  requireAuth,
  (req: AuthedRequest, res) => {
    const userId = String(req.authUser!.id);
    const { duration } = req.body ?? {};
    const now = Date.now();
    let until: Date;
    if (duration === '24h') until = new Date(now + 24 * 3600 * 1000);
    else if (duration === '7d') until = new Date(now + 7 * 24 * 3600 * 1000);
    else if (duration === '30d') until = new Date(now + 30 * 24 * 3600 * 1000);
    else until = new Date(now + 3650 * 24 * 3600 * 1000);

    db.prepare('UPDATE users SET self_excluded_until = ? WHERE id = ?').run(
      until.toISOString(),
      userId
    );

    writeAuditLog({
      actorUserId: userId,
      action: 'SELF_EXCLUSION_ACTIVATED',
      targetType: 'user',
      targetId: userId,
      details: { until: until.toISOString() },
      ipAddress: req.ip,
    });

    const updated = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(userId) as Record<string, unknown>;
    res.json({ user: sanitizeUserRow(updated) });
  }
);

authAndProfileRouter.get('/leaderboard', requireAuth, (req, res) => {
  const period = String(req.query.period ?? 'general');
  const now = Date.now();
  let sinceIso: string | null = null;

  if (period === 'daily') {
    sinceIso = `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`;
  } else if (period === 'weekly') {
    sinceIso = new Date(now - 7 * 24 * 3600 * 1000).toISOString();
  } else if (period === 'monthly') {
    sinceIso = new Date(now - 30 * 24 * 3600 * 1000).toISOString();
  }

  if (!sinceIso) {
    const rows = db
      .prepare(
        `SELECT id, username, avatar_url, rank_title, total_wins, total_games,
                total_won_fcfa, free_points, total_correct, total_answered
         FROM users
         ORDER BY total_won_fcfa DESC, free_points DESC
         LIMIT 50`
      )
      .all() as Record<string, unknown>[];

    res.json({
      period,
      entries: rows.map((r) => ({
        id: String(r.id),
        username: String(r.username),
        avatarUrl: r.avatar_url ? String(r.avatar_url) : null,
        rankTitle: String(r.rank_title),
        wins: Number(r.total_wins),
        games: Number(r.total_games),
        wonFcfa: Number(r.total_won_fcfa),
        freePoints: Number(r.free_points),
        avgGrade:
          Number(r.total_answered) > 0
            ? Math.round((Number(r.total_correct) / Number(r.total_answered)) * 200) / 10
            : 0,
      })),
    });
    return;
  }

  const rows = db
    .prepare(
      `SELECT u.id, u.username, u.avatar_url, u.rank_title, u.free_points,
              COUNT(g.id) AS games,
              SUM(CASE WHEN g.payout_fcfa > 0 THEN 1 ELSE 0 END) AS wins,
              COALESCE(SUM(CASE WHEN g.payout_fcfa > g.stake_fcfa THEN g.payout_fcfa - g.stake_fcfa ELSE 0 END), 0) AS won_fcfa,
              COALESCE(AVG(g.grade_out_of_20), 0) AS avg_grade
       FROM users u
       LEFT JOIN game_sessions g
         ON (g.host_user_id = u.id OR g.guest_user_id = u.id)
         AND g.created_at >= ?
         AND g.status = 'TERMINEE'
       GROUP BY u.id
       ORDER BY won_fcfa DESC, wins DESC, u.free_points DESC
       LIMIT 50`
    )
    .all(sinceIso) as Record<string, unknown>[];

  res.json({
    period,
    entries: rows.map((r) => ({
      id: String(r.id),
      username: String(r.username),
      avatarUrl: r.avatar_url ? String(r.avatar_url) : null,
      rankTitle: String(r.rank_title),
      wins: Number(r.wins ?? 0),
      games: Number(r.games ?? 0),
      wonFcfa: Number(r.won_fcfa ?? 0),
      freePoints: Number(r.free_points ?? 0),
      avgGrade: Math.round(Number(r.avg_grade ?? 0) * 10) / 10,
    })),
  });
});

authAndProfileRouter.post(
  '/claims',
  requireAuth,
  (req: AuthedRequest, res) => {
    const userId = String(req.authUser!.id);
    const { subject, reference, message } = req.body ?? {};
    if (!subject || !message) {
      res.status(400).json({ error: 'Objet et message requis.' });
      return;
    }

    const id = `CLM-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO claims (id, user_id, subject, reference, message, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'OUVERTE', ?)`
    ).run(
      id,
      userId,
      String(subject).trim(),
      String(reference ?? '').trim(),
      String(message).trim(),
      now
    );

    res.status(201).json({ id, status: 'OUVERTE' });
  }
);

authAndProfileRouter.get(
  '/claims/mine',
  requireAuth,
  (req: AuthedRequest, res) => {
    const userId = String(req.authUser!.id);
    const rows = db
      .prepare('SELECT * FROM claims WHERE user_id = ? ORDER BY created_at DESC')
      .all(userId) as Record<string, unknown>[];

    res.json({
      claims: rows.map((r) => ({
        id: String(r.id),
        userId: String(r.user_id),
        subject: String(r.subject),
        reference: String(r.reference),
        message: String(r.message),
        status: String(r.status),
        adminResponse: r.admin_response ? String(r.admin_response) : null,
        createdAt: String(r.created_at),
        resolvedAt: r.resolved_at ? String(r.resolved_at) : null,
      })),
    });
  }
);
