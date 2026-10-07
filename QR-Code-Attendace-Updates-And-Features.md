# QR-Code-Attendace Repository Updates and Features Documentation

Repository: STR4T-coder/QR-Code-Attendace  
Repository URL: https://github.com/STR4T-coder/QR-Code-Attendace  
Production URL: https://digifox.onrender.com

This document tracks the system's evolution from its early development through the latest updates, including major feature additions, UI changes, authentication improvements, offline sync logic, admin tools, security upgrades, and recent access-control refinements.

---

## 1. Project Overview

The QR-Code-Attendace project is a QR-based attendance system built for educational institutions and institutional event tracking. It combines a Flask web application, Supabase/PostgreSQL storage, role-based access control, and a mobile-friendly / Android TWA architecture.

Core objectives of the system:
- Record attendance through QR scanning
- Support multiple user roles and permissions
- Allow officer/admin monitoring and reporting
- Handle offline scan queueing and replay sync
- Support reporting, exports, and event data analysis
- Provide mobile and web experiences

The repository includes:
- Flask app for the live production experience
- Supabase/PostgreSQL database schema and security policies
- React/Vite frontend code as an alternate front-end implementation
- Android TWA configuration for a mobile wrapper app

---

## 2. Repository Composition

Language composition:
- HTML: 30.8%
- Python: 23.2%
- TypeScript: 17.2%
- CSS: 12.5%
- JavaScript: 8.9%
- PLpgSQL: 7%
- Java: 0.4%

This mix reflects a system built around a Python backend, CSS-heavy frontend styling, mobile/web integration, and database-layer logic.

---

## 3. Development Timeline from First Commit to Recent Updates

The repository history shows a continuous stream of updates from early UI fixes and role modeling to offline sync reliability, scanner performance, admin features, and the latest history scoping fixes.

### 3.1 Early foundation and UI fixes

These early changes focused on basic UI improvements and stabilization:
- multiple UI fixes for login, registration, and modal behavior
- loading screen updates
- icon and button polishing
- role and access-level adjustments
- readability improvements for dense text-heavy pages

The early work suggests the project moved quickly from a working prototype into a more polished and mobile-responsive application.

### 3.2 Role and access hierarchy development

One of the largest milestones in the repository is the introduction of a structured role system.

Access roles evolved into a 4-level structure:
- Admin
- Officer
- Representative
- Student

This system included:
- role-based UI restrictions
- server-backed representative mode switching
- access-level logic in templates and the frontend SPA
- one-active-role enforcement in the database
- role cleanup and duplicate-role normalization

This was a major architectural improvement because it aligned user capabilities with real institutional hierarchy and usage patterns.

### 3.3 QR scanning and attendance workflow improvements

The attendance scanner received several major updates:
- instant scan posting to recent history
- continuous scan behavior similar to a QR scanner flow
- 8-second dedupe logic for repeated QR scans
- better handling when scans are already processed
- local offline queueing before network sync

These changes show a strong focus on practical event attendance operations and reducing duplicate or noisy record entries.

### 3.4 Offline-first and sync reliability work

One of the most important technical areas in the project is offline attendance handling.

Recent work addressed problems such as:
- duplicate offline queue entries
- incorrect original scan timestamps being overwritten during replay
- local queue deduplication using a durable unique key
- offline replay causing race conditions with the attendance unique index
- duplicate review tracking and audit logging

The repository includes migration work and server-side logic to handle:
- offline replay-safe attempts
- attendance_sync_attempts ledger
- duplicate_scan_reviews queue
- deduped scan events
- admin/officer review of duplicates

This is a major sign of maturity: the project is not just scanning in a single online environment, but is designed to survive connectivity interruptions without corrupting attendance totals.

### 3.5 Admin and reporting features

The system added user-management and reporting capabilities over time, including:
- bulk user deletion
- per-row verification/approval buttons
- event detail pages for officers/admins
- report export (Excel/PDF)
- section/year rollup summaries
- filtered attendance views by role

This made the platform more suitable for real school administration, not just event scanning.

### 3.6 Android app / TWA work

A strong branch of work focused on an Android TWA application:
- mobile wrapper using Chrome/WebView TWA behavior
- app launches into the login flow
- offline queue compatibility through the web app model
- Digital Asset Links support
- Gradle and Android project configuration
- debug tooling and manifest updates

This indicates the project was designed to operate as a mobile-friendly attendance tool while still relying on the live backend.

### 3.7 Security, DB integrity, and data correctness

Recent updates show strong emphasis on database correctness and auditing:
- `attendance.scanned_by NOT NULL` enforcement
- duplicate detection rules
- source-of-truth behavior remaining in Flask/server logic
- RLS policies and security definer functions
- unique constraints and idempotent migrations

This suggests the team focused on production correctness and reducing errors from duplicate scanning and partial data loss.

---

## 4. Key Features Added Over Time

### 4.1 QR Attendance Scanning
- attendance capture using QR code scanning
- immediate scan posting for officers
- continuous scanning mode
- duplicate suppression for repeated scans
- offline scan queue support

### 4.2 Role-Based Access Control
The project evolved to support role-specific actions:
- Admin: full access to management and controls
- Officer: scan, analytics, reports, event handling
- Representative: limited mode switch between student/officer view
- Student: dashboard and limited personal access

