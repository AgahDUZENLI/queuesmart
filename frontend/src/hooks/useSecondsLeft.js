import { useEffect, useState } from 'react'

// Seconds until an ISO time, ticking every second (0 once it has passed; null without a time)
function useSecondsLeft(deadline) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!deadline) return undefined
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [deadline])
  if (!deadline) return null
  return Math.max(0, Math.ceil((Date.parse(deadline) - now) / 1000))
}

// 102 -> "1:42"
export function formatSeconds(seconds) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export default useSecondsLeft
