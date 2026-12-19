/**
 * Pull-to-refresh gesture for the Android app.
 *
 * Tracks a one-finger drag while the page is scrolled to the top and calls
 * `onRefresh` when the user releases past a threshold. Used by the APK to
 * trigger a sync; the browser build relies on its refresh button instead.
 */
import { useEffect, useRef, useState } from 'react'

/** Distance in pixels the finger must travel before a refresh is triggered. */
const THRESHOLD = 70
/** Maximum indicator travel, so the pull feels rubber-banded. */
const MAX_DISTANCE = 90

export interface PullToRefresh {
  /** Current indicator height in pixels (0 when idle). */
  distance: number
  /** True while the refresh callback runs. */
  refreshing: boolean
}

/**
 * @param onRefresh async action to run when the pull is released past the threshold
 * @param enabled  false in the browser build, where the gesture is not needed
 */
export function usePullToRefresh(onRefresh: () => Promise<void>, enabled: boolean): PullToRefresh {
  const [distance, setDistance] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const startY = useRef<number | null>(null)
  const pulled = useRef(0)
  const active = useRef(false)
  const refreshingRef = useRef(false)
  const onRefreshRef = useRef(onRefresh)
  onRefreshRef.current = onRefresh

  useEffect(() => {
    if (!enabled) return undefined

    const atTop = () => (window.scrollY ?? document.documentElement.scrollTop ?? 0) <= 0

    const start = (event: TouchEvent) => {
      if (event.touches.length !== 1 || !atTop() || refreshingRef.current) {
        startY.current = null
        return
      }
      startY.current = event.touches[0].clientY
      active.current = false
    }

    const move = (event: TouchEvent) => {
      if (startY.current === null) return
      const delta = event.touches[0].clientY - startY.current
      if (delta <= 0) {
        pulled.current = 0
        setDistance(0)
        return
      }
      if (!atTop()) {
        startY.current = null
        pulled.current = 0
        setDistance(0)
        return
      }
      active.current = true
      pulled.current = Math.min(delta * 0.5, MAX_DISTANCE)
      setDistance(pulled.current)
      if (event.cancelable) event.preventDefault()
    }

    const end = () => {
      if (startY.current === null) return
      const shouldRefresh = active.current && pulled.current >= THRESHOLD
      startY.current = null
      active.current = false
      pulled.current = 0
      setDistance(0)
      if (shouldRefresh) {
        refreshingRef.current = true
        setRefreshing(true)
        void onRefreshRef.current().finally(() => {
          refreshingRef.current = false
          setRefreshing(false)
        })
      }
    }

    window.addEventListener('touchstart', start, { passive: true })
    window.addEventListener('touchmove', move, { passive: false })
    window.addEventListener('touchend', end)
    window.addEventListener('touchcancel', end)
    return () => {
      window.removeEventListener('touchstart', start)
      window.removeEventListener('touchmove', move)
      window.removeEventListener('touchend', end)
      window.removeEventListener('touchcancel', end)
    }
  }, [enabled])

  return { distance, refreshing }
}

/** Threshold exposed for the indicator's progress ring. */
export const PULL_THRESHOLD = THRESHOLD
