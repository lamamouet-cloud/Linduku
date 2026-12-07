import crypto from 'node:crypto';
import { Router } from 'express';
import type { MobileMoneyProvider } from '../../src/types/game.ts';
import { db, runAtomic, writeAuditLog } from '../db.ts';
import {
  type AuthedRequest,
  calculateAgeYears,
  checkAndFlagSuspicious,
  getUserDailyTotals,
  requireAuth,
  sanitizeUserRow,
} from '../security.ts';
import {
  dispatchOperatorPayout,
  initiateOperatorDeposit,
  verifyWebhookSignature,
} from '../services/payments.ts';
import { applyLedgerMovement, getFinancialConfig } from '../services/wallet.ts';
import { pushRealtimeEvent } from '../ws.ts';

export const financeRouter = Router();

const VALID_OPERATORS: MobileMoneyProvider[] = [
  'Wave',
  'Orange Money',
  'MTN Mobile Money',
  'Moov Money',
];

function assertNotExcluded(user: Record<string, unknown>): string | null {
  if (user.self_excluded_until) {
    const until = new Date(String(user.self_excluded_until));
    if (until.getTime() > Date.now()) {
      return `Compte en auto-exclusion jusqu’au ${until.toLocaleDateString('fr-FR')}.`;
    }
  }
  return null;
}

function formatDepositRow(d: Record<string, unknown>) {
  return {
    id: String(d.id),
    userId: String(d.user_id),
    operator: String(d.operator),
    amountFcfa: Number(d.amount_fcfa),
    phoneNumber: String(d.phone_number),
    reference: String(d.reference),
    providerTxId: d.provider_tx_id ? String(d.provider_tx_id) : null,
    userTxRef: d.user_tx_ref ? String(d.user_tx_ref) : null,
    proofNote: d.proof_note ? String(d.proof_note) : null,
    proofImageData: d.proof_image_data ? String(d.proof_image_data) : null,
    status: String(d.status),
    instructions: String(d.instructions),
    checkoutUrl: d.checkout_url ? String(d.checkout_url) : null,
    adminNote: d.admin_note ? String(d.admin_note) : null,
    createdAt: String(d.created_at),
    submittedByUserAt: d.submitted_by_user_at
      ? String(d.submitted_by_user_at)
      : null,
    confirmedAt: d.confirmed_at ? String(d.confirmed_at) : null,
  };
}

financeRouter.get('/wallet/summary', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const userId = String(user.id);

  const depTotals = db
    .prepare(
      `SELECT
        COALESCE(SUM(CASE WHEN status = 'CONFIRME' THEN amount_fcfa ELSE 0 END), 0) AS total_deposited,
        COALESCE(SUM(CASE WHEN status IN ('EN_ATTENTE', 'EN_ATTENTE_VALIDATION') THEN amount_fcfa ELSE 0 END), 0) AS pending_deposits
       FROM deposits WHERE user_id = ?`
    )
    .get(userId) as { total_deposited: number; pending_deposits: number };

  const wdrTotals = db
    .prepare(
      `SELECT
        COALESCE(SUM(CASE WHEN status = 'RETRAIT_EFFECTUE' THEN amount_fcfa ELSE 0 END), 0) AS total_withdrawn,
        COALESCE(SUM(CASE WHEN status IN ('EN_ATTENTE', 'EN_COURS_VERIFICATION', 'VALIDE') THEN amount_fcfa ELSE 0 END), 0) AS pending_withdrawals
       FROM withdrawals WHERE user_id = ?`
    )
    .get(userId) as { total_withdrawn: number; pending_withdrawals: number };

  res.json({
    availableFcfa: Number(user.available_fcfa ?? 0),
    pendingFcfa: Number(user.locked_fcfa ?? 0) + Number(depTotals.pending_deposits ?? 0),
    lockedFcfa: Number(user.locked_fcfa ?? 0),
    pendingDepositsFcfa: Number(depTotals.pending_deposits ?? 0),
    pendingWithdrawalsFcfa: Number(wdrTotals.pending_withdrawals ?? 0),
    totalDepositedFcfa: Number(depTotals.total_deposited ?? 0),
    totalWithdrawnFcfa: Number(wdrTotals.total_withdrawn ?? user.total_withdrawn_fcfa ?? 0),
    totalWonFcfa: Number(user.total_won_fcfa ?? 0),
    totalLostFcfa: Number(user.total_lost_fcfa ?? 0),
  });
});

