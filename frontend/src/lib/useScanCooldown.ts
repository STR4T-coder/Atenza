import { useEffect, useRef, useState } from 'react'

export function useScanCooldown() {
  const [seconds, setSeconds] = useState(0)
  const deadline = useRef(0)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  function cooling() { return performance.now() < deadline.current }
  function start() {
    window.clearTimeout(timer.current)
    deadline.current = performance.now() + 3000
    function tick() {
      const remaining = deadline.current - performance.now()
      const count = Math.max(0, Math.ceil(remaining / 1000))
      setSeconds(count)
      if (count) timer.current = window.setTimeout(tick, remaining - (count - 1) * 1000 + 1)
    }
    tick()
  }
  return { seconds, cooling, start }
}
