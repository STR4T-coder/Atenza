import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { useAuth } from './AuthContext'
import { onNetworkChange, replaySummary } from '../lib/offline'
import { attendanceQueue } from '../features/attendance/delivery'
import type { DeliveryResult } from '../features/attendance/delivery'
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
  const onResult = useRef<((id: string, result: DeliveryResult) => void) | null>(null)
  const [queueRevision, setQueueRevision] = useState(0)
  const [syncing, setSyncing] = useState(false)
  const [revision, setRevision] = useState(0)
  const [message, setMessage] = useState('')

  useLayoutEffect(() => {
    active.current = canSend ? scope : ''
    setSyncing(false)
    setMessage('')
    return () => { active.current = '' }
  }, [scope, canSend])

  // The camera callback outlives the render that registered it.
  const blocked = useCallback(() => active.current !== scope || !navigator.onLine, [scope])
  const getQueue = useCallback(() => {
    if (!uid || !org || !officer) {
      return null
    }
    return attendanceQueue(supabase, { id: officer, org_id: org, auth_user_id: uid }, {
      blocked, paused,
      changed: () => setQueueRevision(v => v + 1),
      result: (id, outcome) => {
        if (active.current && active.current !== scope) {
          return
        }
        onResult.current?.(id, outcome)
        if (outcome.status === 'synced' || outcome.status === 'duplicate' || outcome.status === 'needs_review') {
          setRevision(v => v + 1)
        }
      },
    })
  }, [uid, org, officer, scope, blocked, paused])
  const replay = useCallback(async (manual = false) => {
    const queue = getQueue()
    if (!queue) {
      return
    }
    let started = false
    try {
      const summary = await queue.replay(manual, () => {
        started = true
        if (!blocked()) {
          setSyncing(true)
        }
      })
      if (summary && !blocked() && (manual || Object.values(summary).some(Boolean))) setMessage(replaySummary(summary))
    } catch (error) {
      if (!blocked()) setMessage(`Sync interrupted. Retry in Review & sync. ${String(error)}`)
    } finally {
      if (started && active.current === scope) {
        setSyncing(false)
      }
    }
  }, [scope, getQueue, blocked])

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

  return { online, canSend, getQueue, queueRevision, offlineMode: enabled, toggle, syncing, revision, message, onResult, replay }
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
