// Cross-tenant isolation test for the multi-tenant ("Super Admin") re-architecture.
//
// Creates two THROWAWAY orgs (A + B), one org-admin each, one event each, then
// asserts org A's admin cannot see, update, delete, or write org B's data
// (and vice-versa). Everything is torn down at the end.
//
// EXPECTED BEFORE migration 016 (org-scoped RLS): FAIL — policies are global,
// so admins can read/write across orgs. EXPECTED AFTER 016: all PASS.
//
// Usage (from central_sync or frontend/, env from root .env):
//   node scripts/verify-tenant-isolation.mjs
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY;
const svcKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !anonKey || !svcKey) throw new Error('Missing SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY');

const anon = createClient(url, anonKey);
const service = createClient(url, svcKey, { auth: { autoRefreshToken: false, persistSession: false } });

const tick = Date.now();
const PASS = 'TestIso123!';
const SLUG_A = `test-iso-a-${tick}`;
const SLUG_B = `test-iso-b-${tick}`;
const EMAIL_A = `iso.a.${tick}@example.com`;
const EMAIL_B = `iso.b.${tick}@example.com`;
const SID_A = `9${String(tick).slice(-6)}`;
const SID_B = `8${String(tick).slice(-6)}`;
const EVT_A = `EVT-ISO-A-${tick}`;
const EVT_B = `EVT-ISO-B-${tick}`;

let failures = 0;
const check = (label, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${label}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures++;
};

const state = { orgA: null, orgB: null, userA: null, userB: null, authA: null, authB: null };

async function deleteUsersByIds(ids) {
  if (!ids?.length) return;
  await service.from('attendance').delete().in('student_id', [SID_A, SID_B]);
  await service.from('attendance_summary').delete().in('student_id', [SID_A, SID_B]);
  await service.from('officer_roles').delete().in('user_id', ids);
  await service.from('notifications').delete().in('user_id', ids);
  await service.from('audit_logs').delete().in('user_id', ids);
  await service.from('events').delete().in('created_by', ids);
  await service.from('memberships').delete().in('user_id', ids);
  await service.from('users').delete().in('id', ids);
}

async function deleteOrgsByIds(ids) {
  if (!ids?.length) return;
  await service.from('events').delete().in('org_id', ids);
  await service.from('attendance_summary').delete().in('org_id', ids);
  await service.from('attendance').delete().in('org_id', ids);
  await service.from('announcements').delete().in('org_id', ids);
  await service.from('memberships').delete().in('org_id', ids);
  await service.from('organizations').delete().in('id', ids);
}

// Sweep any leftover fixtures from a prior crashed run.
async function sweep() {
  const { data: oldUsers } = await service.from('users').select('id').like('email', 'iso.%@example.com');
  if (oldUsers?.length) await deleteUsersByIds(oldUsers.map((u) => u.id));
  const { data: oldOrgs } = await service.from('organizations').select('id').like('slug', 'test-iso-%');
  if (oldOrgs?.length) await deleteOrgsByIds(oldOrgs.map((o) => o.id));
  const { data: listed } = await service.auth.admin.listUsers({ page: 1, perPage: 200 });
  for (const u of listed?.users ?? []) {
    if (u.email?.startsWith('iso.')) await service.auth.admin.deleteUser(u.id);
  }
}

async function makeOrg(name, slug) {
  const { data, error } = await service.from('organizations').insert({ name, slug, is_active: true }).select('id').single();
  if (error) throw new Error('org insert: ' + error.message);
  return data.id;
}

async function makeAdmin(email, studentId, orgId, nameTag) {
  const { data: created, error: cErr } = await service.auth.admin.createUser({ email, password: PASS, email_confirm: true });
  if (cErr) throw new Error('createUser: ' + cErr.message);
  const authUserId = created.user.id;
  const { data: prof, error: pErr } = await service.from('users').insert({
    student_id: studentId, last_name: nameTag, first_name: 'Iso', section: 'TEST',
    year_level: 'N/A', gender: 'N/A', email, auth_user_id: authUserId,
    is_admin: 1, is_verified: 1, is_active: 1, org_id: orgId,
  }).select('id').single();
  if (pErr) throw new Error('user insert: ' + pErr.message);
  return { authUserId, profileId: prof.id };
}

