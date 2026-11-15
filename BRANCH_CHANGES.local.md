# UI-Version-2.0 Branch Changes

## Scope

This document records the changes on branch `UI-Version-2.0` relative to the branch base commit `915e8cfe`. The branch contains the UI, responsive-layout, access-control, role-management, and representative-mode work completed through commit `7fe0c81`.

## Access Hierarchy

The Flask application and the in-repo React SPA now use four access tiers:

### Admin

Highest access level.

Roles:

- System administrators (`users.is_admin = 1`)
- President
- Vice President
- PIO
- Deputy PIO

Capabilities:

- Full application access
- Admin panel
- Manage users and roles
- Create events
- Officer dashboard
- Scan QR
- Analytics
- Archive
- Announcements
- Settings
- QR generation

### DIGITS Officers

High access level.

Roles:

- Secretary
- Deputy Secretary
- Treasurer
- Deputy Treasurer
- Auditor
- Deputy Auditor

Capabilities:

- Officer dashboard
- Scan QR
- Analytics
- Archive
- Announcements
- Settings
- QR generation

Restrictions:

- Cannot manage officers
- Cannot create events
- Cannot access the Admin panel

### Representatives

Medium access level.

Roles:

- Year Representative
- Class Representative

Default Officer Mode capabilities:

- Scan QR
- Settings

Student Mode capabilities:

- Dashboard
- Announcements
- QR generation
- Settings

Restrictions:

- No Officer dashboard
- No Analytics
- No Archive
- No Admin panel
- No event creation
- No officer management

### Students

Low access level.

Users without an active officer role retain the normal student features, including Dashboard, QR generation, Announcements, and Settings.

## Representative Mode Switching

Representative mode switching is now server-backed instead of relying only on client-side sidebar visibility.

- New endpoint: `POST /api/representative-mode`
- Mode is stored in the Flask session as `representative_student_mode`.
- Officer Mode is the default.
- Clicking `STUDENT MODE` updates the session and redirects to the student Dashboard.
- Clicking `OFFICER MODE` updates the session and redirects to the Scan page.
- The sidebar is rendered from the server-side mode state.
- The toggle is positioned below the CURRENT USER panel and above Scan.
- The toggle has a transparent sidebar style instead of the browser-default white button background.

## Role Management

Role assignment now allows only one active role per user.

Behavior:

- A user without a role receives `Assign Role`.
- A user with a role receives `Change Role` and `Remove Role`.
- Assigning or changing a role deactivates the user's previous active role.
- Removing a role leaves the user with no active role.
- Legacy duplicate active roles are normalized when role changes or removals occur.
- The Flask admin page shows one current role per user.
- The React admin page shows one current role per user.

Database changes:

- Added `frontend/supabase/migrations/008_one_active_role_per_user.sql`.
- The migration removes duplicate active assignments, keeps the newest assignment, adds a partial unique index on active roles, and updates the `assign_officer` and `remove_officer` RPCs.
- The existing role-management RPC source in migration `001_rls_and_functions.sql` was also updated.

## Responsive UI

### Flask UI

The shared Flask styles were updated in `static/css/style.css` and `static/css/pixel-theme.css`.

Changes include:

- Mobile headers stack vertically.
- Panels and cards stay inside the viewport.
- Inline minimum widths are overridden on mobile.
- Buttons and controls wrap long labels.
- Event cards and action rows stack vertically.
- Forms, settings, QR, scanner, admin, analytics, and report layouts collapse to one column where appropriate.
- Long headings, labels, badges, event names, and button text wrap instead of stretching panels horizontally.
- Tables remain horizontally scrollable inside their own containers.
- Modal content is constrained to the viewport and can scroll internally.
- Button typography, padding, and pixel shadows were reduced globally.
- User-management table titles, statuses, badges, and action buttons use compact sizing.

### React SPA

`frontend/src/index.css` now provides responsive behavior for the alternate Vite/React application.

Changes include:

- Responsive header navigation with wrapping and mobile stacking.
- One-column mobile forms and grids.
- Cards constrained to the viewport.
- Full-width mobile buttons with wrapped labels.
- Dense tables contained in horizontal scrolling regions.
- Long text wraps safely.
- Responsive notification badges and page spacing.

The React role helpers and navigation were updated to mirror the Flask access hierarchy.

## Sidebar and Navigation Cleanup

- Removed decorative icons from clickable sidebar text links.
- Removed the duplicate waving-name greeting below the CURRENT USER panel.
- Removed duplicate Officer and Admin badges below the CURRENT USER panel.
- The CURRENT USER panel is now the single sidebar identity and access-level display.
- Sidebar and main-page scrollbar visuals are hidden while scrolling remains available.
- CSS cache-busting versions were updated for the scrollbar fix.

## Admin User Panels

The Recent Users and All Users panels now have compact typography for:

- Panel titles
- Table headings
- User table text
- Status badges
- Role badges
- Action buttons
- Table row spacing

The compact styling is scoped to `.admin-users-panel` so unrelated admin tables are not affected.

## Main Files Changed

### Flask and templates

- `app.py`
- `templates/base.html`
- `templates/dashboard.html`
- `templates/admin.html`
- `templates/admin_officers.html`
- `templates/dashboard_picker.html`
- `templates/analytics.html`
- `templates/register_email.html`

### Shared styles and scripts

- `static/css/style.css`
- `static/css/pixel-theme.css`
- `static/js/script.js`

### React SPA

- `frontend/src/index.css`
- `frontend/src/lib/types.ts`
- `frontend/src/components/Layout.tsx`
- `frontend/src/pages/AdminPage.tsx`
- `frontend/src/pages/AnalyticsPage.tsx`
- `frontend/src/pages/OfficerPage.tsx`

### Database migrations

- `frontend/supabase/migrations/001_rls_and_functions.sql`
- `frontend/supabase/migrations/008_one_active_role_per_user.sql`

## Validation Performed

- `python -m py_compile app.py` passed.
- Workspace diagnostics passed for touched Flask templates, CSS, and React files.
- `git diff --check` passed.
- Frontend `npm.cmd run build` was not available in the current environment because Node/npm was not installed or discoverable.

## Deployment Notes

Before deploying the single-role behavior to Supabase, apply:

```text
frontend/supabase/migrations/008_one_active_role_per_user.sql
```

The production Flask service remains the primary deployed application. The React SPA role and UI updates are kept in sync for the alternate in-repository frontend.

## Commit Summary

The branch history includes commits covering:

- Initial UI and text fixes
- Analytics panel adjustments
- Full text readability improvements
- Mobile layout and responsive fixes
- Button sizing changes
- Access-level hierarchy changes
- One-role-per-user management
- Scrollbar cleanup
- Sidebar duplicate removal
- Representative mode and toggle fixes
