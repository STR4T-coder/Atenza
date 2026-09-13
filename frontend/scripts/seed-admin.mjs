// Seeds a Supabase Auth identity for ADMIN001 and links it to the public.users row.
// Usage: node scripts/seed-admin.mjs (reads SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY from env)
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

const ADMIN_EMAIL = 'admin@digits.edu.ph';
const ADMIN_PASS = 'admin123';
const ADMIN_STUDENT_ID = 'ADMIN001';

const admin = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

const { data: listed } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
const existing = (listed?.users ?? []).find((u) => u.email === ADMIN_EMAIL);
let authUserId = existing?.id;

if (!authUserId) {
  const { data, error } = await admin.auth.admin.createUser({
    email: ADMIN_EMAIL,
    password: ADMIN_PASS,
    email_confirm: true,
  });
  if (error) {
    console.error('createUser failed:', error.message);
    process.exit(1);
  }
  authUserId = data.user.id;
  console.log('Created auth user', authUserId, ADMIN_EMAIL);
} else {
  console.log('Auth user already exists', authUserId);
}

const { data: profile, error: profErr } = await admin
  .from('users')
  .select('id, student_id, auth_user_id')
  .eq('student_id', ADMIN_STUDENT_ID)
  .maybeSingle();

if (profErr) {
  console.error('Select profile failed:', profErr.message);
  process.exit(1);
}
if (!profile) {
  console.error('No local profile for', ADMIN_STUDENT_ID);
  process.exit(1);
}

if (profile.auth_user_id !== authUserId) {
  const { error: updErr } = await admin
    .from('users')
    .update({ auth_user_id: authUserId, is_verified: 1, email_verified_at: new Date().toISOString() })
    .eq('id', profile.id);
  if (updErr) {
    console.error('Update profile failed:', updErr.message);
    process.exit(1);
  }
  console.log(`Linked auth ${authUserId} -> users.id ${profile.id}`);
} else {
  console.log('Already linked');
}

console.log('Done. Login: ', ADMIN_EMAIL, '/', ADMIN_PASS);