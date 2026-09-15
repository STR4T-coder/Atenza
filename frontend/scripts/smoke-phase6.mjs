// Smoke test for phase 6: link_google_identity (OAuth profile linking).
// Run from repo root with SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY
// exported from .env:
//   node frontend/scripts/smoke-phase6.mjs
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY;
const svcKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

let passCount = 0, failCount = 0;
function pass(name, ok, extra = '') {
  if (ok) { passCount++; console.log(`PASS ${name}`); }
  else { failCount++; console.log(`FAIL ${name} ${extra}`); }
}

const ADMIN_EMAIL = 'admin@digits.edu.ph';
const MART_EMAIL = `smoke6m-${Date.now()}@digits.edu.ph`;
const MAYA_EMAIL = `smoke6y-${Date.now()}@digits.edu.ph`;
const PWD = 'smoke12345';
const SID_EXACT = '9999101';   // email matches Mart's exactly
const SID_DOMAIN = '9999102';  // same domain, different mailbox
const SID_FOREIGN = '9999103'; // foreign domain -> must be refused
const SID_SPARE = '9999104';   // unclaimed, same domain (second-claim guard)

const anon = createClient(url, anonKey);
const admin = createClient(url, anonKey);
const svc = createClient(url, svcKey);

// 1) unauthenticated call is refused
const { error: notAuthErr } = await anon.rpc('link_google_identity', {
  p_student_id: SID_EXACT, p_email: MART_EMAIL,
});
pass('unauthenticated refused', !!notAuthErr && /Not authenticated/i.test(notAuthErr.message), notAuthErr?.message);

const { error: le } = await admin.auth.signInWithPassword({ email: ADMIN_EMAIL, password: 'admin123' });
pass('admin login', !le, le?.message);
if (le) process.exit(1);

// 2) create two throwaway identities via service role (email_confirm avoids
//    any anon signup rate limits) and sign in as them
const { data: made, error: mErr } = await svc.auth.admin.createUser({
  email: MART_EMAIL, password: PWD, email_confirm: true,
});
pass('service-role createUser mart', !mErr && !!made?.user?.id, mErr?.message);
if (mErr || !made?.user) process.exit(1);
const martUid = made.user.id;
const mart = createClient(url, anonKey);
const { error: ml } = await mart.auth.signInWithPassword({ email: MART_EMAIL, password: PWD });
pass('mart login', !ml, ml?.message);
if (ml) process.exit(1);

const { data: madeMaya, error: yErr } = await svc.auth.admin.createUser({
  email: MAYA_EMAIL, password: PWD, email_confirm: true,
});
pass('service-role createUser maya', !yErr && !!madeMaya?.user?.id, yErr?.message);
if (yErr || !madeMaya?.user) process.exit(1);
const mayaUid = madeMaya.user.id;
const maya = createClient(url, anonKey);
const { error: ya } = await maya.auth.signInWithPassword({ email: MAYA_EMAIL, password: PWD });
pass('maya login', !ya, ya?.message);
if (ya) process.exit(1);

// 3) jwt email mismatch is refused
const { error: mismatchErr } = await mart.rpc('link_google_identity', {
  p_student_id: SID_EXACT, p_email: 'someone-else@example.com',
});
pass('jwt email mismatch refused', !!mismatchErr && /does not match/i.test(mismatchErr.message), mismatchErr?.message);

// 4) create the three unclaimed profiles (admin-only bulk import)
const { data: bulk, error: bulkErr } = await admin.rpc('bulk_import_profiles', {
  p_rows: [
    { student_id: SID_EXACT,   last_name: 'Smoke', first_name: 'Exact',   section: 'AI11', year_level: '1st Year', gender: 'Female', email: MART_EMAIL },
    { student_id: SID_DOMAIN,  last_name: 'Smoke', first_name: 'Domain',  section: 'AI11', year_level: '1st Year', gender: 'Male',   email: 'somebody@digits.edu.ph' },
    { student_id: SID_FOREIGN, last_name: 'Smoke', first_name: 'Foreign', section: 'AI11', year_level: '1st Year', gender: 'Male',   email: 'somebody@gmail.com' },
    { student_id: SID_SPARE,   last_name: 'Smoke', first_name: 'Spare',   section: 'AI11', year_level: '1st Year', gender: 'Female', email: 'spare@digits.edu.ph' },
  ],
});
pass('bulk_import test profiles', !bulkErr && bulk?.inserted === 4, bulkErr?.message ?? JSON.stringify(bulk));

