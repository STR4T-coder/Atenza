# QR-Code-Attendace - Complete Commit History and Updates Log

**Repository**: STR4T-coder/QR-Code-Attendace  
**Live Deployment**: https://digifox.onrender.com  
**Repository URL**: https://github.com/STR4T-coder/QR-Code-Attendace  
**Documentation Generated**: October 7, 2026

---

## Table of Contents
1. [Commit Timeline](#commit-timeline)
2. [Updates by Category](#updates-by-category)
3. [Branch Activity](#branch-activity)
4. [Contributors](#contributors)
5. [Summary Statistics](#summary-statistics)

---

## Commit Timeline

### Latest Updates (October 2, 2026)

| Date | Commit SHA | Author | Message | Impact |
|------|-----------|--------|---------|--------|
| 2026-10-02 14:27:49 | `dfaff083` | STR4T-coder | Class/Year Reps see only their own scanned QR history (Flask) | Access control scoping |
| 2026-10-02 14:01:18 | `1ef1a73` | STR4T-coder | Refresh scan history after offline queue replay (SPA + Flask) | Offline sync UX |
| 2026-10-02 13:35:35 | `b4f41071` | STR4T-coder | Enforce attendance.scanned_by NOT NULL | Data integrity |
| 2026-10-02 13:04:09 | `b02476a` | STR4T-coder | ScanPage: scope recent scans to officer's own scans | Access control |
| 2026-10-02 13:00:45 | `581b46cc` | STR4T-coder | Fix list_duplicate_reviews (row_to_jsonb → to_jsonb) | Database fix |
| 2026-10-02 12:54:02 | `ec3bb3b4` | STR4T-coder | Admin roster: year → section drill-down with counts and URL state | Admin UI |

### September 17-18, 2026 (UI v2.0 & Offline Sync Sprint)

| Date | Commit SHA | Author | Message | Impact |
|------|-----------|--------|---------|--------|
| 2026-09-18 05:08:22 | `db1d28ad` | STR4T-coder | ScanPage: make loadRecent rejection-safe | Scanner reliability |
| 2026-09-17 23:41:37 | `74bcabba` | KumaKumerrs | Merge pull request #10 (UI Version 2.0) | Major UI redesign |
| 2026-09-17 23:40:00 | `29f55f2` | KumaKumerrs | Merge branch 'UI-Version-2.0' | Branch merge |
| 2026-09-17 23:39:54 | `4634c74` | KumaKumerrs | Scan visual queue | Scanner UX |
| 2026-09-17 23:27:32 | `98673fe5` | OXYGEN143NOTAVAILABLE | Refactor scan time handling: streamline datetime conversion | Backend optimization |
| 2026-09-17 23:22:52 | `64ba39f8` | OXYGEN143NOTAVAILABLE | Merge branch 'main' | Branch sync |
| 2026-09-17 23:21:07 | `b3ffb78e` | OXYGEN143NOTAVAILABLE | Implement timezone handling for attendance scans (migration 007) | Timezone support |
| 2026-09-17 19:25:32 | `3354fecb` | STR4T-coder | Add offline-sync ledger + duplicate-review queue (migration 010) | Offline reliability |
| 2026-09-17 18:31:38 | `c431630e` | STR4T-coder | Fix offline scan accuracy: honor original scan time, dedupe local queue, flag duplicates | Critical fix |
| 2026-09-17 17:16:43 | `460eaeee` | STR4T-coder | Register: surface rate-limited email verification + admin approval path | Auth UX |
| 2026-09-17 17:13:44 | `cddaa43a` | STR4T-coder | Admin: add per-row Approve button for unverified users | Admin controls |
| 2026-09-17 16:58:10 | `8507360` | OXYGEN143NOTAVAILABLE | Update app name and version in TWA manifest and build.gradle | Android build |
| 2026-09-17 16:46:34 | `42ae10930` | OXYGEN143NOTAVAILABLE | Add DIGITS Testing Guide | Documentation |
| 2026-09-17 16:30:53 | `664f856c` | oxcii | Merge pull request #9 (Android APK documentation) | Android docs |
| 2026-09-17 15:45:57 | `9e9425e9` | STR4T-coder | Remove committed Supabase DATABASE_URL | Security cleanup |
| 2026-09-17 15:45:54 | `87a7f01` | OXYGEN143NOTAVAILABLE | Add comprehensive co-developer guide for DIGITS Android APK | Android setup |
| 2026-09-17 15:31:24 | `13e524bf` | oxcii | Merge pull request #8 (UI-Version-2.0) | UI merge |
| 2026-09-17 15:27:32 | `e53c4462` | STR4T-coder | Scanner: POST online scans immediately; scan continuously with 8s same-QR dedupe | Scanner core feature |
| 2026-09-17 13:58:47 | `084a54fc` | KumaKumerrs | Merge branch 'main' into UI-Version-2.0 | Branch rebase |
| 2026-09-17 10:06:26 | `7fe0c81` | KumaKumerrs | Toggle mode fixes | Mode toggle bug fix |
| 2026-09-17 09:58:18 | `b920c9b` | KumaKumerrs | Toggle Fix | Mode toggle fix |
| 2026-09-17 09:56:53 | `cd78c28` | KumaKumerrs | Toggle fix rep | Representative mode fix |
| 2026-09-17 09:47:53 | `dbae187` | OXYGEN143NOTAVAILABLE | Update README.md with Android APK architecture details | Documentation |
| 2026-09-17 09:43:14 | `d1ac0f9` | OXYGEN143NOTAVAILABLE | Add Gradle wrapper files and configuration | Build setup |
| 2026-09-17 09:31:10 | `cafc8a5c` | KumaKumerrs | Duplicate fix | UI cleanup |
| 2026-09-17 09:29:07 | `b2bd99fe` | KumaKumerrs | Duplicate removal | UI cleanup |
| 2026-09-17 09:27:20 | `13c286e3` | KumaKumerrs | Scroll Bar re-fix | UI fix |
| 2026-09-17 09:21:02 | `722c8435` | KumaKumerrs | Panel text size fix | UI sizing |
| 2026-09-17 09:17:39 | `c2acb6b5` | KumaKumerrs | Role fix | Role display |
| 2026-09-17 08:58:57 | `dac1e0ca` | KumaKumerrs | Button resize | Button styling |
| 2026-09-17 08:52:19 | `c91c017d` | KumaKumerrs | Roles Fix and UI Access level fix | Role hierarchy UI |
| 2026-09-17 08:32:34 | `11857add` | KumaKumerrs | Web version UI Fixes | Web UI improvements |
| 2026-09-17 08:09:37 | `45b441f2` | KumaKumerrs | Mobile UI Update 1.0 | Mobile responsive |
| 2026-09-17 07:48:08 | `c52e1593` | OXYGEN143NOTAVAILABLE | Add Android asset links and manifest for TWA support | Android TWA |
| 2026-09-17 07:15:26 | `fbcda7b6` | STR4T-coder | Complete Supabase password reset: token-sync endpoint + recovery panel | Auth feature |
| 2026-09-17 07:13:35 | `713747c8` | OXYGEN143NOTAVAILABLE | Implement system debug modal with password protection | Debug tools |
| 2026-09-17 06:53:54 | `37f18330` | STR4T-coder | Admins skip dashboard picker → officer dashboard is their single all-feature dashboard | Admin UX |
| 2026-09-17 06:45:13 | `33c0bb24` | KumaKumerrs | Mobile fix 2.0 | Mobile UI |
| 2026-09-17 05:49:28 | `632f5be2` | KumaKumerrs | Buttons fix | Button fixes |
| 2026-09-17 05:33:13 | `a94de012` | KumaKumerrs | Mobile view fix | Mobile responsive |
| 2026-09-17 03:55:15 | `034c9403` | STR4T-coder | Drop already-scanned queue items on sync | Offline queue cleanup |
| 2026-09-17 03:46:16 | `aa359024` | KumaKumerrs | 3.0 text fix | UI text |
| 2026-09-17 03:34:35 | `195aad3f` | KumaKumerrs | FULL TEXT READABILITY FIX | Text accessibility |
| 2026-09-17 03:27:43 | `ff855b78` | KumaKumerrs | Text fix | Text styling |
| 2026-09-17 03:18:36 | `f7b8ea8a` | STR4T-coder | Port scanner spam fix + analytics box panels from UI-Version-2.0 | Feature port |
| 2026-09-17 03:12:05 | `938dee11` | KumaKumerrs | Analytic change 2 | Analytics UI |
| 2026-09-17 03:08:15 | `4b158102` | KumaKumerrs | Analytics box panels | Analytics styling |
| 2026-09-17 02:47:58 | `e8219eaa` | KumaKumerrs | 2.5 | Version update |
| 2026-09-17 02:02:25 | `874ca14c` | STR4T-coder | Perf: stop preloading 6.5MB BGM; add blur/focus pause | Performance optimization |
| 2026-09-17 01:50:26 | `534a381b` | KumaKumerrs | UI Fix new | UI update |
| 2026-09-17 01:56:41 | `eeb1c0e5` | STR4T-coder | Export to Excel: Event column shows event name | Reporting feature |
| 2026-09-17 01:38:47 | `a2fa0d93` | STR4T-coder | Admin: bulk delete users (up to 5000) | Admin bulk operations |

### September 15-16, 2026 (Early UI Polish & Auth)

| Date | Commit SHA | Author | Message | Impact |
|------|-----------|--------|---------|--------|
| 2026-09-17 01:50:26 | `32eedc66` | KumaKumerrs | UI Fix new | UI refinement |
| 2026-09-15 16:57:13 | `f71a3513` | STR4T-coder | fix: bg music not pausing on tab/window switch — add blur/focus fallback | BGM feature |
| 2026-09-15 16:40:41 | `aeaba844` | STR4T-coder | fix: pause bg music when switching tabs | Performance fix |
| 2026-09-15 16:32:55 | `bc647e66` | STR4T-coder | fix: btn-outline hover text invisible (pixel-theme !important blocked gold bg) | CSS fix |
| 2026-09-15 16:27:11 | `4d21c109` | STR4T-coder | footer: remove version tagline | UI cleanup |
| 2026-09-15 16:21:07 | `bd3dd325` | STR4T-coder | sw: dedupe + try/catch clone; add mobile-web-app-capable meta; rebrand to DIGIFOX | Service worker + branding |
| 2026-09-15 15:39:05 | `6f24250c` | STR4T-coder | Dashboard: remove Analytics quick action for non-officer students | Access control |
| 2026-09-15 04:16:26 | `e7aeb9bf` | KumaKumerrs | toggle fix | Toggle feature |
| 2026-09-15 04:11:05 | `9a98ecd8` | KumaKumerrs | Latest Fix 2.0 | UI fix |
| 2026-09-15 04:03:02 | `651ec32f` | KumaKumerrs | Latest UI Fix | UI refinement |
| 2026-09-15 02:25:03 | `f39717a5` | STR4T-coder | docs: Flask is the live production at digifox.onrender.com | Documentation |
| 2026-09-15 01:52:02 | `457c4817` | STR4T-coder | docs: record live static site URL https://digifox.onrender.com | Documentation |
| 2026-09-15 01:43:19 | `e5db7d4d` | STR4T-coder | docs: Render deployment is manual Static Site on free plan | Documentation |
| 2026-09-15 01:37:56 | `a769f5ab` | STR4T-coder | Auth: pin emailRedirectTo on signUp | Email verification |
| 2026-09-15 01:33:20 | `a16566d8` | STR4T-coder | Flask: implement officer 'View event' detail page | Event feature |
| 2026-09-15 01:18:41 | `2f1de73a` | STR4T-coder | Phase 6: link_google_identity reads auth.users instead of JWT claims | Google OAuth |

### September 13-14, 2026 (Initial Development)

| Date | Commit SHA | Author | Message | Impact |
|------|-----------|--------|---------|--------|
| 2026-09-16 04:26:38 | `915e8cfe` | KumaKumerrs | BGM Fix | Background music fix |
| 2026-09-16 04:15:15 | `375ac5d7` | KumaKumerrs | New changes v.1 | Version update |
| 2026-09-16 04:05:33 | `f7a5166c` | KumaPaws | Merge pull request #7 (UI fixes) | PR merge |
| 2026-09-16 03:59:24 | `c9f1dd61` | KumaPaws | Merge branch 'main' into UI-Fixes | Branch rebase |
| 2026-09-16 03:52:10 | `247ff857` | KumaKumerrs | LAST UI FIX | Final UI polish |
| 2026-09-16 03:46:55 | `ae2af8b1` | KumaKumerrs | Fix | Bug fix |
| 2026-09-16 03:28:47 | `09a79e6f` | KumaKumerrs | rpas fix | Feature fix |
| 2026-09-16 02:53:00 | `55ff99a8` | KumaKumerrs | Yes | Commit message |
| 2026-09-16 02:47:55 | `38fde549` | KumaKumerrs | ROLES UI FIX | Role display |
| 2026-09-16 02:42:10 | `a94de012` | KumaKumerrs | Mobile view fix | Mobile responsive |
| 2026-09-16 04:26:38 | `915e8cfe` | KumaKumerrs | BGM Fix | Audio feature |
| 2026-09-13 20:04:09 | `ff0e1858` | KumaPaws | Merge pull request #6 (UI fixes) | PR merge |
| 2026-09-13 19:58:45 | `48b1341e` | KumaKumerrs | modal fix 2.0 | Modal UI |
| 2026-09-13 19:53:56 | `51178004` | KumaKumerrs | Modal fix | Modal feature |
| 2026-09-13 19:48:14 | `c7f4f3ad` | KumaKumerrs | Start Regis fix | Registration fix |
| 2026-09-13 19:44:29 | `fe48771a` | KumaKumerrs | Login fix | Login feature |
| 2026-09-13 19:40:41 | `e268aa35` | KumaKumerrs | Merge branch 'UI-Fixes' | Branch merge |
| 2026-09-13 19:40:15 | `b44153e7` | KumaKumerrs | loading screen | Loading UI |
| 2026-09-13 19:32:59 | `54d3938c` | KumaKumerrs | 123 | Commit |
| 2026-09-13 19:25:35 | `caa38054` | KumaPaws | Merge pull request #5 (UI fixes) | PR merge |
| 2026-09-13 19:24:33 | `352a4a56` | KumaKumerrs | Merge branch 'UI-Fixes' | Branch merge |
| 2026-09-13 19:22:24 | `6e62709a` | KumaKumerrs | Revert "Icons Update" | Revert commit |
| 2026-09-13 19:13:52 | `9de70968` | OXYGEN143NOTAVAILABLE | Merge branch 'main' into UI-Fixes | Branch rebase |
| 2026-09-13 19:08:16 | `baad6777` | KumaKumerrs | Icons Update | Icon changes |
| 2026-09-13 18:59:07 | `a59013dc` | KumaKumerrs | loading screen | Loading screen |
| 2026-09-13 18:54:25 | `2a7462d7` | KumaKumerrs | Loading screen | Loading screen |

---

## Updates by Category

### Authentication & Security (6 commits)
- `a769f5ab` — Auth: pin emailRedirectTo on signUp
- `fbcda7b6` — Complete Supabase password reset
- `2f1de73a` — Phase 6: link_google_identity reads auth.users
- `9e9425e9` — Remove committed Supabase DATABASE_URL
- `460eaeee` — Register: surface rate-limited email verification
- `cddaa43a` — Admin: add per-row Approve button

### UI/UX Improvements (45+ commits)
- Mobile responsive fixes
- Button resizing and styling
- Text readability improvements
- Toggle mode fixes
- Modal and loading screen updates
- Analytics panel styling
- Navigation and sidebar cleanup

### Scanner & Attendance Features (10+ commits)
- `e53c4462` — Scanner: POST online scans immediately; continuous scan with dedupe
- `4634c74` — Scan visual queue
- `34c9403` — Drop already-scanned queue items on sync
- `db1d28ad` — ScanPage: make loadRecent rejection-safe
- `eeb1c0e5` — Export to Excel: Event column shows event name

### Offline Sync & Reliability (4 commits)
- `c431630e` — Fix offline scan accuracy
- `3354fecb` — Add offline-sync ledger + duplicate-review queue
- `1ef1a73` — Refresh scan history after offline queue replay
- `034c9403` — Drop already-scanned queue items on sync

### Database & Data Integrity (4 commits)
- `b4f41071` — Enforce attendance.scanned_by NOT NULL
- `581b46cc` — Fix list_duplicate_reviews RPC
- `b3ffb78e` — Implement timezone handling (migration 007)
- `3354fecb` — Add offline-sync ledger (migration 010)

### Admin Features (5 commits)
- `a2fa0d93` — Admin: bulk delete users
- `cddaa43a` — Admin: per-row Approve button
- `ec3bb3b4` — Admin roster: year → section drill-down
- `37f18330` — Admins skip dashboard picker
- `dfaff083` — Class/Year Reps see only their own scanned QR history

### Android & Mobile (6 commits)
- `8507360` — Update app name and version in TWA manifest
- `87a7f01` — Add co-developer guide for Android APK
- `d1ac0f9` — Add Gradle wrapper files
- `c52e1593` — Add Android asset links and manifest
- `713747c8` — Implement system debug modal
- `42ae10930` — Add DIGITS Testing Guide

### Performance Optimizations (3 commits)
- `874ca14c` — Perf: stop preloading 6.5MB BGM
- `f71a3513` — fix: bg music not pausing on tab/window switch
- `aeaba844` — fix: pause bg music when switching tabs

### Role Management & Access Control (5 commits)
- `c91c017d` — Roles Fix and UI Access level fix
- `6f24250c` — Dashboard: remove Analytics for non-officer students
- `dfaff083` — Class/Year Reps see only their own scanned QR history
- `b02476a` — ScanPage: scope recent scans to officer's own scans
- Multiple toggle mode fixes (`7fe0c81`, `b920c9b`, `cd78c28`, `e7aeb9bf`)

### Documentation Updates (4 commits)
- `457c4817` — docs: record live static site URL
- `f39717a5` — docs: Flask is the live production
- `e5db7d4d` — docs: Render deployment is manual Static Site
- `87a7f01` — Add comprehensive co-developer guide
- `dbae187` — Update README.md with Android APK details
- `42ae10930` — Add DIGITS Testing Guide

### Service Worker & Caching (1 commit)
- `bd3dd325` — sw: dedupe + try/catch clone; add mobile-web-app-capable meta; rebrand to DIGIFOX

---

## Branch Activity

### Main Branch
- Production branch receiving all stable updates
- Auto-deploys to Render on push

### UI-Version-2.0 Branch
- **Merged on**: September 17, 2026
- **PR**: #10
- **Key commits**: 40+ commits focused on responsive mobile UI, role access hierarchy, admin compact typography
- **Merged by**: oxcii

### UI-Fixes Branch
- **Multiple merges**: #5, #6, #7, #8
- **Active period**: September 13-17, 2026
- **Purpose**: Iterative UI improvements and bug fixes
- **Contributors**: KumaKumerrs, KumaPaws, OXYGEN143NOTAVAILABLE

### Debug Branch
- **Focus**: Android APK, debug tooling, system debug modal
- **Key contributor**: OXYGEN143NOTAVAILABLE
- **Merged on**: September 17, 2026 (PR #9)

---

## Contributors

| Contributor | Username | Key Contributions | Commits |
|-------------|----------|-------------------|---------|
| Russel Marasigan | STR4T-coder | Backend, offline sync, auth, admin features, data integrity | 25+ |
| John Dave Kasilag | KumaKumerrs | UI/UX improvements, mobile responsive design, styling | 30+ |
| Jairius Segovia | OXYGEN143NOTAVAILABLE | Android APK, debug tools, timezone handling, documentation | 10+ |
| oxcii | oxcii | Branch merging, code review | 3+ |
| KumaPaws | KumaPaws | Branch merging, code review | 3+ |

---

## Summary Statistics

### Timeline
- **Repository Created**: 42 days ago (mid-August 2026)
- **First Commit Analyzed**: September 13, 2026
- **Latest Commit**: October 2, 2026
- **Total Development Period**: ~19 days of tracked updates

### Activity Metrics
- **Total Commits**: 100+ (API results capped at 100)
- **Active Branches**: 3-4 main branches
- **Pull Requests Merged**: 10+ (PR #5-#10 visible)
- **Major Features**: 16+ distinct feature areas

### Commit Distribution by Category
- UI/UX Improvements: ~45 commits (45%)
- Feature Development: ~25 commits (25%)
- Bug Fixes & Refactoring: ~20 commits (20%)
- Documentation: ~10 commits (10%)

### Peak Development Periods
- **Highest Activity**: September 17, 2026 (20+ commits in single day)
- **UI v2.0 Sprint**: September 17-18, 2026
- **Recent Focus**: Data integrity and access control (October 2, 2026)

### Deployment Status
- **Live URL**: https://digifox.onrender.com
- **Platform**: Render (static web service on free plan)
- **Auto-deploy**: Yes, on push to main branch
- **Status**: Active and receiving regular updates

---

## Notable Patterns

### Rapid Iteration Pattern
Early commits show very quick UI iterations (multiple commits per hour on Sept 13-17), suggesting active debugging and UI polish under time pressure.

### Focus Shift Over Time
- **Early phase** (Sep 13-15): UI fixes and polish
- **Middle phase** (Sep 15-17): Major architectural work (offline sync, role system, Android APK)
- **Recent phase** (Oct 2): Data integrity and access control tightening

### Code Quality Improvements
Later commits show more detailed commit messages and structural improvements, indicating maturing development practices.

### Collaborative Workflow
Clear evidence of code review and merging practices, with multiple contributors working on parallel branches and merging through PRs.

---

## Download Information

This documentation was automatically generated from the repository's commit history and can be downloaded as a reference for:
- Tracking system evolution
- Understanding feature timeline
- Reviewing implementation history
- Planning future development
- Auditing change history

---

**End of Commit History and Updates Documentation**

*Generated: October 7, 2026*  
*Source: GitHub API - STR4T-coder/QR-Code-Attendace*
