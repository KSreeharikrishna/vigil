import Constants from 'expo-constants'
import * as SecureStore from 'expo-secure-store'
import { Platform } from 'react-native'

// Types shared with the web app (see web/src/lib/api.ts)
export type User = {
  id: number
  email: string
  name: string
  picture: string
  plan: string
  plan_name: string | null
  subscribed: boolean
  subscription_status: string
  camera_quantity: number | null
  monthly_total: number | null
  limits: { cameras: number | null; max_cameras: number | null; retention_days: number } | null
}
export type Camera = {
  id: number
  name: string
  zone_id: number | null
  zone_name: string | null
  space_id: number | null
  space_name: string | null
  movable: boolean
  placement: 'placed' | 'unsure' | 'none'
  placed_by: 'user' | 'auto'
  online: boolean
  paired: boolean
  last_seen_at: string | null
  record_mode: string
}
export type Space = { id: number; name: string; address: string; rooms: number; cameras: number }
/** "Home › Kitchen", or the room alone. */
export const roomLabel = (c: { zone_name: string | null; space_name?: string | null }) => (c.zone_name ? `${c.space_name ? `${c.space_name} › ` : ''}${c.zone_name}` : 'No room')
export type Person = { id: number; name: string; role: string; photo_url: string | null; zone_ids: number[]; faces: number }
export type Zone = { id: number; name: string; color: string; space_id: number | null; space_name: string | null }
export type Visit = {
  id: number
  person_id: number | null
  label: string
  zone_name: string | null
  camera_name: string | null
  camera_id: number | null
  authorized: boolean
  entered_at: string
  exited_at: string | null
  last_seen_at: string
  snapshot_url: string | null
  person_photo_url: string | null
}
export type Alert = {
  id: number
  kind: 'intruder' | 'zone_violation' | 'camera_offline' | 'camera_moved' | 'camera_lost'
  message: string
  camera_id: number | null
  camera_name: string | null
  snapshot_url: string | null
  created_at: string
  acknowledged_at: string | null
}
export type Recording = { id: number; camera_id: number | null; camera_name: string | null; started_at: string; ended_at: string; duration: number; mime: string; url: string }
export type Present = { visit_id: number; person_id: number | null; label: string; photo_url: string | null; zone_name: string | null; camera_name: string | null; authorized: boolean; since: string }
export type Overview = {
  cameras: { total: number; online: number }
  people: number
  visits_24h: number
  unknown_24h: number
  alerts_unacknowledged: number
  present: Present[]
  recent_alerts: Alert[]
}
export type AuthConfig = { google: boolean; dev_login: boolean; dev_login_passcode?: boolean }

// --- storage (SecureStore on device, localStorage on web) -------------------------------

const store = {
  get: (k: string) => (Platform.OS === 'web' ? Promise.resolve(globalThis.localStorage?.getItem(k) ?? null) : SecureStore.getItemAsync(k)),
  set: (k: string, v: string) => (Platform.OS === 'web' ? Promise.resolve(globalThis.localStorage?.setItem(k, v)) : SecureStore.setItemAsync(k, v)),
  del: (k: string) => (Platform.OS === 'web' ? Promise.resolve(globalThis.localStorage?.removeItem(k)) : SecureStore.deleteItemAsync(k)),
}

const DEFAULT_URL = (process.env.EXPO_PUBLIC_API_URL || (Constants.expoConfig?.extra?.apiUrl as string) || '').replace(/\/$/, '')

let baseUrl = DEFAULT_URL
let token: string | null = null

export async function loadSession() {
  baseUrl = (await store.get('vigil_server')) || DEFAULT_URL
  token = await store.get('vigil_token')
  return { baseUrl, token }
}
export const getBaseUrl = () => baseUrl
export async function setBaseUrl(url: string) {
  baseUrl = url.trim().replace(/\/$/, '')
  await store.set('vigil_server', baseUrl)
}
export async function setToken(t: string | null) {
  token = t
  if (t) await store.set('vigil_token', t)
  else await store.del('vigil_token')
}
export const getToken = () => token

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

let onUnauthorized: (() => void) | null = null
export const setUnauthorizedHandler = (fn: () => void) => (onUnauthorized = fn)

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (!baseUrl) throw new ApiError(0, 'Set the server address first')
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  let res: Response
  try {
    res = await fetch(baseUrl + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  } catch {
    throw new ApiError(0, `Can't reach ${baseUrl}`)
  }
  if (!res.ok) {
    let msg = `Error ${res.status}`
    try {
      const d = await res.json()
      if (typeof d.detail === 'string') msg = d.detail
    } catch {}
    if (res.status === 401) onUnauthorized?.()
    throw new ApiError(res.status, msg)
  }
  return res.json()
}

export const api = {
  get: <T>(p: string) => request<T>('GET', p),
  post: <T>(p: string, b: unknown = {}) => request<T>('POST', p, b),
  del: <T>(p: string) => request<T>('DELETE', p),
}

/** Signed media links from the API are relative; make them absolute for Image/Video. */
export const mediaUrl = (u: string | null | undefined) => (u ? (u.startsWith('http') ? u : baseUrl + u) : undefined)

export function wsUrl(path: string) {
  const u = baseUrl.replace(/^http/, 'ws')
  const sep = path.includes('?') ? '&' : '?'
  return `${u}${path}${sep}token=${encodeURIComponent(token ?? '')}`
}