// 5) exact email match links
const { data: linkExact, error: linkExactErr } = await mart.rpc('link_google_identity', {
  p_student_id: SID_EXACT, p_email: MART_EMAIL,
});
pass('link exact email', !linkExactErr && linkExact?.linked === true, linkExactErr?.message);
const { data: rowExact } = await admin.from('users').select('auth_user_id, is_verified').eq('student_id', SID_EXACT).maybeSingle();
pass('exact match profile now claimed + verified', rowExact?.auth_user_id === martUid && rowExact.is_verified === 1, JSON.stringify(rowExact));

// 6) same domain, different mailbox also links (via a second identity maya)
const { data: linkDomain, error: linkDomainErr } = await maya.rpc('link_google_identity', {
  p_student_id: SID_DOMAIN, p_email: MAYA_EMAIL,
});
pass('link same-domain mailbox', !linkDomainErr && linkDomain?.linked === true, linkDomainErr?.message);

// 7) foreign domain refused
const { error: linkForeignErr } = await mart.rpc('link_google_identity', {
  p_student_id: SID_FOREIGN, p_email: MART_EMAIL,
});
pass('foreign domain refused', !!linkForeignErr && /No unclaimed profile/i.test(linkForeignErr.message), linkForeignErr?.message);
const { data: rowForeign } = await admin.from('users').select('auth_user_id').eq('student_id', SID_FOREIGN).maybeSingle();
pass('foreign domain row still unclaimed', rowForeign?.auth_user_id === null, JSON.stringify(rowForeign));

// 8) re-link of already-owned profile is idempotent (unique auth_user_id held)
const { data: relink, error: relinkErr } = await mart.rpc('link_google_identity', {
  p_student_id: SID_EXACT, p_email: MART_EMAIL,
});
pass('re-link own profile ok', !relinkErr && relink?.linked === true, relinkErr?.message);

// 9) a second identity (admin) cannot claim the already-claimed profile
const { error: hijackErr } = await admin.rpc('link_google_identity', {
  p_student_id: SID_EXACT, p_email: ADMIN_EMAIL,
});
pass('claim by another identity refused', !!hijackErr && /No unclaimed profile/i.test(hijackErr.message), hijackErr?.message);

// 10) an identity that already owns a profile cannot claim an unclaimed second one
const { error: secondSelfErr } = await mart.rpc('link_google_identity', {
  p_student_id: SID_SPARE, p_email: MART_EMAIL,
});
pass('second profile for same identity refused', !!secondSelfErr && /already linked/i.test(secondSelfErr.message), secondSelfErr?.message);

// cleanup
for (const sid of [SID_EXACT, SID_DOMAIN, SID_FOREIGN, SID_SPARE]) {
  await admin.from('users').delete().eq('student_id', sid);
}
const { error: delErr } = await svc.auth.admin.deleteUser(martUid);
pass('throwaway identity mart removed', !delErr, delErr?.message);
const { error: delErr2 } = await svc.auth.admin.deleteUser(mayaUid);
pass('throwaway identity maya removed', !delErr2, delErr2?.message);
const { count: leftovers } = await admin.from('users').select('id', { count: 'exact', head: true }).ilike('student_id', '999910%');
pass('test profiles cleaned up', (leftovers ?? 0) === 0, `left=${leftovers}`);

console.log(`\nRESULT ${passCount} pass / ${failCount} fail`);
process.exit(failCount ? 1 : 0);