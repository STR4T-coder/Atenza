import { useCallback, useSyncExternalStore } from 'react'

// localStorage broadcasts to other tabs; notify the tab that made the change too.
const change = 'digits:offline-mode'
function subscribe(refresh: () => void) {
  window.addEventListener('storage', refresh)
  window.addEventListener(change, refresh)
  return () => {
    window.removeEventListener('storage', refresh)
    window.removeEventListener(change, refresh)
  }
}

export function useOfflineMode(uid: string, org: number | null, officer: number | null) {
  const key = `digits:offline-mode:${import.meta.env.VITE_SUPABASE_URL}:${uid}:${org}:${officer}`
  // Read at capture time too: a running camera keeps its original callback.
  const paused = useCallback(() => {
    try { return localStorage.getItem(key) === 'on' }
    catch { return true }
  }, [key])
  const enabled = useSyncExternalStore(subscribe, paused)
  function toggle() {
    localStorage.setItem(key, paused() ? 'off' : 'on')
    window.dispatchEvent(new Event(change))
  }
  return { enabled, paused, toggle }
}
