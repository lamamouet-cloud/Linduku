import { db } from '../db.ts';
import { getUserDailyTotals } from '../security.ts';

export interface ServerFinancialConfig {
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
  casinoAuthorized: boolean;
}

export function getFinancialConfig(): ServerFinancialConfig {
  const row = db
    .prepare('SELECT * FROM admin_config WHERE id = 1')
    .get() as Record<string, unknown>;

  return {
    minBetFcfa: Number(row?.min_bet_fcfa ?? 50),
    minDepositFcfa: Number(row?.min_deposit_fcfa ?? 150),
    minWithdrawalFcfa: Number(row?.min_withdrawal_fcfa ?? 5000),
    maxWithdrawalFcfa: Number(row?.max_withdrawal_fcfa ?? 300000),
    dailyWinCapFcfa: Number(row?.daily_win_cap_fcfa ?? 600000),
    assistanceFeeFcfa: Number(row?.assistance_fee_fcfa ?? 200),
    minAge: Number(row?.min_age ?? 18),
    regulatoryEntity: String(row?.regulatory_entity ?? 'INDUFUKU Gaming SARL'),
    regulatoryLicense: String(row?.regulatory_license ?? ''),
    regulatoryAuthority: String(
      row?.regulatory_authority ?? 'Autorité Nationale de Régulation des Jeux'
    ),
    apkDownloadUrl: String(row?.apk_download_url ?? ''),
    casinoAuthorized: Boolean(row?.casino_authorized),
  };
}

/**
 * Applique un mouvement comptable atomique sur le portefeuille FCFA
 * et enregistre systématiquement une écriture immuable dans ledger_entries.
 * Doit être appelé à l'intérieur d'un bloc runAtomic().
 */
export function applyLedgerMovement(params: {
  userId: string;
  type:
    | 'DEPOSIT'
    | 'BET_LOCK'
    | 'BET_WIN'
    | 'BET_LOSS'
    | 'BET_REFUND'
    | 'WITHDRAWAL_LOCK'
    | 'WITHDRAWAL_PAID'
    | 'WITHDRAWAL_REFUND'
    | 'ASSISTANCE_FEE'
    | 'SPORTS_BET_LOCK'
    | 'SPORTS_BET_WIN'
    | 'SPORTS_BET_LOSS'
    | 'SPORTS_BET_REFUND';
  ledgerAmountFcfa: number;
  availableDelta: number;
  lockedDelta: number;
  reference: string;
  metadata?: Record<string, unknown>;
}): { availableAfter: number; lockedAfter: number } {
  const user = db
    .prepare('SELECT available_fcfa, locked_fcfa FROM users WHERE id = ?')
    .get(params.userId) as
    | { available_fcfa: number; locked_fcfa: number }
    | undefined;

  if (!user) {
    throw new Error('Compte joueur introuvable.');
  }

  const nextAvailable = user.available_fcfa + params.availableDelta;
  const nextLocked = user.locked_fcfa + params.lockedDelta;

  if (nextAvailable < 0) {
    throw new Error('Solde disponible insuffisant pour cette opération.');
  }
  if (nextLocked < 0) {
    throw new Error('Incohérence de solde bloqué détectée.');
  }

  db.prepare(
    'UPDATE users SET available_fcfa = ?, locked_fcfa = ? WHERE id = ?'
  ).run(nextAvailable, nextLocked, params.userId);

  const entryId = `led-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  db.prepare(
    `INSERT INTO ledger_entries (
      id, user_id, type, amount_fcfa, balance_before, balance_after,
      locked_before, locked_after, reference, metadata_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    entryId,
    params.userId,
    params.type,
    params.ledgerAmountFcfa,
    user.available_fcfa,
    nextAvailable,
    user.locked_fcfa,
    nextLocked,
    params.reference,
    JSON.stringify(params.metadata ?? {}),
    new Date().toISOString()
  );

  return {
    availableAfter: nextAvailable,
    lockedAfter: nextLocked,
  };
}

/**
 * Calcule le gain effectif en respectant le plafond de gains journaliers configuré.
 */
export function computeCappedWin(userId: string, rawNetProfitFcfa: number): {
  cappedProfit: number;
  wasCapped: boolean;
} {
  const cfg = getFinancialConfig();
  const { winsToday } = getUserDailyTotals(userId);
  const remainingCap = Math.max(0, cfg.dailyWinCapFcfa - winsToday);
  if (rawNetProfitFcfa > remainingCap) {
    return { cappedProfit: remainingCap, wasCapped: true };
  }
  return { cappedProfit: rawNetProfitFcfa, wasCapped: false };
}
