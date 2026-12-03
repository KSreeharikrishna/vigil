const timeFmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })
const timeSecFmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
const dateFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })
const fullFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export const fmtTime = (iso: string | null) => (iso ? timeFmt.format(new Date(iso)) : '—')
export const fmtTimeSec = (iso: string | null) => (iso ? timeSecFmt.format(new Date(iso)) : '—')
export const fmtDate = (iso: string | null) => (iso ? dateFmt.format(new Date(iso)) : '—')
export const fmtFull = (iso: string | null) => (iso ? fullFmt.format(new Date(iso)) : '—')

export function fmtDuration(seconds: number): string {
  seconds = Math.max(0, Math.round(seconds))
  if (seconds < 60) return `${seconds}s`
  const m = Math.floor(seconds / 60)
  if (m < 60) return `${m}m ${seconds % 60 ? `${seconds % 60}s` : ''}`.trim()
  const h = Math.floor(m / 60)
  return `${h}h ${m % 60}m`
}

export function since(iso: string, end?: string | null): string {
  const a = new Date(iso).getTime()
  const b = end ? new Date(end).getTime() : Date.now()
  return fmtDuration((b - a) / 1000)
}

export function ago(iso: string | null): string {
  if (!iso) return 'never'
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 45) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return dateFmt.format(new Date(iso))
}

export function isToday(iso: string): boolean {
  return new Date(iso).toDateString() === new Date().toDateString()
}

export function dayLabel(iso: string): string {
  const d = new Date(iso)
  const today = new Date()
  const y = new Date()
  y.setDate(today.getDate() - 1)
  if (d.toDateString() === today.toDateString()) return 'Today'
  if (d.toDateString() === y.toDateString()) return 'Yesterday'
  return new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' }).format(d)
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('')
}

export function bytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}
