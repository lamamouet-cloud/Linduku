import crypto from 'node:crypto';
import { Router } from 'express';
import type { FootballOddsSelection, PlayerProfile } from '../../src/types/game.ts';
import { db, runAtomic, writeAuditLog } from '../db.ts';
import {
  type AuthedRequest,
  calculateAgeYears,
  getUserDailyTotals,
  hashPassword,
  requireAdmin,
  requireAuth,
  sanitizeUserRow,
  verifyPassword,
} from '../security.ts';
import {
  buildAdminMatchMarkets,
  isSportsProviderConfigured,
  listCompetitions,
  listMatchesFromDb,
  settleMatchesFromOfficialResults,
  syncRealFootballMatches,
} from '../services/football.ts';
import { isOperatorApiConfigured } from '../services/payments.ts';
import { applyLedgerMovement, getFinancialConfig } from '../services/wallet.ts';
import { tickAutonomousVirtualEngine } from '../services/autonomousVirtualEngine.ts';
import { pushRealtimeEvent } from '../ws.ts';

export const footballAndAdminRouter = Router();

// === SECTION FOOTBALL & TICKETS ===

footballAndAdminRouter.get(
  '/football/overview',
  requireAuth,
  (req: AuthedRequest, res) => {
    const userId = String(req.authUser!.id);
    const competitions = listCompetitions();
    const matches = listMatchesFromDb();
    const providerStatus = isSportsProviderConfigured();

    const ticketRows = db
      .prepare(
        'SELECT * FROM sports_tickets WHERE user_id = ? ORDER BY created_at DESC LIMIT 50'
      )
      .all(userId) as Record<string, unknown>[];

    res.json({
      providerStatus,
      competitions,
      matches,
      tickets: ticketRows.map((t) => ({
        id: String(t.id),
        userId: String(t.user_id),
        selections: JSON.parse(String(t.selections_json)),
        totalOdds: Number(t.total_odds),
        stakeFcfa: Number(t.stake_fcfa),
        potentialWinFcfa: Number(t.potential_win_fcfa),
        payoutFcfa: Number(t.payout_fcfa),
        status: String(t.status),
        createdAt: String(t.created_at),
        settledAt: t.settled_at ? String(t.settled_at) : null,
      })),
    });
  }
);

footballAndAdminRouter.post('/football/sync', requireAuth, async (_req, res) => {
  try {
    const result = await syncRealFootballMatches();
    res.json(result);
  } catch (err) {
    res.status(502).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de contacter le fournisseur de données sportives.',
    });
  }
});

