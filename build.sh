#!/usr/bin/env bash
# Render build: install Python deps, then build the Astro app (frontend/dist)
# that app.py serves at the site root.
set -euo pipefail

pip install -r requirements.txt

# Astro/Vite inlines these at build time. The anon key is public (it ships in the
# browser bundle by design); the service-role key must NEVER reach the browser.
export VITE_SUPABASE_URL="${VITE_SUPABASE_URL:-${SUPABASE_URL:-https://fhlnfuypgylfabfjjjmz.supabase.co}}"
export VITE_SUPABASE_ANON_KEY="${VITE_SUPABASE_ANON_KEY:-eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZobG5mdXlwZ3lsZmFiZmpqam16Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODkxODkyNDAsImV4cCI6MjEwNDc2NTI0MH0.oQd0GjSfbTdUYYiVIIe2tYVm4f8gDDPMiG0Mvm58qhU}"

cd frontend
npm ci
npm run build
