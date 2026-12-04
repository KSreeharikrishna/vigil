import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { api, getToken, loadSession, setToken, setUnauthorizedHandler, wsUrl, type User } from './api'

type LiveEvent =
  | { type: 'alert'; alert: { id: number; kind: string; message: string; camera_id: number | null } }
  | { type: 'visit_started' | 'visit_ended'; visit: { id: number; label: string } }
  | { type: 'camera_status'; camera_id: number; online: boolean }
  | { type: 'camera_placement'; camera_id: number; zone_id: number | null; placement: string }

type Session = {
  ready: boolean
  user: User | null
  refresh: () => Promise<User | null>
  signIn: (token: string) => Promise<User | null>
  signOut: () => Promise<void>
  subscribe: (fn: (e: LiveEvent) => void) => () => void
  unread: number
  setUnread: (n: number) => void
}
const Ctx = createContext<Session>(null!)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const [user, setUser] = useState<User | null>(null)
  const [unread, setUnread] = useState(0)
  const listeners = useRef(new Set<(e: LiveEvent) => void>())

  const refresh = useCallback(async () => {
    if (!getToken()) {
      setUser(null)
      return null
    }
    try {
      const u = await api.get<User>('/api/me')
      setUser(u)
      return u
    } catch {
      setUser(null)
      return null
    }
  }, [])

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setToken(null)
      setUser(null)
    })
    loadSession()
      .then(refresh)
      .finally(() => setReady(true))
  }, [refresh])

  const signIn = useCallback(
    async (t: string) => {
      await setToken(t)
      return refresh()
    },
    [refresh],
  )
  const signOut = useCallback(async () => {
    await setToken(null)
    setUser(null)
  }, [])

  // Realtime account events while signed in and subscribed
  useEffect(() => {
    if (!user?.subscribed) return
    let ws: WebSocket | null = null
    let stop = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const connect = () => {
      ws = new WebSocket(wsUrl('/ws/events'))
      ws.onmessage = (m) => {
        const ev = JSON.parse(String(m.data)) as LiveEvent
        if (ev.type === 'alert') setUnread((n) => n + 1)
        listeners.current.forEach((fn) => fn(ev))
      }
      ws.onclose = () => {
        if (!stop) timer = setTimeout(connect, 3000)
      }
    }
    connect()
    api.get<{ unacknowledged: number }>('/api/alerts?limit=1').then((r) => setUnread(r.unacknowledged)).catch(() => {})
    return () => {
      stop = true
      if (timer) clearTimeout(timer)
      ws?.close()
    }
  }, [user?.subscribed, user?.id])

  const subscribe = useCallback((fn: (e: LiveEvent) => void) => {
    listeners.current.add(fn)
    return () => {
      listeners.current.delete(fn)
    }
  }, [])

  return <Ctx.Provider value={{ ready, user, refresh, signIn, signOut, subscribe, unread, setUnread }}>{children}</Ctx.Provider>
}

export const useSession = () => useContext(Ctx)

export function useLiveEvent(fn: (e: LiveEvent) => void) {
  const { subscribe } = useSession()
  const ref = useRef(fn)
  ref.current = fn
  useEffect(() => subscribe((e) => ref.current(e)), [subscribe])
}

export function useFetch<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const load = useCallback(async () => {
    if (!path) return
    try {
      setData(await api.get<T>(path))
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [path])
  const refresh = useCallback(async () => {
    setRefreshing(true)
    await load()
    setRefreshing(false)
  }, [load])
  useEffect(() => {
    load()
  }, [load])
  return { data, error, reload: load, refresh, refreshing, setData }
}
