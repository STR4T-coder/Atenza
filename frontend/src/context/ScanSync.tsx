import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useAuth } from './AuthContext'
import { flushPendingScans, onNetworkChange, replaySummary, type Outcome } from '../lib/offline'
import { supabase } from '../lib/supabase'
import { useOfflineMode } from '../lib/useOfflineMode'

const network = () => navigator.onLine

function useQueueSync() {
  const { scanner, scanVerified, loading, recovery } = useAuth()
  const uid = scanner?.auth_user_id ?? ''
  const org = scanner?.org_id ?? null
  const officer = scanner?.id ?? null
  const online = useSyncExternalStore(onNetworkChange, network)
  const { enabled, paused, toggle } = useOfflineMode(uid, org, officer)
  const canSend = online && scanVerified && !loading && !recovery && !!uid
  const scope = `${uid}:${org}:${officer}`
  const active = useRef('')
  const running = useRef(new Set<string>())
  const onResult = useRef<((id: string, result: Outcome) => void) | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [revision, setRevision] = useState(0)
  const [message, setMessage] = useState('')

  useLayoutEffect(() => {
    active.current = canSend ? scope : ''
    setSyncing(running.current.has(scope))
    setMessage('')
    return () => { active.current = '' }
  }, [scope, canSend])

  // The camera callback outlives the render that registered it.
  const blocked = useCallback(() => active.current !== scope || !navigator.onLine, [scope])
  const autoPaused = useCallback(() => blocked() || paused(), [blocked, paused])
  const replay = useCallback(async (manual = false) => {
    const stop = manual ? blocked : autoPaused
    if (stop() || running.current.has(scope)) return
    running.current.add(scope)
    setSyncing(true)
    try {
      const run = () => flushPendingScans(supabase, officer, org, uid, stop, (row, result) => {
        if (!blocked()) onResult.current?.(row.id, result)
      })
      const summary = navigator.locks
        ? await navigator.locks.request(`atenza:sync:${import.meta.env.VITE_SUPABASE_URL}:${scope}`, run)
        : await run()
      if (!blocked() && (manual || Object.values(summary).some(Boolean))) setMessage(replaySummary(summary))
    } catch (error) {
      if (!blocked()) setMessage(`Sync interrupted. Retry in Review & sync. ${String(error)}`)
    } finally {
      running.current.delete(scope)
      if (active.current === scope || !active.current) {
        setSyncing(false)
        setRevision(v => v + 1)
      }
    }
  }, [scope, uid, org, officer, autoPaused, blocked])

  useEffect(() => {
    if (!canSend || enabled) return
    const resume = () => { void replay() }
    resume()
    window.addEventListener('focus', resume)
    window.addEventListener('pageshow', resume)
    return () => {
      window.removeEventListener('focus', resume)
      window.removeEventListener('pageshow', resume)
    }
  }, [canSend, enabled, replay])

  return { online, canSend, autoPaused, offlineMode: enabled, toggle, syncing, revision, message, onResult, replay }
}

const ScanSync = createContext<ReturnType<typeof useQueueSync> | null>(null)

export function ScanSyncProvider({ children }: { children: ReactNode }) {
  const sync = useQueueSync()
  return <ScanSync.Provider value={sync}>{children}</ScanSync.Provider>
}

export function useScanSync() {
  const sync = useContext(ScanSync)
  if (!sync) throw Error('Missing ScanSyncProvider')
  return sync
}