### 4.3 Representative Mode Switching
A notable feature is toggle-based representative mode:
- officer mode and student mode are tracked server-side
- responsiveness is tied to the session state
- navigation updates based on the chosen mode

### 4.4 Dashboard and Analytics
The project includes dashboard features for:
- attendance insights
- analytics sections
- event summaries
- reporting widgets
- user/role status views

### 4.5 Event and Attendance Records
The system allows for:
- event creation and event detail pages
- attendance summaries by event
- session windows and raw scan tracking
- event-specific talent/report linking

### 4.6 Admin Management tools
The admin side includes:
- user approval and verification
- bulk deletion
- role assignment and removal
- user roster and section drill-down
- counts per year/section

### 4.7 Offline Sync and Duplicate Handling
This is one of the strongest product features in the repository history:
- stored offline scan queue
- deduplication using stable keys
- replays after connectivity resumes
- duplicate review queue and audit trail
- idempotency ledger for sync attempts

### 4.8 Export Features
Users can export attendance data and event information to:
- Excel
- PDF
- event-specific report files

### 4.9 Android TWA / Mobile Access
The repository includes Android package configuration and a TWA app that points to the main production system.

---

## 5. Major Milestones by Date

### September 13, 2026
- UI fixes and loading screens introduced
- login/registration polish started
- early branch work for the UI and UX

### September 15, 2026
- major responsive UI improvements
- role access logic refinement
- digest of documentation and deployment changes
- login and registration auth improvements
- production deployment and URL documentation updates

### September 16, 2026
- more responsive UI fixes
- BGM/media improvements
- user experience and layout enhancements
- role and sidebar fixes

### September 17, 2026
- major UI v2.0 branch merges
- role access fixes and mode toggles
- scanner improvements and dedupe logic
- offline queue fixes
- Android TWA / debug tooling additions
- admin controls, export logic, and reporting updates
- database migration additions

### September 18, 2026
- rejection-safe scan history logic
- further reliability fixes for scan updates

### October 2, 2026
- scoped history access by class/year representatives
- `scanned_by` integrity enforcement
- admin roster drill-down work
- final offline refresh logic improvements

---

## 6. Notable Commits and Themes

Some specific commits highlight the project's high-value milestones:

- `c431630e` — Fix offline scan accuracy: honor original scan time, dedupe local queue, flag duplicates
- `3354fecb` — Add offline-sync ledger + duplicate-review queue
- `e53c4462` — Scanner: POST online scans immediately; continuous scan with dedupe
- `74bcabba` — Merge pull request #10 from STR4T-coder/UI-Version-2.0
- `13e524bf` — Merge UI-Version-2.0 changes
- `a2fa0d93` — Admin bulk delete users
- `dfaff083` — Class/Year Reps see only their own scanned QR history
- `b4f41071` — Enforce `attendance.scanned_by NOT NULL`
- `ec3bb3b4` — Admin roster year-to-section drill-down
- `664f856c` — Android APK documentation updates

These commits represent a mature and iterative development cycle, rather than a single initial build.

---

## 7. Architectural Summary

### Frontend
- Flask-based web UI (production)
- CSS/HTML/JS interface
- alternate React SPA under `frontend/`

### Backend
- Python Flask app
- Supabase/PostgreSQL database
- RLS and RPC rules
- server-driven logic for attendance and permissions

### Mobile
- Android TWA project and debug tooling
- app shell opens the production web system
- offline-first behavior still depends on the server for validation

### Security and integrity
- auth flows, email verification, password reset
- role and access policies
- unique attendance constraints
- duplicate review and audit trails

---

## 8. Recent Updates Summary

The most recent changes (October 2026) point to a focus on access control correctness and data integrity:
- class/year representatives are restricted to their own scan histories
- officer/admin histories remain visible where appropriate
- `scanned_by` is enforced to prevent silent loss of scan ownership data
- admin roster reflects section counts and preserves URL state
- offline sync refresh after queue replay keeps data visible immediately

This demonstrates the team has shifted from feature growth to correctness, consistency, and operational reliability.

---

## 9. Final Summary

The QR-Code-Attendace repository evolved from a functional attendance app into a more robust institutional system with:
- multi-role access management
- QR scan validation and duplicate prevention
- offline queue reliability
- reporting and export features
- mobile accessibility via Android TWA
- data integrity and RLS guardrails
- polished UI updates and responsive design improvements

The project appears to be solidifying into a production-ready attendance platform for schools and event management use cases.

The most important technical trend in the repository is the move toward correctness and operational reliability: duplicate scans are controlled, offline queue behavior is hardened, permissions are more precise, and the latest updates protect data integrity at the database layer.

---

## 10. Summary at the End

Summary:

This repository is a rapidly evolving QR attendance management platform with a strong emphasis on QR-based attendance capture, role-based access control, offline reliability, reporting, and mobile deployment. It started with basic UI and attendance features, evolved through major role and access changes, and matured into a system with production-level concerns such as duplicate prevention, admin controls, data integrity, and Android TWA support. The newest work indicates the project is focused on tightening access rules, protecting data correctness, and making attendance operations dependable in real school environments.

Created for: STR4T-coder/QR-Code-Attendace

End of documentation.
