# DIGITS Fully Offline Attendance Plan

## 1. Goal

Build an Android client that can capture attendance without an internet connection while preserving scan accuracy, preventing duplicates, and synchronizing safely when connectivity returns.

The target is:

> Fully offline attendance capture with authoritative server synchronization and administrator review after reconnection.

The target is not an offline copy of the entire cloud system. Email, cross-device synchronization, cloud notifications, reports generated from all devices, and final server authorization require connectivity and are processed when the device reconnects.

## 2. Current Baseline

The current production system is the Flask application deployed at `https://digifox.onrender.com`.

```text
Current APK: Android TWA -> Flask on Render -> Supabase PostgreSQL
```

The current TWA can cache the web shell and queue some scans, but it cannot reliably cache roster, event, role, and permission data for a complete offline workflow. It also cannot provide a robust encrypted local database by itself.

The existing code already provides:

- IndexedDB scan queuing
- Reconnect and periodic queue replay in the Flask scanner
- Server-side event/session/date validation
- Database duplicate protection through an attendance unique index
- Original timestamps during batch replay

The existing code does not yet provide:

- Durable local duplicate detection
- Offline roster/event/role snapshots with expiration
- Duplicate-attempt audit records and admin review
- Consistent original timestamp handling on every sync path
- A native encrypted local data store

## 3. Architecture Decision

### Recommended target

Build the Android client as a Capacitor application using the React frontend as the Android UI and a local SQLite database for offline state.

```text
Capacitor Android app
  -> encrypted local SQLite database
  -> offline attendance engine
  -> sync queue
  -> Flask synchronization API
  -> Supabase PostgreSQL
  -> admin notifications and review dashboard
```

The Flask application remains the server authority during the migration. The Android app must not contain `DATABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, SMTP credentials, or any server secret.

### Why the current TWA is not enough

A TWA can display the hosted web app and use browser storage, but it does not give the application a dependable native database, native encryption boundary, or guaranteed offline access to all required server data. Extending the TWA alone would make offline behavior fragile and difficult to test.

### Authentication decision

Offline unlock is allowed only for a user who previously authenticated online on that device. The app stores an encrypted device-bound offline credential or refresh capability, never a plaintext password.

New login, password reset, account linking, role changes, and account recovery require connectivity.

## 4. Data Model

### 4.1 Local SQLite tables

The Android client should contain these local tables:

#### `offline_session`

- `profile_id`
- `student_id`
- `display_name`
- `roles_json`
- `permissions_json`
- `last_server_time`
- `last_snapshot_at`
- `expires_at`
- `device_id`
- `revoked_at`

#### `cached_events`

- `event_id`
- `event_name`
- `event_date`
- `status`
- `venue`
- AM/PM session flags and time windows
- `server_updated_at`
- `expires_at`

#### `cached_students`

- `student_id`
- `student_name`
- `section`
- `year_level`
- `is_active`
- `is_verified`
- `server_updated_at`
- `expires_at`

Only the roster assigned to the officer's allowed scope should be cached.

#### `attendance_queue`

- `client_scan_id` UUID primary key
- `student_id`
- `event_id`
- `session_type`
- `attendance_date`
- `scanned_at_device`
- `scanned_at_utc`
- `timezone_offset`
- `server_time_at_snapshot`
- `device_id`
- `officer_profile_id`
- `qr_payload_hash`
- `local_status`: `pending`, `syncing`, `synced`, `duplicate`, `rejected`, `suspicious`
- `server_record_id`
- `last_error`
- `attempt_count`
- `created_at`
- `updated_at`

Add a local unique key on:

```text
student_id + event_id + session_type + attendance_date
```

This prevents the same logical attendance record from being queued twice on one device.

#### `duplicate_attempt_queue`

- `duplicate_attempt_id` UUID primary key
- `client_scan_id`
- student/event/session identifiers
- original local scan time
- duplicate attempt time
- officer profile ID
- device ID
- reason
- sync status
- server review ID

This preserves duplicate attempts instead of silently deleting them.

### 4.2 Server tables

Add a numbered migration under `frontend/supabase/migrations/` and the equivalent Flask-compatible schema change if the Flask database initialization remains in use.

#### `attendance_sync_attempts`

Stores every accepted, duplicate, rejected, or suspicious synchronization attempt.

Recommended columns:

- `attempt_id UUID PRIMARY KEY`
- `client_scan_id UUID NOT NULL UNIQUE`
- `student_id`
- `event_id`
- `session_type`
- `attendance_date`
- `client_scanned_at TIMESTAMPTZ`
- `received_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- `officer_id`
- `device_id`
- `result`
- `reason`
- `attendance_record_id`
- `review_status`
- `created_at`

#### `duplicate_scan_reviews`

Stores duplicate attempts that administrators must review.

Recommended columns:

