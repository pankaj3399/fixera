/**
 * Booking dashboard of each role, for the avatar quick menu (round 5, Final
 * Touches Part 4 item 5). Professionals manage bookings on their own page;
 * a customer's bookings are the "My bookings" tab of the customer dashboard.
 * Roles without a booking dashboard get null (no menu entry).
 */
export function bookingDashboardHref(role: string | null | undefined): string | null {
  if (role === "professional") return "/dashboard/bookings";
  if (role === "customer") return "/dashboard?tab=my_bookings";
  return null;
}

/** Tabs of the customer dashboard that a `?tab=` link may open. */
export const CUSTOMER_DASHBOARD_TABS = ["my_bookings", "my_quotes", "action_needed"] as const;
export type CustomerDashboardTab = (typeof CUSTOMER_DASHBOARD_TABS)[number];

export function customerDashboardTab(value: string | null | undefined): CustomerDashboardTab {
  return (CUSTOMER_DASHBOARD_TABS as readonly string[]).includes(value || "")
    ? (value as CustomerDashboardTab)
    : "my_bookings";
}
