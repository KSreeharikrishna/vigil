import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { api, wsUrl, type Alert, type User } from './api'

// --- auth ------------------------------------------------------------------------------

type AuthState = { user: User | null; loading: boolean; refresh: () => Promise<User | null>; logout: () => Promise<void> }
const AuthCtx = createContext<AuthState>(null!)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const refresh = useCallback(async () => {
    try {
      const u = await api.get<User>('/api/me')
      setUser(u)
      return u
    } catch {
      setUser(null)
      return null
    } finally {
      setLoading(false)
    }
  }, [])
  const logout = useCallback(async () => {
    await api.post('/api/auth/logout')
    setUser(null)
  }, [])
  useEffect(() => {
    refresh()
    const onUnauth = () => setUser(null)
    window.addEventListener('vigil:unauthorized', onUnauth)
    return () => window.removeEventListener('vigil:unauthorized', onUnauth)
  }, [refresh])
  return <AuthCtx.Provider value={{ user, loading, refresh, logout }}>{children}</AuthCtx.Provider>
}

export const useAuth = () => useContext(AuthCtx)

// --- fetching --------------------------------------------------------------------------

export function useFetch<T>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(!!path)
  const seq = useRef(0)
  const reload = useCallback(async () => {
    if (!path) return
    const n = ++seq.current
    try {
      const d = await api.get<T>(path)
      if (n === seq.current) {
        setData(d)
        setError(null)
      }
    } catch (e) {
      if (n === seq.current) setError((e as Error).message)
    } finally {
      if (n === seq.current) setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps])
  useEffect(() => {
    setLoading(true)
    reload()
  }, [reload])
  return { data, error, loading, reload, setData }
}

// --- realtime account events -----------------------------------------------------------

export type LiveEvent =
  | { type: 'alert'; alert: Pick<Alert, 'id' | 'kind' | 'message' | 'camera_id' | 'zone_id' | 'person_id' | 'created_at'> }
  | { type: 'visit_started' | 'visit_ended'; visit: { id: number; label: string; authorized: boolean; zone_name: string | null } }
  | { type: 'camera_status'; camera_id: number; online: boolean }
  | { type: 'camera_placement'; camera_id: number; zone_id: number | null; placement: string; placed_by: string; moved?: boolean }

type EventsState = { subscribe: (fn: (e: LiveEvent) => void) => () => void; connected: boolean; unread: number; setUnread: (n: number) => void }
const EventsCtx = createContext<EventsState>(null!)

export function EventsProvider({ children }: { children: ReactNode }) {
  const listeners = useRef(new Set<(e: LiveEvent) => void>())
  const [connected, setConnected] = useState(false)
  const [unread, setUnread] = useState(0)

  useEffect(() => {
    let ws: WebSocket | null = null
    let stop = false
    let retry = 1000
    let timer: number | undefined
    const connect = () => {
      ws = new WebSocket(wsUrl('/ws/events'))
      ws.onopen = () => {
        setConnected(true)
        retry = 1000
      }
      ws.onmessage = (m) => {
        const ev = JSON.parse(m.data) as LiveEvent
        if (ev.type === 'alert') setUnread((n) => n + 1)
        listeners.current.forEach((fn) => fn(ev))
      }
      ws.onclose = (e) => {
        setConnected(false)
        if (stop || e.code === 4401 || e.code === 4402) return
        timer = window.setTimeout(connect, retry)
        retry = Math.min(retry * 2, 15000)
      }
    }
    connect()
    api.get<{ unacknowledged: number }>('/api/alerts?limit=1').then((r) => setUnread(r.unacknowledged)).catch(() => {})
    return () => {
      stop = true
      window.clearTimeout(timer)
      ws?.close()
    }
  }, [])

  const subscribe = useCallback((fn: (e: LiveEvent) => void) => {
    listeners.current.add(fn)
    return () => {
      listeners.current.delete(fn)
    }
  }, [])
  return <EventsCtx.Provider value={{ subscribe, connected, unread, setUnread }}>{children}</EventsCtx.Provider>
}

export const useEvents = () => useContext(EventsCtx)

export function useLiveEvent(fn: (e: LiveEvent) => void) {
  const { subscribe } = useEvents()
  const ref = useRef(fn)
  ref.current = fn
  useEffect(() => subscribe((e) => ref.current(e)), [subscribe])
}
