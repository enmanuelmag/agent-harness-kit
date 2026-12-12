/** New assignments use the active catalog. Prior actors remain readable. */
export const ACTIVE_ROLES = ['engineer', 'explorer', 'consultant', 'reviewer'] as const
export type ActiveRole = (typeof ACTIVE_ROLES)[number]
export const HISTORY_ROLES = [...ACTIVE_ROLES, 'lead', 'builder'] as const