footballAndAdminRouter.post(
  '/football/tickets',
  requireAuth,
  (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const userId = String(user.id);

    if (user.self_excluded_until) {
      const until = new Date(String(user.self_excluded_until));
      if (until.getTime() > Date.now()) {
        res.status(403).json({
          error: `Compte en auto-exclusion jusqu’au ${until.toLocaleDateString('fr-FR')}.`,
        });
        return;
      }
    }

    const cfg = getFinancialConfig();
    const age = calculateAgeYears(String(user.birth_date ?? ''));
    if (age === null || age < cfg.minAge) {
      res.status(403).json({
        error: `Contrôle d’âge : complétez votre date de naissance (${cfg.minAge} ans minimum) dans le Profil pour valider des tickets sportifs.`,
      });
      return;
    }

    const { selections = [], stakeFcfa, idempotencyKey } = req.body ?? {};
    const parsedStake = Math.floor(Number(stakeFcfa) || 0);
    const idem = String(idempotencyKey ?? '').trim() || crypto.randomUUID();

    if (!Array.isArray(selections) || selections.length === 0) {
      res.status(400).json({ error: 'Sélectionnez au moins un pronostic.' });
      return;
    }
    if (parsedStake < cfg.minBetFcfa) {
      res.status(400).json({
        error: `La mise minimale par ticket est de ${cfg.minBetFcfa} FCFA.`,
      });
      return;
    }

    const existing = db
      .prepare('SELECT id FROM sports_tickets WHERE idempotency_key = ?')
      .get(idem);
    if (existing) {
      res.status(409).json({ error: 'Ticket déjà soumis.' });
      return;
    }

    const { betsToday } = getUserDailyTotals(userId);
    const dailyBetLimit = Number(user.daily_bet_limit ?? 300000);
    if (betsToday + parsedStake > dailyBetLimit) {
      res.status(403).json({
        error: `Limite de mise journalière atteinte (${dailyBetLimit.toLocaleString('fr-FR')} FCFA).`,
      });
      return;
    }

    // Vérifier chaque sélection contre les matchs et cotes stockés côté serveur
    const allMatches = new Map(listMatchesFromDb().map((m) => [m.id, m]));
    const verifiedSelections: FootballOddsSelection[] = [];
    const seenMatches = new Set<string>();

    for (const sel of selections as FootballOddsSelection[]) {
      const m = allMatches.get(String(sel.matchId));
      if (!m || m.status !== 'SCHEDULED') {
        res.status(400).json({
          error: `Le match « ${sel.matchLabel} » n'est plus ouvert aux pronostics.`,
        });
        return;
      }
      if (seenMatches.has(m.id)) {
        res.status(400).json({
          error: 'Un ticket combiné ne peut contenir qu’une seule sélection par match.',
        });
        return;
      }
      const officialMarket = m.markets.find(
        (mk) =>
          mk.marketName === sel.marketName &&
          mk.selectionLabel === sel.selectionLabel
      );
      if (!officialMarket) {
        res.status(409).json({
          error: `Le marché « ${sel.selectionLabel} » a été suspendu ou retiré pour ${m.homeTeam} vs ${m.awayTeam}.`,
          oddsChanged: true,
        });
        return;
      }
      if (
        sel.odds !== undefined &&
        Math.abs(officialMarket.odds - Number(sel.odds)) > 0.001
      ) {
        res.status(409).json({
          error: `La cote pour « ${sel.selectionLabel} » est passée de ${sel.odds} à ${officialMarket.odds}. Actualisez votre coupon.`,
          oddsChanged: true,
          updatedSelection: officialMarket,
        });
        return;
      }
      seenMatches.add(m.id);
      verifiedSelections.push(officialMarket);
    }

    const totalOdds =
      Math.round(
        verifiedSelections.reduce((acc, s) => acc * s.odds, 1) * 100
      ) / 100;
    const potentialWin = Math.round(parsedStake * totalOdds);
    const ticketId = `TCK-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const now = new Date().toISOString();

    try {
      runAtomic(() => {
        applyLedgerMovement({
          userId,
          type: 'SPORTS_BET_LOCK',
          ledgerAmountFcfa: parsedStake,
          availableDelta: -parsedStake,
          lockedDelta: parsedStake,
          reference: ticketId,
          metadata: { selectionsCount: verifiedSelections.length, totalOdds },
        });

        db.prepare(
          `INSERT INTO sports_tickets (
            id, user_id, selections_json, total_odds, stake_fcfa,
            potential_win_fcfa, status, idempotency_key, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'VALIDE', ?, ?)`
        ).run(
          ticketId,
          userId,
          JSON.stringify(verifiedSelections),
          totalOdds,
          parsedStake,
          potentialWin,
          idem,
          now
        );
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Solde insuffisant.',
      });
      return;
    }

    writeAuditLog({
      actorUserId: userId,
      action: 'SPORTS_TICKET_PLACED',
      targetType: 'sports_ticket',
      targetId: ticketId,
      details: { stakeFcfa: parsedStake, totalOdds, potentialWin },
      ipAddress: req.ip,
    });
    pushRealtimeEvent(userId, 'wallet:updated', {
      type: 'SPORTS_TICKET_PLACED',
      ticketId,
    });

    const freshUser = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(userId) as Record<string, unknown>;

    res.status(201).json({
      ticket: {
        id: ticketId,
        userId,
        selections: verifiedSelections,
        totalOdds,
        stakeFcfa: parsedStake,
        potentialWinFcfa: potentialWin,
        payoutFcfa: 0,
        status: 'VALIDE',
        createdAt: now,
        settledAt: null,
      },
      user: sanitizeUserRow(freshUser),
    });
  }
);

// === ADMINISTRATION & BOOTSTRAP SÉCURISÉ ===

footballAndAdminRouter.post(
  '/admin/bootstrap',
  requireAuth,
  (req: AuthedRequest, res) => {
    const userId = String(req.authUser!.id);
    const { passcode } = req.body ?? {};
    const clean = String(passcode ?? '');

    if (process.env.ADMIN_PASSCODE?.trim()) {
      res.status(403).json({
        error: 'Un mot de passe administrateur serveur (ADMIN_PASSCODE) est déjà configuré.',
      });
      return;
    }
    if (clean.length < 8) {
      res.status(400).json({
        error: 'Le code administrateur initial doit contenir au moins 8 caractères.',
      });
      return;
    }

    const cfgRow = db
      .prepare('SELECT admin_passcode_hash FROM admin_config WHERE id = 1')
      .get() as { admin_passcode_hash: string } | undefined;

    if (cfgRow?.admin_passcode_hash) {
      res.status(409).json({
        error: 'Le compte administrateur initial a déjà été configuré.',
      });
      return;
    }

    runAtomic(() => {
      const fresh = db
        .prepare('SELECT admin_passcode_hash FROM admin_config WHERE id = 1')
        .get() as { admin_passcode_hash: string };
      if (fresh.admin_passcode_hash) {
        throw new Error('Déjà configuré.');
      }
      db.prepare('UPDATE admin_config SET admin_passcode_hash = ? WHERE id = 1').run(
        hashPassword(clean)
      );
      db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(userId);
    });

    writeAuditLog({
      actorUserId: userId,
      action: 'ADMIN_BOOTSTRAP_CLAIMED',
      targetType: 'admin_config',
      targetId: '1',
      ipAddress: req.ip,
    });

    const freshUser = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(userId) as Record<string, unknown>;
    res.json({ ok: true, user: sanitizeUserRow(freshUser) });
  }
);

footballAndAdminRouter.post(
  '/admin/authenticate',
  requireAuth,
  (req: AuthedRequest, res) => {
    const userId = String(req.authUser!.id);
    const passcode = String(req.body?.passcode ?? '');
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();

    let verified = false;
    if (envPasscode) {
      const a = Buffer.from(passcode);
      const b = Buffer.from(envPasscode);
      verified = a.length === b.length && crypto.timingSafeEqual(a, b);
    } else {
      const cfgRow = db
        .prepare('SELECT admin_passcode_hash FROM admin_config WHERE id = 1')
        .get() as { admin_passcode_hash: string } | undefined;
      if (cfgRow?.admin_passcode_hash) {
        verified = verifyPassword(passcode, cfgRow.admin_passcode_hash);
      }
    }

    if (!verified) {
      res.status(401).json({ error: 'Code administrateur invalide.' });
      return;
    }

    db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(userId);
    writeAuditLog({
      actorUserId: userId,
      action: 'ADMIN_LOGIN',
      targetType: 'user',
      targetId: userId,
      ipAddress: req.ip,
    });

    const freshUser = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(userId) as Record<string, unknown>;
    res.json({ ok: true, user: sanitizeUserRow(freshUser) });
  }
);

footballAndAdminRouter.get(
  '/admin/dashboard',
  requireAdmin,
  (_req, res) => {
    const config = getFinancialConfig();
    const users = db
      .prepare('SELECT * FROM users ORDER BY created_at DESC LIMIT 200')
      .all() as Record<string, unknown>[];
    const deposits = db
      .prepare(
        `SELECT d.*, u.username FROM deposits d JOIN users u ON u.id = d.user_id
         ORDER BY d.created_at DESC LIMIT 150`
      )
      .all() as Record<string, unknown>[];
    const withdrawals = db
      .prepare(
        `SELECT w.*, u.username FROM withdrawals w JOIN users u ON u.id = w.user_id
         ORDER BY w.created_at DESC LIMIT 150`
      )
      .all() as Record<string, unknown>[];
    const games = db
      .prepare(
        `SELECT g.*, hu.username AS host_username FROM game_sessions g
         JOIN users hu ON hu.id = g.host_user_id
         ORDER BY g.created_at DESC LIMIT 100`
      )
      .all() as Record<string, unknown>[];
    const customRiddles = db
      .prepare('SELECT * FROM custom_riddles ORDER BY created_at DESC')
      .all() as Record<string, unknown>[];
    const tickets = db
      .prepare(
        `SELECT t.*, u.username FROM sports_tickets t JOIN users u ON u.id = t.user_id
         ORDER BY t.created_at DESC LIMIT 100`
      )
      .all() as Record<string, unknown>[];
    const claims = db
      .prepare(
        `SELECT c.*, u.username FROM claims c JOIN users u ON u.id = c.user_id
         ORDER BY c.created_at DESC LIMIT 100`
      )
      .all() as Record<string, unknown>[];
    const operators = db
      .prepare('SELECT * FROM operators ORDER BY name')
      .all() as Record<string, unknown>[];
    const auditLogs = db
      .prepare(
        `SELECT a.*, u.username AS actor_username FROM audit_logs a
         LEFT JOIN users u ON u.id = a.actor_user_id
         ORDER BY a.created_at DESC LIMIT 150`
      )
      .all() as Record<string, unknown>[];

    const statsRow = db
      .prepare(
        `SELECT
          (SELECT COALESCE(SUM(amount_fcfa), 0) FROM deposits WHERE status = 'CONFIRME') AS total_deposits,
          (SELECT COALESCE(SUM(amount_fcfa), 0) FROM withdrawals WHERE status = 'RETRAIT_EFFECTUE') AS total_withdrawals,
          (SELECT COALESCE(SUM(available_fcfa), 0) FROM users) AS total_user_available,
          (SELECT COALESCE(SUM(locked_fcfa), 0) FROM users) AS total_user_locked,
          (SELECT COUNT(*) FROM withdrawals WHERE status IN ('EN_ATTENTE', 'EN_COURS_VERIFICATION', 'VALIDE')) AS pending_withdrawals,
          (SELECT COUNT(*) FROM deposits WHERE status IN ('EN_ATTENTE', 'EN_ATTENTE_VALIDATION')) AS pending_deposits`
      )
      .get() as Record<string, unknown>;

    res.json({
      config,
      stats: {
        totalDepositsFcfa: Number(statsRow.total_deposits),
        totalWithdrawalsFcfa: Number(statsRow.total_withdrawals),
        totalUserAvailableFcfa: Number(statsRow.total_user_available),
        totalUserLockedFcfa: Number(statsRow.total_user_locked),
        pendingWithdrawals: Number(statsRow.pending_withdrawals),
        pendingDeposits: Number(statsRow.pending_deposits),
      },
      users: users.map(sanitizeUserRow),
      deposits: deposits.map((d) => ({
        id: String(d.id),
        userId: String(d.user_id),
        username: String(d.username),
        operator: String(d.operator),
        amountFcfa: Number(d.amount_fcfa),
        phoneNumber: String(d.phone_number),
        reference: String(d.reference),
        providerTxId: d.provider_tx_id ? String(d.provider_tx_id) : null,
        userTxRef: d.user_tx_ref ? String(d.user_tx_ref) : null,
        proofNote: d.proof_note ? String(d.proof_note) : null,
        proofImageData: d.proof_image_data ? String(d.proof_image_data) : null,
        status: String(d.status),
        adminNote: d.admin_note ? String(d.admin_note) : null,
        submittedByUserAt: d.submitted_by_user_at ? String(d.submitted_by_user_at) : null,
        createdAt: String(d.created_at),
      })),
      withdrawals: withdrawals.map((w) => ({
        id: String(w.id),
        userId: String(w.user_id),
        username: String(w.username),
        operator: String(w.operator),
        firstName: String(w.first_name),
        lastName: String(w.last_name),
        phoneNumber: String(w.phone_number),
        email: String(w.email),
        amountFcfa: Number(w.amount_fcfa),
        reference: String(w.reference),
        providerTxId: w.provider_tx_id ? String(w.provider_tx_id) : null,
        rejectionReason: w.rejection_reason ? String(w.rejection_reason) : null,
        status: String(w.status),
        createdAt: String(w.created_at),
      })),
      games: games.map((g) => ({
        id: String(g.id),
        mode: String(g.mode),
        category: String(g.category),
        difficulty: String(g.difficulty),
        stakeFcfa: Number(g.stake_fcfa),
        payoutFcfa: Number(g.payout_fcfa),
        hostUsername: String(g.host_username),
        status: String(g.status),
        createdAt: String(g.created_at),
      })),
      customRiddles: customRiddles.map((r) => ({
        id: String(r.id),
        phonetic: String(r.phonetic),
        answer: String(r.answer),
        language: String(r.language),
        difficulty: String(r.difficulty),
        meaning: String(r.meaning),
        enabled: Boolean(r.enabled),
      })),
      competitions: listCompetitions(),
      matches: listMatchesFromDb(),
      tickets: tickets.map((t) => ({
        id: String(t.id),
        userId: String(t.user_id),
        username: String(t.username),
        selections: JSON.parse(String(t.selections_json)),
        totalOdds: Number(t.total_odds),
        stakeFcfa: Number(t.stake_fcfa),
        potentialWinFcfa: Number(t.potential_win_fcfa),
        payoutFcfa: Number(t.payout_fcfa),
        status: String(t.status),
        createdAt: String(t.created_at),
      })),
      claims: claims.map((c) => ({
        id: String(c.id),
        userId: String(c.user_id),
        username: String(c.username),
        subject: String(c.subject),
        reference: String(c.reference),
        message: String(c.message),
        status: String(c.status),
        adminResponse: c.admin_response ? String(c.admin_response) : null,
        createdAt: String(c.created_at),
      })),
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
      auditLogs: auditLogs.map((a) => ({
        id: String(a.id),
        actorUserId: String(a.actor_user_id),
        actorUsername: a.actor_username ? String(a.actor_username) : 'Système',
        action: String(a.action),
        targetType: String(a.target_type),
        targetId: String(a.target_id),
        detailsJson: String(a.details_json),
        ipAddress: String(a.ip_address),
        createdAt: String(a.created_at),
      })),
    });
  }
);

footballAndAdminRouter.patch(
  '/admin/config',
  requireAdmin,
  (req: AuthedRequest, res) => {
    const b = req.body ?? {};
    db.prepare(
      `UPDATE admin_config SET
        min_bet_fcfa = COALESCE(?, min_bet_fcfa),
        min_deposit_fcfa = COALESCE(?, min_deposit_fcfa),
        min_withdrawal_fcfa = COALESCE(?, min_withdrawal_fcfa),
        max_withdrawal_fcfa = COALESCE(?, max_withdrawal_fcfa),
        daily_win_cap_fcfa = COALESCE(?, daily_win_cap_fcfa),
        assistance_fee_fcfa = COALESCE(?, assistance_fee_fcfa),
        min_age = COALESCE(?, min_age),
        regulatory_entity = COALESCE(?, regulatory_entity),
        regulatory_license = COALESCE(?, regulatory_license),
        regulatory_authority = COALESCE(?, regulatory_authority),
        apk_download_url = COALESCE(?, apk_download_url),
        casino_authorized = COALESCE(?, casino_authorized),
        updated_at = ?
      WHERE id = 1`
    ).run(
      b.minBetFcfa !== undefined ? Math.max(10, Number(b.minBetFcfa)) : null,
      b.minDepositFcfa !== undefined ? Math.max(50, Number(b.minDepositFcfa)) : null,
      b.minWithdrawalFcfa !== undefined ? Math.max(500, Number(b.minWithdrawalFcfa)) : null,
      b.maxWithdrawalFcfa !== undefined ? Math.max(5000, Number(b.maxWithdrawalFcfa)) : null,
      b.dailyWinCapFcfa !== undefined ? Math.max(10000, Number(b.dailyWinCapFcfa)) : null,
      b.assistanceFeeFcfa !== undefined ? Math.max(0, Number(b.assistanceFeeFcfa)) : null,
      b.minAge !== undefined ? Math.max(18, Number(b.minAge)) : null,
      b.regulatoryEntity !== undefined ? String(b.regulatoryEntity).trim() : null,
      b.regulatoryLicense !== undefined ? String(b.regulatoryLicense).trim() : null,
      b.regulatoryAuthority !== undefined ? String(b.regulatoryAuthority).trim() : null,
      b.apkDownloadUrl !== undefined ? String(b.apkDownloadUrl).trim() : null,
      b.casinoAuthorized !== undefined ? (b.casinoAuthorized ? 1 : 0) : null,
      new Date().toISOString()
    );

    writeAuditLog({
      actorUserId: String(req.authUser!.id),
      action: 'ADMIN_CONFIG_UPDATED',
      targetType: 'admin_config',
      targetId: '1',
      details: b,
      ipAddress: req.ip,
    });

    res.json({ config: getFinancialConfig() });
  }
);

footballAndAdminRouter.patch(
  '/admin/operators/:id',
  requireAdmin,
  (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const { enabled, ussdCode, depositInstructions } = req.body ?? {};
    db.prepare(
      `UPDATE operators SET
        enabled = COALESCE(?, enabled),
        ussd_code = COALESCE(?, ussd_code),
        deposit_instructions = COALESCE(?, deposit_instructions),
        updated_at = ?
      WHERE id = ?`
    ).run(
      enabled !== undefined ? (enabled ? 1 : 0) : null,
      ussdCode !== undefined ? String(ussdCode) : null,
      depositInstructions !== undefined ? String(depositInstructions) : null,
      new Date().toISOString(),
      id
    );
    writeAuditLog({
      actorUserId: String(req.authUser!.id),
      action: 'OPERATOR_UPDATED',
      targetType: 'operator',
      targetId: id,
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  }
);

footballAndAdminRouter.post(
  '/admin/users/:id/kyc',
  requireAdmin,
  (req: AuthedRequest, res) => {
    const targetId = String(req.params.id);
    const status = req.body?.status === 'VERIFIE' ? 'VERIFIE' : 'REJETE';
    db.prepare('UPDATE users SET kyc_status = ? WHERE id = ?').run(status, targetId);
    writeAuditLog({
      actorUserId: String(req.authUser!.id),
      action: 'KYC_DECISION',
      targetType: 'user',
      targetId,
      details: { status },
      ipAddress: req.ip,
    });
    res.json({ ok: true, status });
  }
);

footballAndAdminRouter.post(
  '/admin/users/:id/flag',
  requireAdmin,
  (req: AuthedRequest, res) => {
    const targetId = String(req.params.id);
    const flagged = Boolean(req.body?.flagged);
    const reason = String(req.body?.reason ?? '');
    db.prepare('UPDATE users SET flagged_suspicious = ?, flag_reason = ? WHERE id = ?').run(
      flagged ? 1 : 0,
      flagged ? reason || 'Signalement administrateur' : null,
      targetId
    );
    writeAuditLog({
      actorUserId: String(req.authUser!.id),
      action: 'USER_SUSPICIOUS_FLAG',
      targetType: 'user',
      targetId,
      details: { flagged, reason },
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  }
);

footballAndAdminRouter.post(
  '/admin/users/:id/suspend',
  requireAdmin,
  (req: AuthedRequest, res) => {
    const targetId = String(req.params.id);
    if (targetId === String(req.authUser!.id)) {
      res.status(400).json({ error: 'Vous ne pouvez pas suspendre votre propre compte.' });
      return;
    }
    const suspended = Boolean(req.body?.suspended);
    const reason = String(req.body?.reason ?? '').trim() || 'Suspension administrative';
    db.prepare('UPDATE users SET suspended = ?, suspended_reason = ? WHERE id = ?').run(
      suspended ? 1 : 0,
      suspended ? reason : null,
      targetId
    );
    if (suspended) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
    }
    writeAuditLog({
      actorUserId: String(req.authUser!.id),
      action: suspended ? 'USER_SUSPENDED' : 'USER_UNSUSPENDED',
      targetType: 'user',
      targetId,
      details: { suspended, reason },
      ipAddress: req.ip,
    });
    res.json({ ok: true, suspended });
  }
);

footballAndAdminRouter.post(
  '/admin/deposits/:id/reconcile',
  requireAdmin,
  (req: AuthedRequest, res) => {
    const depositId = String(req.params.id);
    const { action, providerTxId, adminNote } = req.body ?? {};
    const adminId = String(req.authUser!.id);

    if (action === 'CONFIRM' && !String(providerTxId ?? '').trim()) {
      res.status(400).json({
        error: 'La référence de transaction opérateur réelle est obligatoire pour confirmer un dépôt.',
      });
      return;
    }

    try {
      runAtomic(() => {
        const dep = db
          .prepare('SELECT * FROM deposits WHERE id = ?')
          .get(depositId) as Record<string, unknown> | undefined;
        if (
          !dep ||
          (dep.status !== 'EN_ATTENTE' && dep.status !== 'EN_ATTENTE_VALIDATION')
        ) {
          throw new Error('Dépôt introuvable ou déjà traité.');
        }

        const userId = String(dep.user_id);
        const amount = Number(dep.amount_fcfa);
        const now = new Date().toISOString();
        const cleanNote = String(adminNote ?? '').trim() || null;

        if (action === 'CONFIRM') {
          applyLedgerMovement({
            userId,
            type: 'DEPOSIT',
            ledgerAmountFcfa: amount,
            availableDelta: amount,
            lockedDelta: 0,
            reference: String(dep.reference),
            metadata: { reconciledBy: adminId, providerTxId: String(providerTxId).trim() },
          });
          db.prepare(
            "UPDATE deposits SET status = 'CONFIRME', provider_tx_id = ?, admin_note = ?, confirmed_at = ? WHERE id = ?"
          ).run(String(providerTxId).trim(), cleanNote, now, depositId);
          pushRealtimeEvent(userId, 'wallet:updated', { type: 'DEPOSIT', reference: dep.reference, status: 'CONFIRME' });
        } else {
          db.prepare(
            "UPDATE deposits SET status = 'ECHOUE', admin_note = ? WHERE id = ?"
          ).run(cleanNote || 'Paiement non retrouvé ou refusé', depositId);
          pushRealtimeEvent(userId, 'wallet:updated', { type: 'DEPOSIT', reference: dep.reference, status: 'ECHOUE' });
        }

        writeAuditLog({
          actorUserId: adminId,
          action: `DEPOSIT_${action === 'CONFIRM' ? 'CONFIRMED' : 'FAILED'}`,
          targetType: 'deposit',
          targetId: depositId,
          details: { providerTxId, adminNote: cleanNote },
          ipAddress: req.ip,
        });
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur.' });
      return;
    }

    res.json({ ok: true });
  }
);

footballAndAdminRouter.post(
  '/admin/withdrawals/:id/status',
  requireAdmin,
  (req: AuthedRequest, res) => {
    const withdrawalId = String(req.params.id);
    const { status, providerTxId, rejectionReason } = req.body ?? {};
    const adminId = String(req.authUser!.id);

    if (
      status === 'RETRAIT_EFFECTUE' &&
      !String(providerTxId ?? '').trim()
    ) {
      res.status(400).json({
        error:
          'Une référence de paiement opérateur confirmée est obligatoire avant de passer un retrait en RETRAIT EFFECTUÉ.',
      });
      return;
    }

    if (
      (status === 'REFUSE' || status === 'REJETE') &&
      !String(rejectionReason ?? '').trim()
    ) {
      res.status(400).json({
        error: 'Le motif de refus est obligatoire pour refuser une demande de retrait.',
      });
      return;
    }

    try {
      runAtomic(() => {
        const wdr = db
          .prepare('SELECT * FROM withdrawals WHERE id = ?')
          .get(withdrawalId) as Record<string, unknown> | undefined;
        if (
          !wdr ||
          wdr.status === 'RETRAIT_EFFECTUE' ||
          wdr.status === 'REJETE' ||
          wdr.status === 'REFUSE'
        ) {
          throw new Error('Demande de retrait introuvable ou déjà clôturée.');
        }

        const userId = String(wdr.user_id);
        const amount = Number(wdr.amount_fcfa);
        const now = new Date().toISOString();

        if (status === 'EN_COURS_VERIFICATION' || status === 'VALIDE') {
          db.prepare(
            'UPDATE withdrawals SET status = ?, validated_at = ? WHERE id = ?'
          ).run(String(status), now, withdrawalId);
        } else if (status === 'RETRAIT_EFFECTUE') {
          applyLedgerMovement({
            userId,
            type: 'WITHDRAWAL_PAID',
            ledgerAmountFcfa: amount,
            availableDelta: 0,
            lockedDelta: -amount,
            reference: String(wdr.reference),
            metadata: { providerTxId: String(providerTxId).trim(), confirmedBy: adminId },
          });
          db.prepare(
            "UPDATE withdrawals SET status = 'RETRAIT_EFFECTUE', provider_tx_id = ?, completed_at = ? WHERE id = ?"
          ).run(String(providerTxId).trim(), now, withdrawalId);
          db.prepare(
            'UPDATE users SET total_withdrawn_fcfa = total_withdrawn_fcfa + ? WHERE id = ?'
          ).run(amount, userId);
        } else if (status === 'REFUSE' || status === 'REJETE') {
          const cleanReason = String(rejectionReason).trim();
          applyLedgerMovement({
            userId,
            type: 'WITHDRAWAL_REFUND',
            ledgerAmountFcfa: amount,
            availableDelta: amount,
            lockedDelta: -amount,
            reference: String(wdr.reference),
            metadata: { rejectionReason: cleanReason },
          });
          db.prepare(
            'UPDATE withdrawals SET status = ?, rejection_reason = ? WHERE id = ?'
          ).run(String(status), cleanReason, withdrawalId);
        } else {
          throw new Error('Statut cible invalide.');
        }

        writeAuditLog({
          actorUserId: adminId,
          action: `WITHDRAWAL_${String(status)}`,
          targetType: 'withdrawal',
          targetId: withdrawalId,
          details: { providerTxId, rejectionReason },
          ipAddress: req.ip,
        });
        pushRealtimeEvent(userId, 'withdrawal:updated', {
          reference: wdr.reference,
          status,
        });
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur.' });
      return;
    }

    res.json({ ok: true });
  }
);

footballAndAdminRouter.post(
  '/admin/riddles',
  requireAdmin,
  (req: AuthedRequest, res) => {
    const { phonetic, answer, language, difficulty, meaning } = req.body ?? {};
    if (!phonetic || !answer || !language || !difficulty) {
      res.status(400).json({ error: 'Tous les champs de l’énigme sont requis.' });
      return;
    }
    const id = `ADM-${Date.now().toString(36).toUpperCase()}`;
    db.prepare(
      `INSERT INTO custom_riddles (id, phonetic, answer, language, difficulty, meaning, enabled, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
    ).run(
      id,
      String(phonetic).trim(),
      String(answer).trim(),
      String(language),
      String(difficulty),
      String(meaning ?? '').trim(),
      new Date().toISOString()
    );
    writeAuditLog({
      actorUserId: String(req.authUser!.id),
      action: 'RIDDLE_ADDED',
      targetType: 'custom_riddle',
      targetId: id,
      ipAddress: req.ip,
    });
    res.status(201).json({ id });
  }
);

