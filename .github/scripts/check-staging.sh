#!/usr/bin/env bash
set -eu
if [[ ${VITE_SUPABASE_URL:-} != 'https://dvnsnsfcltfoysfslxnu.supabase.co' ]]; then
  echo 'STAGING_SUPABASE_URL must match the approved Atenza staging project.' >&2
  exit 1
fi