- `review_id UUID PRIMARY KEY`
- `client_scan_id UUID`
- `student_id`
- `event_id`
- `session_type`
- `attendance_date`
- `existing_record_id`
- `attempted_at TIMESTAMPTZ`
- `existing_scan_time TIMESTAMPTZ`
- `officer_id`
- `device_id`
- `reason`
- `status`: `pending`, `confirmed_duplicate`, `dismissed`, `needs_correction`
- `reviewed_by`
- `reviewed_at`
- `review_notes`
- `created_at`

Add indexes for:

- `duplicate_scan_reviews(status, created_at DESC)`
- `duplicate_scan_reviews(event_id, attendance_date)`
- `attendance_sync_attempts(client_scan_id)`
- `attendance_sync_attempts(officer_id, created_at DESC)`

The existing attendance unique index must be explicitly represented in the migration source of truth:

```sql
CREATE UNIQUE INDEX IF NOT EXISTS attendance_scan_unique
ON public.attendance(student_id, event_id, session_type, attendance_date);
```

## 5. Time Accuracy Rules

### Capture

At scan time, capture:

- Device local timestamp
- UTC timestamp
- Time-zone offset
- Last trusted server timestamp
- Clock offset from the last online synchronization
- Device ID

### Validation

While online, calculate the device clock offset from server time.

While offline:

- Use the device timestamp adjusted by the last trusted offset.
- Preserve the original timestamp through the entire queue and sync process.
- Reject or mark scans suspicious when the device clock moves beyond a configured tolerance, such as five minutes.
- Mark scans captured after cached event expiration as rejected or requiring review.

The server must validate `client_scanned_at`, not replace it with `received_at`. `received_at` is stored separately for audit purposes.

The normal Flask `/api/scan-qr` endpoint and batch endpoint must use the same timestamp validation path. The fallback individual endpoint must not replace an offline scan time with `datetime.now()`.

## 6. Scan Processing

### Online scan

1. Read and validate the QR payload.
2. Load current event, roster, and role data.
3. Capture timestamp and generate `client_scan_id`.
4. Submit to the server.
5. Server validates permissions, event date, session window, and duplicate key.
6. Show accepted, duplicate, rejected, or suspicious result.
7. Store the result locally for history.

### Offline scan

1. Confirm the officer has an unexpired offline session.
2. Confirm the event and roster exist in the local snapshot.
3. Validate the QR payload locally.
4. Validate event date and session window using trusted clock offset.
5. Check the local logical uniqueness key.
6. If new, insert into `attendance_queue`.
7. If duplicate locally, insert a `duplicate_attempt_queue` record and show the duplicate state.
8. Never claim that an offline record is server-synchronized.

## 7. Synchronization Contract

Use one idempotent synchronization endpoint. The current batch endpoint can be extended, or a new endpoint can be added:

```http
POST /api/attendance/sync
```

Request:

```json
{
  "device_id": "device-uuid",
  "snapshot_version": "server-version",
  "scans": [
    {
      "client_scan_id": "uuid",
      "student_id": "1234567",
      "event_id": "EVT-...",
      "session_type": "am_in",
      "attendance_date": "2026-09-18",
      "client_scanned_at": "2026-09-18T08:12:04+08:00",
      "device_id": "device-uuid",
      "officer_id": 123
    }
  ],
  "duplicate_attempts": []
}
```

Response per item:

```json
{
  "client_scan_id": "uuid",
  "result": "accepted | duplicate | rejected | suspicious",
  "server_record_id": "ATT-...",
  "review_id": "uuid",
  "reason": null
}
```

The endpoint must be idempotent by `client_scan_id`. Retrying the same request must never create another attendance record or another duplicate-review record.

Synchronization behavior:

- `accepted`: mark local scan synced.
- `duplicate`: mark local scan duplicate and retain the review result.
- `rejected`: retain the record with reason for user/admin visibility.
- `suspicious`: create or update a review record.
- Network/server failure: keep the item pending for retry.

## 8. Duplicate Review And Notifications

When the server receives a duplicate attempt:

1. Keep the original attendance record unchanged.
2. Insert one idempotent `attendance_sync_attempts` row.
3. Insert one `duplicate_scan_reviews` row.
4. Create an admin notification linked to the review.
5. Show the review in the Admin dashboard.

The Admin dashboard should provide:

- Pending duplicate count
- Filters for event, date, student, officer, and status
- Original scan time versus duplicate attempt time
- Device and online/offline origin
- Review notes
- Actions: confirm duplicate, dismiss, or mark needs correction

Notifications must be deduplicated by review ID. Replaying the same offline queue must not send repeated notifications.

## 9. Snapshot And Expiration Rules

Before going offline, the officer must explicitly refresh offline data.

The refresh operation downloads:

- Assigned events
- Session windows and event statuses
- Allowed student roster
- Officer role and permission snapshot
- Trusted server time
- Snapshot version and expiration time

Suggested defaults:

- Officer session: 24 hours
- Event snapshot: until the event date ends plus 24 hours
- Student roster: 24 hours
- Permission snapshot: 12 hours

