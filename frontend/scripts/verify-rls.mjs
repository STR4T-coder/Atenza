// Verifies RLS + RPC behavior through PostgREST exactly as the React app does.
// Usage: node scripts/verify-rls.mjs  (reads SUPABASE_URL + SUPABASE_ANON_KEY from env)
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY;
if (!url || !anonKey) throw new Error('Missing env');

const anon = createClient(url, anonKey);
const check = (label, ok, detail) => console.log(`${ok ? 'PASS' : 'FAIL'}: ${label}${detail ? ' — ' + detail : ''}`);

// 1) anon cannot read users (RLS blocks) or see password_hash
const { data: anonUsers, error: anonUsersErr } = await anon.from('users').select('*').limit(1);
check('anon select users empty', anonUsersErr === null && (anonUsers ?? []).length === 0,
  anonUsersErr ? anonUsersErr.message : `returned ${anonUsers.length} rows`);

// 2) anon rpc helpers return null/false
const { data: anonPid } = await anon.rpc('current_profile_id');
const { data: anonAdmin } = await anon.rpc('current_is_admin');
check('anon current_profile_id null', anonPid === null, `got ${anonPid}`);
check('anon current_is_admin false', anonAdmin === false, `got ${anonAdmin}`);

// 3) anon cannot insert self into users
const { error: anonInsErr } = await anon.from('users').insert({ student_id: '9999999', first_name: 'X', last_name: 'Y', password_hash: 'zz', section: '1st Year' });
check('anon insert users blocked', anonInsErr !== null, anonInsErr?.message ?? 'insert allowed');

// 4) anon cannot run record_scan (SECURITY DEFINER checks profile first)
const { error: anonScanErr } = await anon.rpc('record_scan', { p_student_id: 'ADMIN001', p_event_id: 'NOPE', p_session_type: 'am_in' });
check('anon record_scan blocked', anonScanErr !== null, anonScanErr?.message ?? 'scan allowed');

// 5) authenticated admin login
const { data: auth, error: loginErr } = await anon.auth.signInWithPassword({ email: 'admin@digits.edu.ph', password: 'admin123' });
check('admin sign in', loginErr === null, loginErr?.message ?? 'ok');
if (loginErr) process.exit(1);

const authed = createClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${auth.session.access_token}` } } });

const { data: myProf } = await authed.from('users').select('student_id, is_admin').eq('student_id', 'ADMIN001');
check('authed profile visible', (myProf ?? []).length === 1 && myProf[0].is_admin === 1,
  JSON.stringify(myProf));

const { data: myPid } = await authed.rpc('current_profile_id');
check('authed current_profile_id=772', myPid === 772, `got ${myPid}`);

const { data: canCreate } = await authed.rpc('can_create_events');
check('authed can_create_events=true', canCreate === true, `got ${canCreate}`);

const { data: isOfficer } = await authed.rpc('current_is_officer');
check('authed current_is_officer=false (no officer role)', isOfficer === false, `got ${isOfficer}`);

const { data: evs, error: evErr } = await authed.from('events').select('*').limit(5);
check('authed select events ok', evErr === null, evErr?.message ?? `seen ${(evs ?? []).length} events`);

const { data: roles, error: rolesErr } = await authed.from('officer_roles').select('*').limit(5);
check('admin read officer_roles ok', rolesErr === null, rolesErr?.message ?? JSON.stringify(roles));

process.exit(0);