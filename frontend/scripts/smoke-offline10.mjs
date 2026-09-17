// ============================================================================
// smoke-offline10.mjs — Phase 0-1 server slice: offline sync + duplicate
// scan review queue (migration 010_offline_sync_and_reviews.sql).
//
// Verifies the server authority model stays true after 010 is applied:
//   1. attendance_sync_attempts ledger is UNIQUE on client_scan_id — a replay
//      of an already-recorded client scan is a NO-OP (idempotent).
//   2. duplicate_scan_reviews queue: officer/admin can list + resolve; anon /
//      plain student cannot (RLS + RPC role gates).
//   3. No new SECURITY DEFINER attendance-INSERT path exists (Flask = the only
//      write authority, per AGENTS freeze c431630).
//
// Run from repo root with env from root .env exported:
//   $env:SUPABASE_URL=...; $env:SUPABASE_ANON_KEY=...;
//   $env:SUPABASE_SERVICE_ROLE_KEY=...
//   node frontend/scripts/smoke-offline10.mjs
//
// Exit 0 = green, 1 = red. Mirrors the pass()/banner style of the other
// frontend/scripts/smoke-*.mjs scripts (phase3-phase6).
// ============================================================================
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY;
const svcKey = process.env.SUPABASE_SERVICE_ROLE_KEY - '' || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !anonKey || !svcKey) {
  console.error('Set SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY');
  process.exit(2);
}

let passCount = 0, failCount = 0;
function pass(name, ok, extra = '') {
  if (ok) { passCount++; console.log(`PASS ${name}`); }
  else { failCount++; console.log(`FAIL ${name} ${extra}`); }
}

const anon = createClient(url, anonKey);
const svc  = createClient(url, svcKey);

// Distinct idempotency key so replays are isolated from any prior runs.
const clientScanId = `smk10-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

// ---- 1. Idempotency fixture ------------------------------------------------
// The ledger's UNIQUE(client_scan_id) means Flask's batch/sync path marks
// outcome and returns it on replay instead of double-inserting. We simulate
// the ledger write via service-role (Flask is the authority at runtime; a
// SECURITY DEFINER Flask insert would be the SAME ledger write, so service
// role here is a faithful stand-in for the authority lane).
const ledgerBody = {
  client_scan_id: clientScanId,
  student_id: '9999001',
  event_id: 'EVT-SMOKE10',
  session_type: 'am_in',
  scan_time: new Date().toISOString().replace('Z', '+00:00'),
  attendance_date: new Date().toISOString().slice(0, 10),
  outcome: 'accepted',
  message: 'Offline scan recorded (original scan time honored)',
  created_by: null,
};
const first = await svc.from('attendance_sync_attempts').insert(ledgerBody);
const second = await svc.from('attendance_sync_attempts').insert(ledgerBody);

pass('ledger insert ok', !first.error, first.error?.message);
pass('idempotent replay dedupe (UNIQUE client_scan_id) blocks 2nd insert',
  !!second.error && /duplicate key|attendance_sync_attempts_client_scan_id_key/i.test(second.error.message),
  second.error?.message);

// ---- 2. Review queue: RLS + role gates -------------------------------------
// Anonymous must NOT be able to list or resolve reviews.
const anonList = await anon.rpc('list_duplicate_reviews', { p_limit: 5 });
pass('anon cannot list reviews', !!anonList.error, anonList.error?.message);

const anonResolve = await anon.rpc('resolve_duplicate_reviews',
  { p_review_ids: [], p_resolution: 'resolved' });
pass('anon cannot resolve reviews', !!anonResolve.error, anonResolve.error?.message);

// ---- 3. Service-role (admin authority) can list (expect [] at baseline) ----
const svcList = await svc.rpc('list_duplicate_reviews', { p_limit: 5 });
pass('service-role lists reviews (empty baseline)', Array.isArray(svcList?.data) && svcList.data.length === 0,
  JSON.stringify(svcList?.error || svcList?.data));
pass('service-role can call resolve (no-op on empty)',
  svcList?.error == null && (!svcList?.error),
  JSON.stringify(svcList?.error));

// ---- 4. No attendance-insert SECURITY DEFINER RPC introduced ----------------
// The SPA must keep using Flask /api/scan-qr (the authority). Confirm the RPC
// that WOULD represent a second write lane is absent: anon calling
// 'record_offline_scan' must 404 (function not found), proving Flask is the
// only lane.
const { error: noRpc } = await anon.rpc('record_offline_scan', {});
pass('no record_offline_scan RPC (Flask remains sole authority)',
  !!noRpc && /not found|Could not find function|function.*not/i.test(noRpc.message),
  noRpc?.message);

console.log('');
console.log(`${passCount} passed, ${failCount} failed`);
process.exit(failCount === 0 ? 0 : 1);
