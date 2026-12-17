import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Html5Qrcode } from 'html5-qrcode'
import { createCameraFilter, type QrPayload } from './qr'

interface CameraHandlers {
  blocked(): boolean
  onStart(): void
  onRead(payload: QrPayload | null): void
  onError(): void
}

export function useQrCamera(handlers: CameraHandlers) {
  const current = useRef(handlers)
  useLayoutEffect(() => { current.current = handlers })
  const [phase, setPhase] = useState<'idle' | 'starting' | 'running'>('idle')
  const scannerRunning = phase !== 'idle'

  useEffect(() => {
    if (!scannerRunning) return
    let active = true
    const camera = new Html5Qrcode('qr-scanner')
    const filter = createCameraFilter()
    const started = camera.start({ facingMode: 'environment' }, { fps: 10, qrbox: (width, height) => {
      const size = Math.min(250, Math.floor(Math.min(width, height) * 0.85))
      return { width: size, height: size }
    } }, text => {
      if (!active) return
      const payload = filter(text, current.current.blocked())
      if (payload !== undefined) current.current.onRead(payload)
    }, () => {}).then(() => {
      if (active) {
        setPhase('running')
      }
    }).catch(() => {
      if (!active) return
      current.current.onError()
      setPhase('idle')
    })
    return () => {
      active = false
      // Permission may still be pending when the officer leaves the page.
      void started.then(async () => {
        if (camera.isScanning) await camera.stop()
      }).catch(() => console.warn('Camera did not stop cleanly.'))
    }
  }, [scannerRunning])

  function startScanner() {
    current.current.onStart()
    setPhase('starting')
  }
  return { phase, scannerRunning, startScanner, stopScanner: () => setPhase('idle') }
}
