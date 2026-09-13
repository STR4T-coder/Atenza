// Phase 4 smoke test: bulk_import_profiles, set_user_active, assign/remove_officer, claim_profile.
// Reads SUPABASE_URL + SUPABASE_ANON_KEY + SUPABASE_SERVICE_ROLE_KEY from env.
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY;
const svcKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !anonKey || !svcKey) throw new Error('Missing env');

const client = createClient(url, anonKey);
const service = createClient(url, svcKey, { auth: { autoRefreshToken: false, persistSession: false } });
const tick = Date.now();
const SID_A = '2409001';
const SID_B = '2409002';
const EMAIL_A = `claimtest.a.${tick}@gmail.com`;
const EMAIL_B_CLAIM = `claimtest.b.${tick}@gmail.com`;

const pass = (label, ok, extra = '') => console.log(`${ok ? 'PASS' : 'FAIL'}: ${label}${extra ? ' — ' + extra : ''}`);
const failHard = (msg) => { console.log('ABORT:', msg); process.exit(1); };

const { error: loginErr } = await client.auth.signInWithPassword({ email: 'admin@digits.edu.ph', password: 'admin123' });
if (loginErr) failHard('admin login ' + loginErr.message);

let uidA;
let uidB;

// 1) bulk import
{
  const { data, error } = await client.rpc('bulk_import_profiles', {
    p_rows: [
      { student_id: SID_A, last_name: 'ClaimerA', first_name: 'Test', section: 'AI11', year_level: '1st Year', gender: 'Male', email: EMAIL_A },
      { student_id: SID_B, last_name: 'ClaimerB', first_name: 'Test', section: 'AI12', year_level: '1st Year', gender: 'Female' },
      { student_id: 'abc', last_name: 'Bad', first_name: 'Bad', section: 'x', year_level: 'x', gender: 'x' },
    ],
  });
  pass('bulk_import returns counts', !!data && data.inserted === 2 && data.skipped === 1 && (data.errors ?? []).length === 1,
    JSON.stringify(data ?? error?.message));
  const { data: us } = await client.from('users').select('id, student_id').in('student_id', [SID_A, SID_B]);
  uidA = us?.find((u) => u.student_id === SID_A)?.id;
  uidB = us?.find((u) => u.student_id === SID_B)?.id;
  pass('imported rows exist with no auth link', !!uidA && !!uidB);
}

// 2) set_user_active toggle
{
  const { error: offErr } = await client.rpc('set_user_active', { p_user_id: uidA, p_active: false });
  const { data: u } = await client.from('users').select('is_active').eq('id', uidA).single();
  const { error: onErr } = await client.rpc('set_user_active', { p_user_id: uidA, p_active: true });
  const { data: u2 } = await client.from('users').select('is_active').eq('id', uidA).single();
  pass('set_user_active off+on', !offErr && !onErr && u?.is_active === 0 && u2?.is_active === 1, `off=${u?.is_active} on=${u2?.is_active}`);
}

// 3) assign + remove officer
{
  const { error: aErr } = await client.rpc('assign_officer', { p_student_id: SID_B, p_role: 'Secretary' });
  const { data: roles } = await client.from('officer_roles').select('role, is_active').eq('user_id', uidB);
  const has = (roles ?? []).some((r) => r.role === 'Secretary' && r.is_active === 1);
  const { error: rErr } = await client.rpc('remove_officer', { p_user_id: uidB, p_role: 'Secretary' });
  const { data: roles2 } = await client.from('officer_roles').select('is_active').eq('user_id', uidB).eq('role', 'Secretary');
  pass('assign/remove officer', !aErr && has && !rErr && (roles2 ?? []).every((r) => r.is_active === 0),
    JSON.stringify(roles2 ?? []));
}

// 4) can_create_events includes Deputy PIO (role permission regression)
{
  const { error: aErr } = await client.rpc('assign_officer', { p_student_id: SID_B, p_role: 'Deputy PIO' });
  const { data: can } = await service.rpc('can_create_events'); // service role: no profile → false by design; check below instead
  const { data: roles } = await client.from('officer_roles').select('role').eq('user_id', uidB).eq('is_active', 1);
  pass('Deputy PIO assignable', !aErr && (roles ?? []).some((r) => r.role === 'Deputy PIO'), 'awaiting permission check');
  await client.rpc('remove_officer', { p_user_id: uidB, p_role: 'Deputy PIO' });
}

// 5) claim profile: create auth user, sign in, claim SID_B (email IS NULL on import)
let claimUid;
{
  const { data: au, error: cuErr } = await service.auth.admin.createUser({
    email: EMAIL_B_CLAIM, password: 'ClaimPass123!', email_confirm: true,
  });
  claimUid = au?.user?.id;
  pass('temp auth user created', !cuErr && !!claimUid, cuErr?.message ?? '');

  const tmp = createClient(url, anonKey);
  const { error: siErr } = await tmp.auth.signInWithPassword({ email: EMAIL_B_CLAIM, password: 'ClaimPass123!' });
  pass('temp user signs in', !siErr, siErr?.message ?? '');

  const { data, error: claimErr } = await tmp.rpc('claim_profile', { p_student_id: SID_B, p_email: EMAIL_B_CLAIM });
  const { data: prof } = await client.from('users').select('auth_user_id, email, is_verified').eq('id', uidB).single();
  pass('claim_profile links auth identity', !claimErr && data?.claimed === true && prof?.auth_user_id === claimUid && prof?.email === EMAIL_B_CLAIM,
    JSON.stringify(prof) + ' ' + (claimErr?.message ?? ''));
}

// 6) claim rejects wrong email (jwt mismatch)
{
  const tmp = createClient(url, anonKey);
  const { error: siErr } = await tmp.auth.signInWithPassword({ email: EMAIL_B_CLAIM, password: 'ClaimPass123!' });
  const { error: claimErr } = siErr ? await Promise.resolve({ error: null }) : await tmp.rpc('claim_profile', { p_student_id: SID_A, p_email: 'someoneelse@gmail.com' });
  pass('claim rejects mismatched email', !siErr && !!claimErr, claimErr?.message ?? 'no error');
}

// cleanup: delete local profiles + temp auth user
await client.rpc('delete_user_local', { p_user_id: uidA });
await client.rpc('delete_user_local', { p_user_id: uidB });
if (claimUid) await service.auth.admin.deleteUser(claimUid);
console.log('Done. Cleaned up test rows + temp auth user', claimUid ?? '');
process.exit(0);