These values should be configurable and visible in the offline status screen.

When snapshots expire:

- Existing pending scans remain available for synchronization.
- New scans are blocked or marked suspicious until the device reconnects and refreshes.
- The UI explains exactly which snapshot expired.

## 10. Security Requirements

- Encrypt the local SQLite database.
- Store offline unlock material in Android Keystore.
- Bind offline data to a device ID.
- Clear or revoke offline sessions on account logout when online.
- Provide an admin/device revocation mechanism.
- Never store plaintext passwords.
- Never package server secrets in the APK.
- Do not trust client timestamps without recording clock offset and review data.
- Keep RLS enabled on new Supabase tables.
- Restrict duplicate-review reads and updates to admins.
- Use `SECURITY DEFINER` only where necessary and explicitly validate authorization in the function.
- Add rate limiting to synchronization and authentication endpoints.

The current debug endpoint's development-only hardcoded password must be removed before production release.

## 11. Implementation Phases

### Phase 0: Freeze and baseline

- Confirm Flask remains the production web authority.
- Confirm the React SPA is the Android client target.
- Record current migration state and live database indexes.
- Add integration fixtures for accepted, duplicate, offline, and clock-skew scans.

Exit criteria: baseline tests pass and the current APK remains installable.

### Phase 1: Server contract and database

- Add the synchronization-attempt and duplicate-review migrations.
- Add the attendance unique index to migration source.
- Add RLS policies and admin-only review RPCs.
- Implement idempotent sync endpoint.
- Make Flask online and batch endpoints share timestamp validation.
- Record duplicate attempts and create admin notifications.

Exit criteria: API tests prove accepted, duplicate, rejected, retry, and replay behavior.

### Phase 2: Local Android storage

- Add Capacitor and Android project integration to the React client.
- Add encrypted SQLite storage.
- Implement snapshot download and expiration.
- Implement offline session unlock.
- Implement durable local uniqueness and duplicate-attempt queue.

Exit criteria: airplane-mode tests can load assigned event data and capture scans without network.

### Phase 3: Offline scan engine

- Move scan validation into a shared service used by online and offline modes.
- Preserve timestamps and clock offsets.
- Implement pending/synced/duplicate/rejected/suspicious states.
- Add visible offline status and queue screens.

Exit criteria: repeated offline scans behave deterministically and no scan is falsely reported as synchronized.

### Phase 4: Admin review workflow

- Add duplicate-review dashboard.
- Add filters and review actions.
- Add notification links and unread counts.
- Add audit logging for every review decision.

Exit criteria: an offline duplicate produces exactly one review item and one admin notification after replay.

### Phase 5: Device testing and hardening

- Test airplane mode, reconnect, app kill, device restart, clock changes, expired snapshots, duplicate retries, and simultaneous devices.
- Test camera permission and QR parsing on physical devices.
- Encrypt and wipe local data on logout/revocation.
- Remove development-only debug credentials.
- Run Supabase security advisors and RLS verification.

Exit criteria: all acceptance tests pass on at least two physical Android devices.

### Phase 6: Release and migration

- Publish the Android app as a separate beta package or controlled beta release.
- Keep the current TWA available during the migration.
- Monitor sync failures, duplicate reviews, stale snapshots, and rejected scans.
- Only retire the TWA after the offline client is stable.

## 12. Test Matrix

### Time accuracy

- Online scan uses server-validated client time.
- Offline scan preserves original device time through replay.
- Sync time differs from scan time without overwriting it.
- Clock drift creates a suspicious result.
- Event-date boundary is enforced.
- AM/PM cutoff and late status remain correct.

### Duplicates

- Duplicate scan is blocked locally.
- Duplicate scan is blocked server-side.
- Two devices scanning offline create one attendance record after sync.
- Replaying the same queue twice is idempotent.
- Exactly one admin review and notification are created.

### Offline lifecycle

- Download snapshot online.
- Scan in airplane mode.
- Kill and restart app while scans are pending.
- Reconnect and synchronize.
- Expire event, roster, and role snapshots.
- Revoke the device session.
- Confirm pending scans remain auditable after rejection.

### Security

- APK contains no server secrets.
- Non-admin users cannot read or update duplicate reviews.
- Invalid sync payloads are rejected.
- RLS and RPC authorization tests pass.
- Local database cannot be opened without device authentication.

## 13. Definition Of Done

The offline attendance release is complete only when:

- An authenticated officer can refresh data online and scan assigned students offline.
- Every scan retains its original timestamp, time zone, device, and sync metadata.
- Local and server duplicate protection both work.
- Duplicate attempts generate one review record and one admin notification.
- Admins can inspect and resolve duplicate attempts.
- Expired snapshots prevent unsafe new scans.
- App restart does not lose pending records.
- Server synchronization is idempotent.
- RLS, security, and migration checks pass.
- Two physical-device offline tests pass.
- The production TWA remains available until the new client is proven stable.
