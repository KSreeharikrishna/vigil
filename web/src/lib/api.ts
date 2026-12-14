/** cameras: how many the subscriber pays for (null = no limit). max_cameras: the plan's cap (null = none). */
export type Limits = { cameras: number | null; max_cameras: number | null; retention_days: number }
export type User = {
  id: number
  email: string
  name: string
  picture: string
  plan: string
  plan_name: string | null
  subscription_status: string
  subscribed: boolean
  current_period_end: string | null
  /** cameras paid for; null for subscriptions from before per-camera billing */
  camera_quantity: number | null
  monthly_total: number | null
  limits: Limits | null
}
export type Space = { id: number; name: string; address: string; rooms: number; cameras: number; created_at: string }
export type Zone = { id: number; name: string; color: string; alert_unknown: boolean; space_id: number | null; space_name: string | null }
export type Placement = 'placed' | 'unsure' | 'none'
export type Camera = {
  id: number
  name: string
  zone_id: number | null
  zone_name: string | null
  space_id: number | null
  space_name: string | null
  movable: boolean
  placement: Placement
  placed_by: 'user' | 'auto'
  placed_at: string | null
  record_mode: 'continuous' | 'off'
  device_info: string
  paired: boolean
  online: boolean
  last_seen_at: string | null
  created_at: string
  pairing?: Pairing
}
export type Pairing = { code: string; url: string; expires_at: string }
export type Person = {
  id: number
  name: string
  role: string
  consent: boolean
  photo_url: string | null
  zone_ids: number[]
  faces: number
  created_at: string
}
export type Visit = {
  id: number
  person_id: number | null
  label: string
  zone_id: number | null
  zone_name: string | null
  camera_id: number | null
  camera_name: string | null
  authorized: boolean
  entered_at: string
  exited_at: string | null
  last_seen_at: string
  snapshot_url: string | null
  person_photo_url: string | null
}
export type AlertKind = 'intruder' | 'zone_violation' | 'camera_offline' | 'camera_moved' | 'camera_lost'
export type Alert = {
  id: number
  kind: AlertKind
  message: string
  person_id: number | null
  zone_id: number | null
  zone_name: string | null
  camera_id: number | null
  camera_name: string | null
  visit_id: number | null
  snapshot_url: string | null
  created_at: string
  acknowledged_at: string | null
}
export type Recording = {
  id: number
  camera_id: number | null
  camera_name: string | null
  started_at: string
  ended_at: string
  duration: number
  mime: string
  size: number
  url: string
}
export type Present = {
  visit_id: number
  person_id: number | null
  label: string
  photo_url: string | null
  zone_id: number | null
  zone_name: string | null
  camera_id: number
  camera_name: string | null
  authorized: boolean
  since: string
  last_seen: string
}
export type Overview = {
  cameras: { total: number; online: number }
  people: number
  visits_24h: number
  unknown_24h: number
  alerts_unacknowledged: number
  present: Present[]
  recent_alerts: Alert[]
}
export type Plan = {
  id: string
  name: string
  /** monthly price for one camera */
  price_per_camera: number
  /** most cameras on this plan; null = no cap */
  max_cameras: number | null
  retention_days: number
  features: string[]
}
export type AuthConfig = { google: boolean; dev_login: boolean; dev_login_passcode: boolean; stripe: boolean; demo_billing: boolean }

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method, credentials: 'same-origin', headers: {} }
  if (body instanceof FormData) {
    init.body = body
  } else if (body !== undefined) {
    init.body = JSON.stringify(body)
    ;(init.headers as Record<string, string>)['Content-Type'] = 'application/json'
  }
  const res = await fetch(path, init)
  if (!res.ok) {
    let msg = res.statusText
    try {
      const data = await res.json()
      msg = typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail)
    } catch {
      /* not json */
    }
    if (res.status === 401) window.dispatchEvent(new Event('vigil:unauthorized'))
    throw new ApiError(res.status, msg)
  }
  return res.status === 204 ? (undefined as T) : res.json()
}

export const api = {
  get: <T>(p: string) => request<T>('GET', p),
  post: <T>(p: string, b?: unknown) => request<T>('POST', p, b ?? {}),
  patch: <T>(p: string, b: unknown) => request<T>('PATCH', p, b),
  del: <T>(p: string) => request<T>('DELETE', p),
}

export function wsUrl(path: string): string {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${proto}//${location.host}${path}`
}

export function qs(params: Record<string, string | number | null | undefined>): string {
  const s = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined && v !== '') s.set(k, String(v))
  const out = s.toString()
  return out ? `?${out}` : ''
}
