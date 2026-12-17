#!/usr/bin/env bash
set -eu
if [[ ! ${VITE_SUPABASE_URL:-} =~ ^https://[a-z0-9]{20}\.supabase\.co$ || ${VITE_SUPABASE_URL:-} == https://wtipcfahcisbbifqtowl.supabase.co || ${VITE_SUPABASE_URL:-} == https://fhlnfuypgylfabfjjjmz.supabase.co ]]; then
  echo 'Set STAGING_SUPABASE_URL to a separate test project.' >&2
  exit 1
fi
