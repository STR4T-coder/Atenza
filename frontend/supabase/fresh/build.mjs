import { readFileSync, writeFileSync } from 'node:fs'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const files = [
  '001_rls_and_functions.sql', '002_admin_and_bulk.sql', '003_allow_null_password_hash.sql',
  '004_announcements.sql', '005_analytics.sql', '006_google_link.sql', '007_role_access.sql',
  '008_one_active_role_per_user.sql', '009_attendance_scan_unique.sql', '009_scan_local_timezone.sql',
  '010_offline_sync_and_reviews.sql', '011_scan_owner_required.sql', '012_admin_bulk_delete.sql',
  '013_delete_event.sql', '014_organizations_foundation.sql', '015_memberships.sql',
  '016_org_scoped_rls.sql', '016b_org_scope_rpcs.sql', '017_provisioning.sql',
  '018_event_gate_admin_tier.sql', '019_sanctions.sql', '021_scan_reconciliation.sql',
  '022_officer_role_self_read.sql', '023_read_indexes.sql', 'permissions.sql',
  '024_profile_registration.sql', '025_scan_codes.sql',
]
const sql = files.map(name => {
  const body = read(name === 'permissions.sql' ? name : '../migrations/' + name).replace(/^(BEGIN|COMMIT);\s*$/gim, '')
  return `-- ${name}\n${body}`
})
writeFileSync(new URL('atenza-init.sql', import.meta.url),
  ['BEGIN;', read('base.sql'), ...sql, 'COMMIT;'].join('\n'))
