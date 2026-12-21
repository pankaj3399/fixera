export type MilestoneDisplayRecord = {
  expectedCustomerCharge?: number | null;
  customerChargeTotalWithVat?: number | null;
};
export function milestoneDisplayAmount<Fallback extends number | null>(args: {
  index: number;
  recorded?: MilestoneDisplayRecord | null;
  payment?: { milestoneIndex?: number; totalWithVat?: number } | null;
  preview?: number | null;
  fallback: Fallback;
}): number | Fallback {
  const amounts = [
    args.recorded?.customerChargeTotalWithVat,
    args.payment?.milestoneIndex === args.index ? args.payment.totalWithVat : undefined,
    args.recorded?.expectedCustomerCharge,
    args.preview,
  ];
  return amounts.find((amount): amount is number => typeof amount === 'number' && Number.isFinite(amount) && amount >= 0)
    ?? args.fallback;
}

/**
 * Round 7 B: a milestone that still blocks the completion, as the backend
 * counts it (getUnpaidMilestoneCount): not paid and with an amount to pay.
 */
export function hasUnpaidMilestone(milestones?: Array<{ status?: string; amount?: number | null }> | null): boolean {
  return Array.isArray(milestones)
    && milestones.some((milestone) => milestone?.status !== 'paid' && !(milestone?.amount === 0))
}
