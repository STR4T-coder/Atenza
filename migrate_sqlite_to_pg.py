"""One-time migration: copy existing SQLite data (data/digits_attendance.db) into Postgres.

Usage:
  $env:DATABASE_URL="postgresql://..." ; chcp 65001 ; $env:PYTHONIOENCODING="utf-8"
  venv/Scripts/python.exe migrate_sqlite_to_pg.py

Re-runnable: drops nothing; inserts are deduped by primary-key-ish columns, so running
twice does not duplicate rows. Run after the app has created the schema in Postgres.
"""
import os
import sqlite3
import psycopg2

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass
import psycopg2.extras

SQLITE_DB = 'data/digits_attendance.db'
DATABASE_URL = os.environ.get('DATABASE_URL')

TABLES = [
    ('users', ['id', 'student_id', 'last_name', 'first_name', 'middle_initial', 'section',
               'year_level', 'gender', 'date_of_birth', 'email', 'contact', 'photo',
               'password_hash', 'is_verified', 'is_active', 'is_admin', 'created_at', 'updated_at']),
    ('officer_roles', ['id', 'user_id', 'role', 'assigned_by', 'assigned_at', 'is_active']),
    ('events', ['id', 'event_id', 'event_name', 'description', 'event_date', 'venue',
                'has_am_session', 'am_timein_start', 'am_timein_cutoff', 'am_timeout_start', 'am_timeout_cutoff',
                'has_pm_session', 'pm_timein_start', 'pm_timein_cutoff', 'pm_timeout_start', 'pm_timeout_cutoff',
                'created_by', 'status', 'created_at']),
    ('attendance', ['id', 'record_id', 'student_id', 'student_name', 'section', 'event_id',
                    'session_type', 'scan_time', 'scanned_by', 'status', 'is_verified', 'created_at']),
    ('attendance_summary', ['id', 'student_id', 'event_id', 'am_status', 'pm_status', 'overall_status',
                            'am_time_in', 'am_time_out', 'pm_time_in', 'pm_time_out', 'updated_at']),
    ('announcements', ['id', 'announcement_id', 'event_id', 'title', 'message', 'priority', 'created_by', 'created_at']),
    ('notifications', ['id', 'user_id', 'type', 'title', 'message', 'link', 'is_read', 'created_at']),
    ('audit_logs', ['id', 'user_id', 'action', 'details', 'ip_address', 'created_at']),
]

# Optional target column -> transform fn (e.g., booleans stored as 0/1 already; nothing to transform)


def main():
    if not os.path.exists(SQLITE_DB):
        print(f"No SQLite DB at {SQLITE_DB} - nothing to migrate.")
        return
    if not DATABASE_URL:
        raise SystemExit("DATABASE_URL is not set.")
    url = DATABASE_URL
    if 'sslmode' not in url and url.startswith(('postgres://', 'postgresql://')):
        _host = url.split('@')[-1].split('?')[0].split(':')[0] if '@' in url else ''
        if _host not in ('localhost', '127.0.0.1', '::1'):
            sep = '&' if '?' in url else '?'
            url = f"{url}{sep}sslmode=require"

    sqlite_conn = sqlite3.connect(SQLITE_DB)
    sqlite_conn.row_factory = sqlite3.Row
    pg_conn = psycopg2.connect(url)
    pg_conn.autocommit = False
    pg_cur = pg_conn.cursor()

    for table, cols in TABLES:
        try:
            sqlite_rows = sqlite_conn.execute(f'SELECT {",".join(cols)} FROM {table}').fetchall()
        except Exception as e:
            print(f"skip {table}: {e}")
            continue
        if not sqlite_rows:
            print(f"{table}: 0 rows")
            continue
        placeholders = ','.join(['%s'] * len(cols))
        insert_sql = (
            f'INSERT INTO {table} ({",".join(cols)}) VALUES ({placeholders}) '
            f'ON CONFLICT DO NOTHING'
        )
        inserted = 0
        skipped = 0
        for r in sqlite_rows:
            try:
                pg_cur.execute(insert_sql, tuple(r[c] for c in cols))
                inserted += pg_cur.rowcount
            except Exception:
                # Orphaned row (FK to deleted user/event) or duplicate -> skip, then rollback
                # so the transaction is not left in an aborted state.
                skipped += 1
                pg_conn.rollback()
        pg_conn.commit()
        print(f"{table}: {len(sqlite_rows)} read, {inserted} inserted, {skipped} skipped (orphan FK / duplicate)")
        # fix serial sequences to continue after explicit ids
        try:
            col = 'id'
            if table in ('users', 'officer_roles', 'events', 'attendance', 'attendance_summary',
                         'announcements', 'notifications', 'audit_logs'):
                pg_cur.execute(f"SELECT setval(pg_get_serial_sequence('{table}', '{col}'), COALESCE((SELECT MAX({col}) FROM {table}), 1), true)")
                pg_conn.commit()
        except Exception as e:
            print(f"  setval {table}: {e}")

    sqlite_conn.close()
    pg_conn.close()
    print("Migration complete.")


if __name__ == "__main__":
    main()