footballAndAdminRouter.delete(
  '/admin/riddles/:id',
  requireAdmin,
  (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    db.prepare('DELETE FROM custom_riddles WHERE id = ?').run(id);
    writeAuditLog({
      actorUserId: String(req.authUser!.id),
      action: 'RIDDLE_DELETED',
      targetType: 'custom_riddle',
      targetId: id,
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  }
);

footballAndAdminRouter.patch(
  '/admin/competitions/:id',
  requireAdmin,
  (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const enabled = Boolean(req.body?.enabled);
    db.prepare('UPDATE football_competitions SET enabled = ? WHERE id = ?').run(
      enabled ? 1 : 0,
      id
    );
    res.json({ ok: true });
  }
);

footballAndAdminRouter.post(
  '/admin/matches',
  requireAdmin,
  (req: AuthedRequest, res) => {
    const {
      competitionId,
      homeTeam,
      awayTeam,
      kickoffAt,
      homeLogoUrl,
      awayLogoUrl,
      sportType,
      edition,
      matchMode,
      players = [],
      playerProfiles = [],
      explicitOdds = {},
      customMarkets = [],
    } = req.body ?? {};
    if (!competitionId || !homeTeam || !awayTeam || !kickoffAt) {
      res.status(400).json({ error: 'Compétition, équipes et date requis.' });
      return;
    }
    const comp = db
      .prepare('SELECT name, sport_type, edition, match_mode FROM football_competitions WHERE id = ?')
      .get(String(competitionId)) as
      | { name: string; sport_type: string; edition: string; match_mode: string }
      | undefined;
    if (!comp) {
      res.status(404).json({ error: 'Compétition introuvable.' });
      return;
    }

    const matchId = `MCH-${Date.now().toString(36).toUpperCase()}`;
    const cleanPlayers = Array.isArray(players)
      ? players.map(String).filter(Boolean)
      : String(players)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);

    const cleanProfiles: PlayerProfile[] = Array.isArray(playerProfiles)
      ? playerProfiles
          .filter((p) => p && typeof p.name === 'string' && p.name.trim())
          .map((p) => ({
            name: String(p.name).trim(),
            club: String(p.club ?? '').trim() || String(homeTeam).trim(),
            position: String(p.position ?? '').trim() || 'Attaquant',
            photoUrl: p.photoUrl ? String(p.photoUrl).trim() : null,
            statsLabel: String(p.statsLabel ?? '').trim() || 'Officiel',
          }))
      : [];

    const mergedPlayers =
      cleanPlayers.length > 0
        ? cleanPlayers
        : cleanProfiles.map((p) => p.name);

    const { markets, marketReasons } = buildAdminMatchMarkets({
      matchId,
      homeTeam: String(homeTeam).trim(),
      awayTeam: String(awayTeam).trim(),
      competitionName: comp.name,
      kickoffAt: String(kickoffAt),
      players: mergedPlayers,
      explicitOdds,
      customMarkets,
    });

    const nowIso = new Date().toISOString();

    db.prepare(
      `INSERT INTO football_matches (
        id, competition_id, competition_name, sport_type, edition, match_mode,
        home_team, away_team, home_logo_url, away_logo_url,
        kickoff_at, status, players_json, player_profiles_json,
        markets_json, market_reasons_json, odds_updated_at, odds_provider
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SCHEDULED', ?, ?, ?, ?, ?, ?)`
    ).run(
      matchId,
      String(competitionId),
      comp.name,
      String(sportType || comp.sport_type || 'FOOTBALL'),
      String(edition || comp.edition || ''),
      String(matchMode || comp.match_mode || ''),
      String(homeTeam).trim(),
      String(awayTeam).trim(),
      homeLogoUrl ? String(homeLogoUrl).trim() : null,
      awayLogoUrl ? String(awayLogoUrl).trim() : null,
      String(kickoffAt),
      JSON.stringify(mergedPlayers),
      JSON.stringify(cleanProfiles),
      JSON.stringify(markets),
      JSON.stringify(marketReasons),
      markets.length > 0 ? nowIso : null,
      markets.length > 0 ? 'Administration INDUFUKU' : null
    );

    writeAuditLog({
      actorUserId: String(req.authUser!.id),
      action: 'MATCH_CREATED',
      targetType: 'football_match',
      targetId: matchId,
      details: { marketsCount: markets.length },
      ipAddress: req.ip,
    });
    res.status(201).json({ id: matchId, marketsCount: markets.length });
  }
);

footballAndAdminRouter.post(
  '/admin/matches/:id/result',
  requireAdmin,
  async (req: AuthedRequest, res) => {
    const matchId = String(req.params.id);
    const {
      status,
      homeScore,
      awayScore,
      halfTimeHome,
      halfTimeAway,
      totalCorners,
      homeCorners,
      awayCorners,
      firstCornerTeam,
      yellowCards,
      redCards,
      scorers,
    } = req.body ?? {};

    db.prepare(
      `UPDATE football_matches SET
        status = ?, home_score = ?, away_score = ?,
        half_time_home = ?, half_time_away = ?,
        total_corners = ?, home_corners = ?, away_corners = ?,
        first_corner_team = ?, yellow_cards = ?, red_cards = ?,
        scorers_json = ?, settled_at = ?
      WHERE id = ?`
    ).run(
      String(status ?? 'FINISHED'),
      homeScore !== undefined && homeScore !== '' ? Number(homeScore) : null,
      awayScore !== undefined && awayScore !== '' ? Number(awayScore) : null,
      halfTimeHome !== undefined && halfTimeHome !== '' ? Number(halfTimeHome) : null,
      halfTimeAway !== undefined && halfTimeAway !== '' ? Number(halfTimeAway) : null,
      totalCorners !== undefined && totalCorners !== '' ? Number(totalCorners) : null,
      homeCorners !== undefined && homeCorners !== '' ? Number(homeCorners) : null,
      awayCorners !== undefined && awayCorners !== '' ? Number(awayCorners) : null,
      firstCornerTeam ? String(firstCornerTeam) : null,
      yellowCards !== undefined && yellowCards !== '' ? Number(yellowCards) : null,
      redCards !== undefined && redCards !== '' ? Number(redCards) : null,
      JSON.stringify(
        Array.isArray(scorers)
          ? scorers
          : String(scorers ?? '')
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
      ),
      new Date().toISOString(),
      matchId
    );

    const settledTickets = await settleMatchesFromOfficialResults(
      String(req.authUser!.id)
    );
    writeAuditLog({
      actorUserId: String(req.authUser!.id),
      action: 'MATCH_OFFICIAL_RESULT_SAVED',
      targetType: 'football_match',
      targetId: matchId,
      details: { status, settledTickets },
      ipAddress: req.ip,
    });
    res.json({ ok: true, settledTickets });
  }
);

footballAndAdminRouter.post(
  '/admin/claims/:id/respond',
  requireAdmin,
  (req: AuthedRequest, res) => {
    const claimId = String(req.params.id);
    const { status, adminResponse } = req.body ?? {};
    const now = new Date().toISOString();
    db.prepare(
      `UPDATE claims SET status = ?, admin_response = ?, resolved_at = ? WHERE id = ?`
    ).run(
      String(status ?? 'RESOLUE'),
      String(adminResponse ?? '').trim(),
      status === 'RESOLUE' ? now : null,
      claimId
    );
    writeAuditLog({
      actorUserId: String(req.authUser!.id),
      action: 'CLAIM_UPDATED',
      targetType: 'claim',
      targetId: claimId,
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  }
);

footballAndAdminRouter.post('/virtual/tick', async (_req, res) => {
  try {
    const result = await tickAutonomousVirtualEngine();
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur tick virtuel.' });
  }
});

