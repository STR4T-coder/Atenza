// Types mirror the public schema (snake_case columns returned by PostgREST).

export interface UserProfile {
  id: number
  student_id: string
  last_name: string
  first_name: string
  middle_initial: string | null
  section: string
  year_level: string
  gender: string
  date_of_birth: string | null
  email: string | null
  contact: string | null
  photo: string | null
  password_hash: string | null
  is_verified: number
  is_active: number
  is_admin: number
  // PostgREST returns boolean; older rows/legacy code may still hold 0/1.
  is_super_admin: boolean | number
  email_verification_token: string | null
  email_verified_at: string | null
  auth_user_id: string | null
  org_id: number
  created_at: string | null
  updated_at: string | null
}

export interface OfficerRole {
  id: number
  user_id: number
  role: string
  assigned_by: number | null
  assigned_at: string | null
  is_active: number
}

export interface AttendanceEvent {
  id: number
  event_id: string
  event_name: string
  description: string | null
  event_date: string
  venue: string | null
  has_am_session: number
  am_timein_start: string | null
  am_timein_cutoff: string | null
  am_timeout_start: string | null
  am_timeout_cutoff: string | null
  has_pm_session: number
  pm_timein_start: string | null
  pm_timein_cutoff: string | null
  pm_timeout_start: string | null
  pm_timeout_cutoff: string | null
  created_by: number | null
  status: string | null
  created_at: string | null
}

export interface AttendanceRecord {
  id: number
  record_id: string
  student_id: string
  student_name: string
  section: string
  event_id: string
  session_type: string
  scan_time: string
  attendance_date: string | null
  scanned_by: number | null
  status: string
  is_verified: number
  created_at: string | null
}

export interface AttendanceSummary {
  id: number
  student_id: string
  event_id: string
  am_status: string | null
  pm_status: string | null
  overall_status: string | null
  am_time_in: string | null
  am_time_out: string | null
  pm_time_in: string | null
  pm_time_out: string | null
  updated_at: string | null
}

export interface Announcement {
  id: number
  announcement_id: string
  event_id: string
  title: string
  message: string | null
  priority: string
  created_by: number | null
  created_at: string | null
}

export interface Notification {
  id: number
  user_id: number
  type: string
  title: string
  message: string | null
  link: string | null
  is_read: number
  created_at: string | null
}

// -- role helpers -----------------------------------------------------------

export const SESSION_TYPES = ['am_in', 'am_out', 'pm_in', 'pm_out'] as const
export type SessionType = (typeof SESSION_TYPES)[number]
export const SESSION_LABELS: Record<string, string> = {
  am_in: 'AM Time-in',
  am_out: 'AM Time-out',
  pm_in: 'PM Time-in',
  pm_out: 'PM Time-out',
}

// Year level -> section codes. Shared by registration (section picker) and the
// admin roster drill-down (year tabs -> section select).
export const YEAR_SECTIONS: Record<string, string[]> = {
  '1st Year': ['AI11', 'AI12', 'AI13', 'AI14', 'AI15'],
  '2nd Year': ['AI21', 'AI22', 'AI23', 'AI24', 'AI25'],
  '3rd Year': ['AI31', 'AI32', 'AI33', 'AI34', 'AI35'],
  '4th Year': ['AI41', 'AI42', 'AI43', 'AI44', 'AI45'],
}
export const YEAR_LEVELS = Object.keys(YEAR_SECTIONS)

export const ADMIN_PANEL_ROLES = ['President', 'Vice President', 'PIO', 'Deputy PIO']
export const DIGITS_OFFICER_ROLES = [
  'Secretary',
  'Deputy Secretary',
  'Treasurer',
  'Deputy Treasurer',
  'Auditor',
  'Deputy Auditor',
]
export const REPRESENTATIVE_ROLES = ['Year Representative', 'Class Representative']
export const FULL_ACCESS_ROLES = ADMIN_PANEL_ROLES

export const ALL_OFFICER_ROLES = [
  ...ADMIN_PANEL_ROLES,
  ...DIGITS_OFFICER_ROLES,
  'Year Representative',
  'Class Representative',
]

export function isAdmin(p: UserProfile | null): boolean {
  return !!p && p.is_admin === 1
}

export function isSuperAdmin(p: UserProfile | null): boolean {
  return !!p && (p.is_super_admin === true || p.is_super_admin === 1)
}

export const FINANCE_ROLES = ['Treasurer', 'Deputy Treasurer', 'Auditor', 'Deputy Auditor']
export const SANCTION_MANAGER_ROLES = ['President', ...FINANCE_ROLES]

export function canManageSanctions(p: UserProfile | null, roles: string[]): boolean {
  return isAdmin(p) || isSuperAdmin(p) || roles.some((r) => SANCTION_MANAGER_ROLES.includes(r))
}

export function canAccessAdminPanel(p: UserProfile | null, roles: string[]): boolean {
  return isAdmin(p) || roles.some((role) => ADMIN_PANEL_ROLES.includes(role))
}

export function isOfficer(roles: string[]): boolean {
  return roles.length > 0
}

export function canCreateEvents(p: UserProfile | null, roles: string[]): boolean {
  return canAccessAdminPanel(p, roles)
}

export function canPostAnnouncements(p: UserProfile | null, roles: string[]): boolean {
  // Mirrors migration 004/016b `can_post_announcements()`: super-admin via
  // `users.is_admin`, or any officer role except Class Representative. The SPA
  // additionally hides it from Year Reps (UI-only restriction; the DB allows
  // them — see the gate-drift note in AGENTS.md).
  return isAdmin(p) || roles.some((role) => ADMIN_PANEL_ROLES.includes(role) || DIGITS_OFFICER_ROLES.includes(role))
}

export function isRepresentativeOnly(p: UserProfile | null, roles: string[]): boolean {
  return !isAdmin(p) && roles.length > 0 && roles.every((role) => REPRESENTATIVE_ROLES.includes(role))
}

export function canUseOfficerTools(p: UserProfile | null, roles: string[]): boolean {
  return isAdmin(p) || roles.some((role) => ADMIN_PANEL_ROLES.includes(role) || DIGITS_OFFICER_ROLES.includes(role))
}

export function fullName(p: UserProfile | null): string {
  return p ? `${p.first_name} ${p.last_name}`.trim() : ''
}
