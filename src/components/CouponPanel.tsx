import { FormEvent, useState } from 'react';
import { AlertCircle, CheckCircle2, Ticket, Trash2 } from 'lucide-react';
import { ThemeConfig } from '../data/themes';
import {
  FinancialConfig,
  FootballOddsSelection,
  SportsTicket,
  SportsTicketStatus,
  UserAccount,
} from '../types/game';
import { apiRequest } from '../utils/api';
import { formatFcfa } from '../utils/phonetics';

interface CouponPanelProps {
  theme: ThemeConfig;
  user: UserAccount;
  config: FinancialConfig;
  slip: FootballOddsSelection[];
  tickets: SportsTicket[];
  onRemoveSelection: (sel: FootballOddsSelection) => void;
  onUpdateSelection: (updated: FootballOddsSelection) => void;
  onClearSlip: () => void;
  onTicketPlaced: (user: UserAccount, ticket: SportsTicket) => void;
  onOpenRecharge: () => void;
  fullPage?: boolean;
}

export function getTicketStatusBadge(status: SportsTicketStatus): {
  label: string;
  classes: string;
} {
  switch (status) {
    case 'GAGNANT':
      return {
        label: 'Gagné',
        classes: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
      };
    case 'PERDANT':
      return {
        label: 'Perdu',
        classes: 'border-red-500/40 bg-red-500/15 text-red-600 dark:text-red-400',
      };
    case 'VALIDE':
      return {
        label: 'Validé',
        classes: 'border-sky-500/40 bg-sky-500/15 text-sky-600 dark:text-sky-400',
      };
    case 'REMBOURSE':
      return {
        label: 'Remboursé',
        classes: 'border-amber-500/40 bg-amber-500/15 text-amber-600 dark:text-amber-400',
      };
    case 'ANNULE':
      return {
        label: 'Annulé',
        classes: 'border-slate-500/40 bg-slate-500/15 text-slate-600 dark:text-slate-400',
      };
    default:
      return {
        label: 'En attente',
        classes: 'border-orange-500/40 bg-orange-500/15 text-orange-600 dark:text-orange-400',
      };
  }
}

