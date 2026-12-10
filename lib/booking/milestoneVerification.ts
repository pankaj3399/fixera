/**
 * 19E round 5: a milestone marked paid whose customer charge is not
 * recorded is "verifying". It is never shown plainly as "Paid" and is kept
 * apart from the paid total and the payment progress.
 */

type PlanEntry = { status?: string | null; customerChargeTotalWithVat?: number | null };

/** Indexes of milestones marked paid without a recorded customer charge. */
export function unrecordedPaidMilestoneIndexes(
  plan: ReadonlyArray<PlanEntry> | null | undefined,
  bookingMilestones?: ReadonlyArray<unknown> | null
): number[] {
  if (!plan || plan.length === 0) return [];
  // A plan for another milestone layout cannot be matched by index.
  if (bookingMilestones && plan.length !== bookingMilestones.length) return [];
  return plan
    .map((entry, index) => (entry.status === 'paid' && entry.customerChargeTotalWithVat == null ? index : -1))
    .filter((index) => index >= 0);
}

export type MilestoneBadge = 'verifying' | 'paid' | 'unpaid';

export function milestoneBadge(status: string | null | undefined, index: number, unrecorded: ReadonlyArray<number>): MilestoneBadge {
  if (status !== 'paid') return 'unpaid';
  return unrecorded.includes(index) ? 'verifying' : 'paid';
}

/** Paid and verifying totals for the milestone summary. */
export function milestonePaymentTotals(
  milestones: ReadonlyArray<{ status?: string | null }>,
  amounts: ReadonlyArray<number | null | undefined>,
  unrecorded: ReadonlyArray<number>
): { paid: number; verifying: number } {
  return milestones.reduce(
    (totals, milestone, index) => {
      const badge = milestoneBadge(milestone.status, index, unrecorded);
      const amount = amounts[index] || 0;
      if (badge === 'paid') totals.paid += amount;
      else if (badge === 'verifying') totals.verifying += amount;
      return totals;
    },
    { paid: 0, verifying: 0 }
  );
}

/**
 * Milestone summary figures. While a customer charge is still unknown the
 * amounts are hidden and progress uses the milestone amounts, never zero.
 */
export function milestoneProgress(args: {
  milestones: ReadonlyArray<{ status?: string | null; workStatus?: string | null; amount: number }>;
  displayAmounts: ReadonlyArray<number | null | undefined>;
  unrecorded: ReadonlyArray<number>;
}): { showAmounts: boolean; paid: number; verifying: number; completed: number; paymentPct: number; workPct: number } {
  const showAmounts = args.displayAmounts.every((amount) => amount != null);
  const amounts = showAmounts ? args.displayAmounts : args.milestones.map((milestone) => milestone.amount);
  const total = amounts.reduce<number>((sum, amount) => sum + (amount ?? 0), 0);
  const { paid, verifying } = milestonePaymentTotals(args.milestones, amounts, args.unrecorded);
  const completed = args.milestones.reduce(
    (sum, milestone, index) => ((milestone.workStatus || 'pending') === 'completed' ? sum + (amounts[index] || 0) : sum),
    0
  );
  const percent = (part: number) => (total > 0 ? Math.round((part / total) * 100) : 0);
  return { showAmounts, paid, verifying, completed, paymentPct: percent(paid), workPct: percent(completed) };
}

export type MilestoneRecheckOutcome = {
  recorded?: number[];
  reopened?: number[];
  unresolved?: number[];
  currentIntentSettled?: boolean;
  /** Round 6: Stripe could not be fully searched; the check should run again. */
  retryRecommended?: boolean;
  retryReason?: string;
};

export type MilestoneRecheckNotice = 'reopened' | 'recorded' | 'retry' | 'unresolved' | 'stillVerifying' | 'nothing' | null;

/**
 * Which message a payment recheck shows. `stillUnrecorded` is how many
 * milestones the reloaded booking still shows as "verifying" (null when the
 * reload failed). "All payments are recorded" is only claimed when none is
 * left; otherwise the button looked like it did nothing (BK-2026-000152).
 * When Stripe could not be fully searched (`retryRecommended`) the result
 * is never presented as a success: the visitor is asked to try again. A
 * silent recheck only reports a change.
 */
export function milestoneRecheckNotice(
  outcome: MilestoneRecheckOutcome,
  stillUnrecorded: number | null,
  silent: boolean
): MilestoneRecheckNotice {
  if (outcome.reopened?.length) return 'reopened';
  if (silent) return outcome.recorded?.length || outcome.currentIntentSettled ? 'recorded' : null;
  if (outcome.retryRecommended) return 'retry';
  if (outcome.recorded?.length || outcome.currentIntentSettled) return 'recorded';
  if (outcome.unresolved?.length) return 'unresolved';
  if (stillUnrecorded == null) return null;
  return stillUnrecorded > 0 ? 'stillVerifying' : 'nothing';
}