financeRouter.get('/wallet/history', requireAuth, (req: AuthedRequest, res) => {
  const userId = String(req.authUser!.id);

  const deposits = db
    .prepare('SELECT * FROM deposits WHERE user_id = ? ORDER BY created_at DESC LIMIT 100')
    .all(userId) as Record<string, unknown>[];

  const withdrawals = db
    .prepare('SELECT * FROM withdrawals WHERE user_id = ? ORDER BY created_at DESC LIMIT 100')
    .all(userId) as Record<string, unknown>[];

  const ledger = db
    .prepare('SELECT * FROM ledger_entries WHERE user_id = ? ORDER BY created_at DESC LIMIT 100')
    .all(userId) as Record<string, unknown>[];

  const games = db
    .prepare(
      `SELECT g.*, hu.username AS host_username, gu.username AS guest_username
       FROM game_sessions g
       LEFT JOIN users hu ON hu.id = g.host_user_id
       LEFT JOIN users gu ON gu.id = g.guest_user_id
       WHERE g.host_user_id = ? OR g.guest_user_id = ?
       ORDER BY g.created_at DESC LIMIT 100`
    )
    .all(userId, userId) as Record<string, unknown>[];

  const tickets = db
    .prepare('SELECT * FROM sports_tickets WHERE user_id = ? ORDER BY created_at DESC LIMIT 100')
    .all(userId) as Record<string, unknown>[];

  res.json({
    deposits: deposits.map(formatDepositRow),
    withdrawals: withdrawals.map((w) => ({
      id: String(w.id),
      userId: String(w.user_id),
      operator: String(w.operator),
      firstName: String(w.first_name),
      lastName: String(w.last_name),
      phoneNumber: String(w.phone_number),
      email: String(w.email),
      amountFcfa: Number(w.amount_fcfa),
      reference: String(w.reference),
      providerTxId: w.provider_tx_id ? String(w.provider_tx_id) : null,
      status: String(w.status),
      rejectionReason: w.rejection_reason ? String(w.rejection_reason) : null,
      createdAt: String(w.created_at),
      validatedAt: w.validated_at ? String(w.validated_at) : null,
      completedAt: w.completed_at ? String(w.completed_at) : null,
    })),
    ledger: ledger.map((l) => ({
      id: String(l.id),
      userId: String(l.user_id),
      type: String(l.type),
      amountFcfa: Number(l.amount_fcfa),
      balanceBefore: Number(l.balance_before),
      balanceAfter: Number(l.balance_after),
      lockedBefore: Number(l.locked_before),
      lockedAfter: Number(l.locked_after),
      reference: String(l.reference),
      metadataJson: String(l.metadata_json),
      createdAt: String(l.created_at),
    })),
    games: games.map((g) => ({
      id: String(g.id),
      mode: String(g.mode),
      category: String(g.category),
      difficulty: String(g.difficulty),
      stage: Number(g.stage),
      stakeFcfa: Number(g.stake_fcfa),
      potentialWinFcfa: Number(g.potential_win_fcfa),
      payoutFcfa: Number(g.payout_fcfa),
      hostUserId: String(g.host_user_id),
      hostUsername: g.host_username ? String(g.host_username) : '',
      guestUserId: g.guest_user_id ? String(g.guest_user_id) : null,
      guestUsername: g.guest_username ? String(g.guest_username) : null,
      hostScore: Number(g.host_score),
      guestScore: Number(g.guest_score),
      winnerUserId: g.winner_user_id ? String(g.winner_user_id) : null,
      status: String(g.status),
      gradeOutOf20: Number(g.grade_out_of_20),
      rank: String(g.rank_title),
      createdAt: String(g.created_at),
      finishedAt: g.finished_at ? String(g.finished_at) : null,
    })),
    tickets: tickets.map((t) => ({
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
});

financeRouter.post(
  '/wallet/deposits',
  requireAuth,
  async (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const userId = String(user.id);
    const exclusionErr = assertNotExcluded(user);
    if (exclusionErr) {
      res.status(403).json({ error: exclusionErr });
      return;
    }

    const { operator, amountFcfa, phoneNumber, idempotencyKey } = req.body ?? {};
    const parsedAmount = Math.floor(Number(amountFcfa));
    const cleanPhone = String(phoneNumber ?? '').trim();
    const idem = String(idempotencyKey ?? '').trim() || crypto.randomUUID();

    if (!VALID_OPERATORS.includes(operator as MobileMoneyProvider)) {
      res.status(400).json({ error: 'Opérateur Mobile Money non reconnu.' });
      return;
    }

    const opRow = db
      .prepare('SELECT enabled, deposit_instructions FROM operators WHERE name = ?')
      .get(operator) as { enabled: number; deposit_instructions: string } | undefined;

    if (!opRow || !opRow.enabled) {
      res.status(403).json({ error: `${operator} est actuellement désactivé.` });
      return;
    }

    const cfg = getFinancialConfig();
    if (!Number.isFinite(parsedAmount) || parsedAmount < cfg.minDepositFcfa) {
      res.status(400).json({
        error: `Le dépôt minimal est de ${cfg.minDepositFcfa.toLocaleString('fr-FR')} FCFA.`,
      });
      return;
    }

    const normalizedDigits = cleanPhone.replace(/\s+/g, '');
    if (operator !== 'Wave') {
      if (!/^\+?\d{8,15}$/.test(normalizedDigits)) {
        res.status(400).json({
          error: 'Numéro Mobile Money invalide (8 à 15 chiffres requis).',
        });
        return;
      }
    } else if (normalizedDigits && !/^\+?\d{8,15}$/.test(normalizedDigits)) {
      res.status(400).json({
        error: 'Numéro Wave invalide (8 à 15 chiffres requis ou laissez vide pour le lien marchand).',
      });
      return;
    }
    const storedPhone = normalizedDigits || 'Paiement Wave';

    // Protection contre les doubles paiements via clé d'idempotence
    const existing = db
      .prepare('SELECT * FROM deposits WHERE idempotency_key = ?')
      .get(idem) as Record<string, unknown> | undefined;
    if (existing) {
      res.json({
        deposit: formatDepositRow(existing),
        message: 'Demande de dépôt déjà enregistrée.',
      });
      return;
    }

    const { depositsToday } = getUserDailyTotals(userId);
    const dailyLimit = Number(user.daily_deposit_limit ?? 500000);
    if (depositsToday + parsedAmount > dailyLimit) {
      res.status(403).json({
        error: `Limite de dépôt journalière atteinte (${dailyLimit.toLocaleString('fr-FR')} FCFA).`,
      });
      return;
    }

    const reference = `DEP-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const appUrl =
      process.env.APP_URL || `${req.protocol}://${req.get('host')}`;

    let providerResult;
    try {
      providerResult = await initiateOperatorDeposit({
        operator: operator as MobileMoneyProvider,
        amountFcfa: parsedAmount,
        phoneNumber: storedPhone,
        reference,
        appUrl,
      });
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : 'Erreur lors de la communication avec l’opérateur.',
      });
      return;
    }

    const depositId = `dep-${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO deposits (
        id, user_id, operator, amount_fcfa, phone_number, reference,
        idempotency_key, provider_tx_id, status, instructions, checkout_url, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'EN_ATTENTE', ?, ?, ?)`
    ).run(
      depositId,
      userId,
      operator,
      parsedAmount,
      storedPhone,
      reference,
      idem,
      providerResult.providerTxId,
      opRow.deposit_instructions,
      providerResult.checkoutUrl,
      now
    );

    checkAndFlagSuspicious(userId);
    writeAuditLog({
      actorUserId: userId,
      action: 'DEPOSIT_INITIATED',
      targetType: 'deposit',
      targetId: depositId,
      details: {
        operator,
        amountFcfa: parsedAmount,
        reference,
        providerMode: providerResult.mode,
      },
      ipAddress: req.ip,
    });

    const createdRow = db
      .prepare('SELECT * FROM deposits WHERE id = ?')
      .get(depositId) as Record<string, unknown>;

    res.status(201).json({
      deposit: formatDepositRow(createdRow),
      providerMode: providerResult.mode,
      message: providerResult.message,
    });
  }
);

financeRouter.get('/wallet/deposits/lookup', requireAuth, (req: AuthedRequest, res) => {
  const userId = String(req.authUser!.id);
  const reference = String(req.query.reference ?? '').trim().toUpperCase();
  if (!reference) {
    res.status(400).json({ error: 'Référence de dépôt requise.' });
    return;
  }
  const row = db
    .prepare('SELECT * FROM deposits WHERE user_id = ? AND UPPER(reference) = ?')
    .get(userId, reference) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Aucune transaction trouvée avec cette référence.' });
    return;
  }
  res.json({ deposit: formatDepositRow(row) });
});

financeRouter.post(
  '/wallet/deposits/:id/submit-proof',
  requireAuth,
  (req: AuthedRequest, res) => {
    const userId = String(req.authUser!.id);
    const depositId = String(req.params.id);
    const { userTxRef, proofNote, proofImageData } = req.body ?? {};

    const dep = db
      .prepare('SELECT * FROM deposits WHERE id = ? AND user_id = ?')
      .get(depositId, userId) as Record<string, unknown> | undefined;

    if (!dep) {
      res.status(404).json({ error: 'Transaction de rechargement introuvable.' });
      return;
    }
    if (dep.status === 'CONFIRME') {
      res.status(409).json({ error: 'Ce dépôt est déjà confirmé et crédité.' });
      return;
    }
    if (dep.status === 'ECHOUE') {
      res.status(409).json({ error: 'Ce dépôt a été refusé. Veuillez initier une nouvelle demande.' });
      return;
    }

    const cleanRef = String(userTxRef ?? '').trim();
    const cleanNote = String(proofNote ?? '').trim().slice(0, 500);
    const cleanImage = proofImageData ? String(proofImageData).trim() : '';

    if (cleanRef.length < 4 && !cleanImage) {
      res.status(400).json({
        error:
          'Veuillez saisir la référence de transaction reçue par SMS/application ou joindre une capture de preuve.',
      });
      return;
    }

    if (cleanImage) {
      const validDataUrl = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(
        cleanImage
      );
      if (!validDataUrl || cleanImage.length > 480000) {
        res.status(400).json({
          error: 'Image de preuve invalide ou trop volumineuse (PNG/JPG/WebP, max 350 Ko).',
        });
        return;
      }
    }

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE deposits SET
        user_tx_ref = ?,
        proof_note = ?,
        proof_image_data = COALESCE(NULLIF(?, ''), proof_image_data),
        status = 'EN_ATTENTE_VALIDATION',
        submitted_by_user_at = ?
      WHERE id = ?`
    ).run(cleanRef || null, cleanNote || null, cleanImage, now, depositId);

    writeAuditLog({
      actorUserId: userId,
      action: 'DEPOSIT_PROOF_SUBMITTED',
      targetType: 'deposit',
      targetId: depositId,
      details: {
        operator: dep.operator,
        reference: dep.reference,
        userTxRef: cleanRef,
        hasProofImage: Boolean(cleanImage),
      },
      ipAddress: req.ip,
    });

    const updated = db
      .prepare('SELECT * FROM deposits WHERE id = ?')
      .get(depositId) as Record<string, unknown>;

    res.json({
      deposit: formatDepositRow(updated),
      message:
        'Preuve de paiement enregistrée. Votre rechargement est en attente de validation réelle avant crédit du portefeuille.',
    });
  }
);

financeRouter.post(
  '/wallet/withdrawals',
  requireAuth,
  async (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const userId = String(user.id);

    const exclusionErr = assertNotExcluded(user);
    if (exclusionErr) {
      res.status(403).json({ error: exclusionErr });
      return;
    }

    const cfg = getFinancialConfig();
    const age = calculateAgeYears(String(user.birth_date ?? ''));
    if (age === null || age < cfg.minAge) {
      res.status(403).json({
        error: `Contrôle d’âge et d’identité requis : veuillez compléter votre profil et vérification KYC (${cfg.minAge} ans minimum) avant de retirer.`,
      });
      return;
    }

    if (String(user.kyc_status) !== 'VERIFIE') {
      res.status(403).json({
        error:
          'Vérification d’identité (KYC) requise : soumettez votre pièce d’identité dans votre Profil et attendez la validation avant tout retrait.',
      });
      return;
    }

    const {
      operator,
      firstName,
      lastName,
      phoneNumber,
      email,
      amountFcfa,
      idempotencyKey,
    } = req.body ?? {};

    if (!VALID_OPERATORS.includes(operator as MobileMoneyProvider)) {
      res.status(400).json({ error: 'Opérateur Mobile Money invalide.' });
      return;
    }

    const cleanFirst = String(firstName ?? '').trim();
    const cleanLast = String(lastName ?? '').trim();
    const cleanPhone = String(phoneNumber ?? '').trim();
    const cleanEmail = String(email ?? '').trim();
    const parsedAmount = Math.floor(Number(amountFcfa));
    const idem = String(idempotencyKey ?? '').trim() || crypto.randomUUID();

    if (!cleanFirst || !cleanLast || !cleanPhone || !cleanEmail) {
      res.status(400).json({
        error:
          'Tous les champs obligatoires (Nom, Prénom, Numéro Mobile Money, Opérateur, E-mail, Montant) doivent être renseignés.',
      });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: 'Adresse e-mail invalide.' });
      return;
    }
    if (!/^\+?\d{8,15}$/.test(cleanPhone.replace(/\s+/g, ''))) {
      res.status(400).json({ error: 'Numéro Mobile Money invalide.' });
      return;
    }

    if (
      !Number.isFinite(parsedAmount) ||
      parsedAmount < cfg.minWithdrawalFcfa ||
      parsedAmount > cfg.maxWithdrawalFcfa
    ) {
      res.status(400).json({
        error: `Le montant doit être compris entre ${cfg.minWithdrawalFcfa.toLocaleString('fr-FR')} FCFA et ${cfg.maxWithdrawalFcfa.toLocaleString('fr-FR')} FCFA.`,
      });
      return;
    }

    // Protection contre les doubles retraits via clé d'idempotence
    const existing = db
      .prepare('SELECT * FROM withdrawals WHERE idempotency_key = ?')
      .get(idem) as Record<string, unknown> | undefined;

    if (existing) {
      res.json({
        withdrawal: {
          id: String(existing.id),
          reference: String(existing.reference),
          status: String(existing.status),
          amountFcfa: Number(existing.amount_fcfa),
        },
        user: sanitizeUserRow(
          db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<
            string,
            unknown
          >
        ),
        confirmationMessage:
          'Votre demande de retrait a bien été enregistrée. Elle est en attente de vérification. Vous serez informé dès sa validation.',
      });
      return;
    }

    const withdrawalId = `wdr-${crypto.randomUUID()}`;
    const reference = `WDR-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const now = new Date().toISOString();

    try {
      runAtomic(() => {
        applyLedgerMovement({
          userId,
          type: 'WITHDRAWAL_LOCK',
          ledgerAmountFcfa: parsedAmount,
          availableDelta: -parsedAmount,
          lockedDelta: parsedAmount,
          reference,
          metadata: { operator, phoneNumber: cleanPhone },
        });

        db.prepare(
          `INSERT INTO withdrawals (
            id, user_id, operator, first_name, last_name, phone_number, email,
            amount_fcfa, reference, idempotency_key, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'EN_ATTENTE', ?)`
        ).run(
          withdrawalId,
          userId,
          operator,
          cleanFirst,
          cleanLast,
          cleanPhone,
          cleanEmail,
          parsedAmount,
          reference,
          idem,
          now
        );
      });
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error ? err.message : 'Solde insuffisant pour ce retrait.',
      });
      return;
    }

    checkAndFlagSuspicious(userId);

    // Envoi au fournisseur réel uniquement si clés serveur configurées (jamais de simulation de succès)
    let dispatchNote = '';
    try {
      const dispatch = await dispatchOperatorPayout({
        operator: operator as MobileMoneyProvider,
        amountFcfa: parsedAmount,
        phoneNumber: cleanPhone,
        reference,
        recipientName: `${cleanFirst} ${cleanLast}`,
      });
      dispatchNote = dispatch.statusMessage;
      if (dispatch.providerTxId) {
        db.prepare('UPDATE withdrawals SET provider_tx_id = ? WHERE id = ?').run(
          dispatch.providerTxId,
          withdrawalId
        );
      }
    } catch (err) {
      dispatchNote =
        err instanceof Error
          ? err.message
          : 'Demande conservée en attente suite à une erreur temporaire opérateur.';
    }

    writeAuditLog({
      actorUserId: userId,
      action: 'WITHDRAWAL_REQUESTED',
      targetType: 'withdrawal',
      targetId: withdrawalId,
      details: { operator, amountFcfa: parsedAmount, reference, dispatchNote },
      ipAddress: req.ip,
    });

    const freshUser = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(userId) as Record<string, unknown>;

    res.status(201).json({
      withdrawal: {
        id: withdrawalId,
        userId,
        operator,
        firstName: cleanFirst,
        lastName: cleanLast,
        phoneNumber: cleanPhone,
        email: cleanEmail,
        amountFcfa: parsedAmount,
        reference,
        providerTxId: null,
        status: 'EN_ATTENTE',
        rejectionReason: null,
        createdAt: now,
        validatedAt: null,
        completedAt: null,
      },
      user: sanitizeUserRow(freshUser),
      dispatchNote,
      confirmationMessage:
        'Votre demande de retrait a bien été enregistrée. Elle est en attente de vérification. Vous serez informé dès sa validation.',
    });
  }
);