async function makeEvent(eventId, name, orgId, createdBy) {
  const { error } = await service.from('events').insert({
    event_id: eventId, event_name: name, event_date: '2026-01-01',
    created_by: createdBy, status: 'upcoming', org_id: orgId,
  });
  if (error) throw new Error('event insert: ' + error.message);
}

async function signIn(email) {
  const c = createClient(url, anonKey);
  const { data, error } = await c.auth.signInWithPassword({ email, password: PASS });
  if (error) throw new Error(`signIn ${email}: ${error.message}`);
  return createClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${data.session.access_token}` } } });
}

async function main() {
  await sweep();

  state.orgA = await makeOrg('TEST-ISOLATION-A', SLUG_A);
  state.orgB = await makeOrg('TEST-ISOLATION-B', SLUG_B);
  const a = await makeAdmin(EMAIL_A, SID_A, state.orgA, 'IsoA');
  const b = await makeAdmin(EMAIL_B, SID_B, state.orgB, 'IsoB');
  state.authA = a.authUserId; state.userA = a.profileId;
  state.authB = b.authUserId; state.userB = b.profileId;

  await makeEvent(EVT_A, 'ISO A event', state.orgA, state.userA);
  await makeEvent(EVT_B, 'ISO B event', state.orgB, state.userB);

  const clientA = await signIn(EMAIL_A);
  const clientB = await signIn(EMAIL_B);

  // 1) events SELECT isolation
  const { data: aSees } = await clientA.from('events').select('event_id, org_id');
  const aIds = (aSees ?? []).map((e) => e.event_id);
  check('A sees its own event', aIds.includes(EVT_A), JSON.stringify(aIds));
  check('A does NOT see B event (SELECT)', !aIds.includes(EVT_B), JSON.stringify(aIds));

  const { data: aPeek } = await clientA.from('events').select('*').eq('event_id', EVT_B);
  check('A cannot fetch B event by id', (aPeek ?? []).length === 0, `rows=${(aPeek ?? []).length}`);

  // 2) events UPDATE isolation
  await clientA.from('events').update({ venue: 'HACKED-BY-A' }).eq('event_id', EVT_B).select();
  const { data: bEvtAfter } = await service.from('events').select('venue').eq('event_id', EVT_B).maybeSingle();
  check('A cannot UPDATE B event', (bEvtAfter?.venue ?? '') !== 'HACKED-BY-A', `venue=${bEvtAfter?.venue}`);

  // 3) events DELETE isolation
  await clientA.from('events').delete().eq('event_id', EVT_B).select();
  const { data: bEvtExists } = await service.from('events').select('event_id').eq('event_id', EVT_B).maybeSingle();
  check('A cannot DELETE B event', !!bEvtExists, bEvtExists ? 'still present' : 'DELETED');

  // 4) cross-org INSERT blocked
  const { error: xInsErr } = await clientA.from('events').insert({
    event_id: `EVT-ISO-HACK-${tick}`, event_name: 'HACK', event_date: '2026-01-01',
    created_by: state.userA, status: 'upcoming', org_id: state.orgB,
  });
  check('A cannot INSERT event into B org', xInsErr !== null, xInsErr?.message ?? 'insert allowed');
  await service.from('events').delete().eq('event_id', `EVT-ISO-HACK-${tick}`);

  // 5) users SELECT isolation (org admin must not enumerate the other org's members)
  const { data: aUsers } = await clientA.from('users').select('student_id');
  const aSids = (aUsers ?? []).map((u) => u.student_id);
  check('A does NOT see B members (users SELECT)', !aSids.includes(SID_B), JSON.stringify(aSids));

  // 6) symmetry: B must not see A's event
  const { data: bSees } = await clientB.from('events').select('event_id');
  const bIds = (bSees ?? []).map((e) => e.event_id);
  check('B sees its own event', bIds.includes(EVT_B), JSON.stringify(bIds));
  check('B does NOT see A event', !bIds.includes(EVT_A), JSON.stringify(bIds));
}

try {
  await main();
} catch (e) {
  console.log('ABORT:', e.message);
  failures++;
} finally {
  try {
    const userIds = [state.userA, state.userB].filter(Boolean);
    await deleteUsersByIds(userIds);
    await deleteOrgsByIds([state.orgA, state.orgB].filter(Boolean));
    for (const id of [state.authA, state.authB].filter(Boolean)) await service.auth.admin.deleteUser(id);
    console.log('cleanup done');
  } catch (e) {
    console.log('cleanup error:', e.message);
  }
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
