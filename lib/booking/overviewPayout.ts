/**
 * Round 6: the booking overview's payout line. On a milestone booking it is
 * the sum of every milestone's current payout (after a partial refund, the
 * reduced amount), dated by the latest transfer; on a direct booking it is
 * the booking payment's current payout.
 */

type PayoutRecord = {
  kind?: string | null;
  status?: string | null;
  professionalPayout?: number | null;
  professionalPayoutAfterRefund?: number | null;
  transferredAt?: string | null;
  timestamps?: { transferredAt?: string | null } | null;
  transfer?: { status?: string | null; attemptedAt?: string | null } | null;
};

const CHARGED_STATUSES = new Set(['authorized', 'completed', 'partially_refunded', 'refunded', 'disputed']);

const roundMoney = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

/** What the professional receives for one charge now: after a refund the reduced payout; a full refund leaves nothing. */
export function currentPayout(record: PayoutRecord): number | null {
  if (record.professionalPayoutAfterRefund != null) return record.professionalPayoutAfterRefund;
  if (record.status === 'refunded') return 0;
  return record.professionalPayout ?? null;
}

const payoutDate = (record: PayoutRecord): string | null => {
  if (record.transfer?.status === 'failed') return null;
  return record.timestamps?.transferredAt || record.transferredAt || null;
};

export interface OverviewPayout {
  /** Sum of the current payouts; null when one of them is not recorded (or hidden from this viewer). */
  amount: number | null;
  /** Latest payout transfer date, null while nothing was transferred. */
  lastPayoutAt: string | null;
  /** Number of milestone charges summed; 0 on a direct booking. */
  milestoneCount: number;
}

export function overviewPayout(records: ReadonlyArray<PayoutRecord> | null | undefined): OverviewPayout | null {
  const charged = (records || []).filter((record) => CHARGED_STATUSES.has(String(record.status)));
  const milestones = charged.filter((record) => record.kind === 'milestone');
  const counted = milestones.length > 0 ? milestones : charged.filter((record) => record.kind !== 'milestone').slice(0, 1);
  if (counted.length === 0) return null;
  const payouts = counted.map(currentPayout);
  const amount = payouts.some((value) => value == null)
    ? null
    : roundMoney(payouts.reduce<number>((sum, value) => sum + (value as number), 0));
  const lastPayoutAt = counted
    .map(payoutDate)
    .filter((value): value is string => Boolean(value) && !Number.isNaN(Date.parse(value as string)))
    .sort((a, b) => Date.parse(a) - Date.parse(b))
    .pop() ?? null;
  return { amount, lastPayoutAt, milestoneCount: milestones.length };
}