/**
 * Webhook signé des opérateurs Mobile Money pour confirmer un dépôt ou un retrait réel.
 */
financeRouter.post('/webhooks/mobile-money/:provider', (req, res) => {
  const provider = String(req.params.provider);
  const sig = req.header('Wave-Signature') || req.header('X-Signature');
  const rawBody =
    (req as typeof req & { rawBody?: string }).rawBody ??
    JSON.stringify(req.body ?? {});

  if (!verifyWebhookSignature(provider, sig, rawBody)) {
    res.status(401).json({ error: 'Signature webhook invalide.' });
    return;
  }

  const { reference, status, providerTxId } = req.body ?? {};
  const cleanRef = String(reference ?? '').trim();
  if (!cleanRef) {
    res.status(400).json({ error: 'Référence requise.' });
    return;
  }

  if (cleanRef.startsWith('DEP-')) {
    runAtomic(() => {
      const dep = db
        .prepare('SELECT * FROM deposits WHERE reference = ?')
        .get(cleanRef) as Record<string, unknown> | undefined;
      if (!dep || (dep.status !== 'EN_ATTENTE' && dep.status !== 'EN_ATTENTE_VALIDATION')) return;

      const userId = String(dep.user_id);
      const amount = Number(dep.amount_fcfa);
      const now = new Date().toISOString();

      if (status === 'SUCCEEDED' || status === 'CONFIRME') {
        applyLedgerMovement({
          userId,
          type: 'DEPOSIT',
          ledgerAmountFcfa: amount,
          availableDelta: amount,
          lockedDelta: 0,
          reference: cleanRef,
          metadata: { provider, providerTxId: providerTxId ?? null },
        });
        db.prepare(
          "UPDATE deposits SET status = 'CONFIRME', provider_tx_id = COALESCE(?, provider_tx_id), confirmed_at = ? WHERE id = ?"
        ).run(providerTxId ? String(providerTxId) : null, now, String(dep.id));
        pushRealtimeEvent(userId, 'wallet:updated', { type: 'DEPOSIT', reference: cleanRef });
      } else if (status === 'FAILED' || status === 'ECHOUE') {
        db.prepare("UPDATE deposits SET status = 'ECHOUE' WHERE id = ?").run(String(dep.id));
      }
    });
  } else if (cleanRef.startsWith('WDR-')) {
    runAtomic(() => {
      const wdr = db
        .prepare('SELECT * FROM withdrawals WHERE reference = ?')
        .get(cleanRef) as Record<string, unknown> | undefined;
      if (
        !wdr ||
        wdr.status === 'RETRAIT_EFFECTUE' ||
        wdr.status === 'REJETE' ||
        wdr.status === 'REFUSE'
      ) {
        return;
      }
      const userId = String(wdr.user_id);
      const amount = Number(wdr.amount_fcfa);
      const now = new Date().toISOString();

      if (status === 'SUCCEEDED' || status === 'RETRAIT_EFFECTUE') {
        applyLedgerMovement({
          userId,
          type: 'WITHDRAWAL_PAID',
          ledgerAmountFcfa: amount,
          availableDelta: 0,
          lockedDelta: -amount,
          reference: cleanRef,
          metadata: { provider, providerTxId: providerTxId ?? null },
        });
        db.prepare(
          "UPDATE withdrawals SET status = 'RETRAIT_EFFECTUE', provider_tx_id = COALESCE(?, provider_tx_id), completed_at = ? WHERE id = ?"
        ).run(providerTxId ? String(providerTxId) : null, now, String(wdr.id));
        db.prepare(
          'UPDATE users SET total_withdrawn_fcfa = total_withdrawn_fcfa + ? WHERE id = ?'
        ).run(amount, userId);
        pushRealtimeEvent(userId, 'withdrawal:updated', {
          reference: cleanRef,
          status: 'RETRAIT_EFFECTUE',
        });
      }
    });
  }

  res.json({ received: true });
});