export function CouponPanel({
  theme,
  user,
  config,
  slip,
  tickets,
  onRemoveSelection,
  onUpdateSelection,
  onClearSlip,
  onTicketPlaced,
  onOpenRecharge,
  fullPage = false,
}: CouponPanelProps) {
  const [stakeStr, setStakeStr] = useState(
    String(Math.max(100, config.minBetFcfa))
  );
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const totalOdds =
    slip.length > 0
      ? Math.round(slip.reduce((acc, s) => acc * s.odds, 1) * 100) / 100
      : 0;

  const trimmedStake = stakeStr.trim();
  const parsedStake = trimmedStake === '' ? NaN : Math.floor(Number(trimmedStake));
  const stakeValid =
    Number.isFinite(parsedStake) &&
    parsedStake >= config.minBetFcfa &&
    parsedStake <= user.availableFcfa;
  const potentialWin =
    Number.isFinite(parsedStake) && parsedStake > 0
      ? Math.round(parsedStake * totalOdds)
      : 0;

  let stakeValidationHint: string | null = null;
  if (trimmedStake === '' || !Number.isFinite(parsedStake)) {
    stakeValidationHint = 'Saisissez un montant de mise valide en FCFA.';
  } else if (parsedStake < config.minBetFcfa) {
    stakeValidationHint = `Mise minimale requise : ${formatFcfa(config.minBetFcfa)}.`;
  } else if (parsedStake > user.availableFcfa) {
    stakeValidationHint = `Solde disponible insuffisant (${formatFcfa(user.availableFcfa)}).`;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (slip.length === 0) return;
    setError(null);
    setSuccessMsg(null);
    if (!stakeValid) {
      setError(stakeValidationHint || 'Montant invalide.');
      return;
    }

    setPlacing(true);
    try {
      const res = await apiRequest<{
        ticket: SportsTicket;
        user: UserAccount;
      }>('/api/football/tickets', {
        method: 'POST',
        body: {
          selections: slip,
          stakeFcfa: parsedStake,
          idempotencyKey: crypto.randomUUID(),
        },
      });
      onTicketPlaced(res.user, res.ticket);
      onClearSlip();
      setSuccessMsg(
        `Ticket ${res.ticket.id} validé ! Gain potentiel : ${formatFcfa(res.ticket.potentialWinFcfa)}.`
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Erreur lors de la validation du coupon.';
      setError(msg);
      // Resynchroniser les cotes si elles ont changé côté serveur
      try {
        const fresh = await apiRequest<{ matches: Array<{ id: string; markets: FootballOddsSelection[] }> }>(
          '/api/football/overview'
        );
        for (const s of slip) {
          const match = fresh.matches.find((m) => m.id === s.matchId);
          const mk = match?.markets.find(
            (x) =>
              x.marketName === s.marketName &&
              x.selectionLabel === s.selectionLabel
          );
          if (mk && Math.abs(mk.odds - s.odds) > 0.001) {
            onUpdateSelection(mk);
          }
        }
      } catch {
        // ignore secondary refresh failure
      }
    } finally {
      setPlacing(false);
    }
  };

  return (
    <div className={fullPage ? 'max-w-4xl mx-auto space-y-6' : 'space-y-4'}>
      <section className={`rounded-2xl border p-5 space-y-4 ${theme.cardClass}`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Ticket className="w-5 h-5" aria-hidden="true" />
            <h2 className="font-display text-lg font-bold">
              Coupon de paris ({slip.length})
            </h2>
          </div>
          {slip.length > 0 && (
            <button
              type="button"
              onClick={onClearSlip}
              className="text-xs text-red-600 dark:text-red-400 font-semibold cursor-pointer"
            >
              Tout vider
            </button>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs font-medium text-red-600 dark:text-red-400 flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold flex items-start gap-2 ${theme.accentSoftClass}`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{successMsg}</span>
          </div>
        )}

        {slip.length === 0 ? (
          <div className={`text-sm py-3 ${theme.textSecondaryClass}`}>
            Sélectionnez une ou plusieurs cotes dans les onglets Sports, FIFA ou
            Esports pour composer un ticket simple ou combiné (1 sélection max
            par match).
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {slip.map((s) => (
                <div
                  key={`${s.matchId}-${s.marketName}-${s.selectionLabel}`}
                  className={`rounded-xl border p-3 flex items-start justify-between gap-2 text-xs ${theme.cardMutedClass}`}
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-semibold truncate">{s.matchLabel}</div>
                    <div className="opacity-80">
                      {s.marketName} · <strong>{s.selectionLabel}</strong>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono-tabular font-bold">
                      {s.odds.toFixed(2)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onRemoveSelection(s)}
                      aria-label="Retirer cette sélection"
                      className="opacity-70 hover:opacity-100 cursor-pointer p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="coupon-stake-input" className="font-semibold">
                  Mise (min. {formatFcfa(config.minBetFcfa)})
                </label>
                <span className={`font-mono-tabular ${theme.textSecondaryClass}`}>
                  Dispo : {formatFcfa(user.availableFcfa)}
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {[100, 500, 1000, 5000].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setStakeStr(String(preset))}
                    className={`px-2.5 py-1 rounded-lg text-xs font-mono-tabular font-semibold cursor-pointer ${
                      parsedStake === preset
                        ? theme.accentBgClass
                        : theme.buttonSecondaryClass
                    }`}
                  >
                    {preset.toLocaleString('fr-FR')} F
                  </button>
                ))}
              </div>

              <input
                id="coupon-stake-input"
                type="text"
                inputMode="numeric"
                value={stakeStr}
                onChange={(e) => {
                  const cleaned = e.target.value.replace(/[^\d]/g, '');
                  setStakeStr(cleaned);
                }}
                placeholder="Ex. 500"
                className={`w-full rounded-xl border px-3.5 py-2.5 text-sm font-mono-tabular ${theme.inputClass}`}
              />

              {stakeValidationHint && (
                <div className="flex items-center justify-between gap-2 text-xs text-red-600 dark:text-red-400">
                  <span>{stakeValidationHint}</span>
                  {parsedStake > user.availableFcfa && (
                    <button
                      type="button"
                      onClick={onOpenRecharge}
                      className="underline font-semibold cursor-pointer shrink-0"
                    >
                      Recharger
                    </button>
                  )}
                </div>
              )}
            </div>

            <dl
              className={`rounded-xl border p-3.5 space-y-1.5 text-sm ${theme.cardMutedClass}`}
            >
              <div className="flex justify-between">
                <dt className={theme.textSecondaryClass}>Type</dt>
                <dd className="font-semibold">
                  {slip.length === 1 ? 'Pari Simple' : `Combiné (${slip.length})`}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className={theme.textSecondaryClass}>Cote totale</dt>
                <dd className="font-mono-tabular font-bold">
                  {totalOdds.toFixed(2)}
                </dd>
              </div>
              <div className="flex justify-between pt-1.5 border-t border-current/10">
                <dt className="font-semibold">Gain potentiel</dt>
                <dd className="font-mono-tabular font-extrabold text-emerald-600 dark:text-emerald-400">
                  {formatFcfa(potentialWin)}
                </dd>
              </div>
            </dl>

            <p className={`text-[11px] leading-relaxed ${theme.textSecondaryClass}`}>
              Règlement officiel automatique après validation du résultat. Si un
              match est annulé ou reporté, la sélection passe à cote 1,00.
            </p>

            <button
              type="submit"
              disabled={placing || !stakeValid}
              className={`w-full rounded-xl px-4 py-3 text-sm font-bold cursor-pointer min-h-[44px] disabled:opacity-50 ${theme.accentBgClass} ${theme.accentHoverClass}`}
            >
              {placing
                ? 'Validation en cours...'
                : stakeValid
                  ? `Valider mon pari (${formatFcfa(parsedStake)})`
                  : 'Valider mon pari'}
            </button>
          </form>
        )}
      </section>

      {/* Tickets récents */}
      <section className={`rounded-2xl border p-5 space-y-3 ${theme.cardClass}`}>
        <h3 className="font-display text-base font-bold">
          Mes tickets récents ({tickets.length})
        </h3>
        {tickets.length === 0 ? (
          <p className={`text-xs ${theme.textSecondaryClass}`}>
            Aucun ticket placé pour l’instant.
          </p>
        ) : (
          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {tickets.slice(0, 10).map((t) => {
              const badge = getTicketStatusBadge(t.status);
              return (
                <div
                  key={t.id}
                  className={`rounded-xl border p-3 text-xs space-y-1.5 ${theme.cardMutedClass}`}
                >
                  <div className="flex items-center justify-between gap-2 font-semibold">
                    <span className="font-mono-tabular truncate">{t.id}</span>
                    <span
                      className={`px-2 py-0.5 rounded border text-[11px] font-bold shrink-0 ${badge.classes}`}
                    >
                      {badge.label}
                    </span>
                  </div>
                  <div className="flex justify-between font-mono-tabular">
                    <span>
                      Mise {formatFcfa(t.stakeFcfa)} (x{t.totalOdds.toFixed(2)})
                    </span>
                    <span className="font-bold">
                      {t.status === 'GAGNANT'
                        ? `Payé ${formatFcfa(t.payoutFcfa)}`
                        : `Visé ${formatFcfa(t.potentialWinFcfa)}`}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
