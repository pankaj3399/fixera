/**
 * Renovation planning mode (Notion "Renovation RFQ"): Fixtract-managed or
 * offline. Projects saved before the choice existed have no `mode` and stay
 * Fixtract-managed, as the scheduler always treated them; their stored
 * `fixeraManaged: false` was only the old default.
 */
export type RenovationPlanningMode = 'fixtract' | 'offline'

export interface RenovationPlanningForm {
  fixeraManaged: boolean
  mode: RenovationPlanningMode
  resources: string[]
}

export const resolveRenovationPlanningMode = (
  planning?: { mode?: string | null } | null,
): RenovationPlanningMode => (planning?.mode === 'offline' ? 'offline' : 'fixtract')

/** Wizard state for a saved (or new) project: the mode is always explicit. */
export const renovationPlanningForm = (
  planning?: { mode?: string | null; resources?: string[] | null } | null,
  mode: RenovationPlanningMode = resolveRenovationPlanningMode(planning),
): RenovationPlanningForm => ({
  mode,
  fixeraManaged: mode === 'fixtract',
  resources: planning?.resources || [],
})
