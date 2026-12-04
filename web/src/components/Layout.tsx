import clsx from 'clsx'
import {
  Bell,
  Building2,
  Download,
  Camera,
  CreditCard,
  Film,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  MonitorPlay,
  Settings,
  ShieldAlert,
  Smartphone,
  Users,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth, useEvents, useLiveEvent, type LiveEvent } from '../lib/state'
import { Avatar } from './ui'
import { Logo } from './Logo'

const nav = [
  { to: '/app', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/app/live', label: 'Live view', icon: MonitorPlay },
  { to: '/app/activity', label: 'Entry & exit log', icon: History },
  { to: '/app/alerts', label: 'Alerts', icon: Bell },
  { to: '/app/recordings', label: 'Recordings', icon: Film },
  { to: '/app/people', label: 'People', icon: Users },
  { to: '/app/spaces', label: 'Spaces & rooms', icon: Building2 },
  { to: '/app/cameras', label: 'Cameras', icon: Camera },
  { to: '/app/billing', label: 'Subscription', icon: CreditCard },
  { to: '/app/account', label: 'Account', icon: Settings },
  { to: '/get-app', label: 'Get the app', icon: Download },
]
const mobileNav = [nav[0]!, nav[1]!, nav[2]!, nav[3]!]

type Toast = { id: number; ev: Extract<LiveEvent, { type: 'alert' }> }

export function AppLayout() {
  const { user, logout } = useAuth()
  const { unread, connected } = useEvents()
  const [more, setMore] = useState(false)
  const [toasts, setToasts] = useState<Toast[]>([])
  const loc = useLocation()
  const navigate = useNavigate()

  useEffect(() => setMore(false), [loc.pathname])

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), [])
  useLiveEvent((ev) => {
    if (ev.type !== 'alert') return
    const id = Date.now() + Math.random()
    setToasts((t) => [...t.slice(-2), { id, ev }])
    window.setTimeout(() => dismiss(id), 8000)
    const urgent = ev.alert.kind === 'intruder' || ev.alert.kind === 'zone_violation'
    if (urgent) beep()
    if (urgent && 'Notification' in window && Notification.permission === 'granted' && document.hidden) {
      new Notification('Vigil alert', { body: ev.alert.message, icon: '/favicon.svg', tag: `alert-${ev.alert.id}` })
    }
  })
  useEffect(() => {
    if ('Notification' in window && Notification.permission === 'default') {
      const ask = () => Notification.requestPermission().catch(() => {})
      window.addEventListener('click', ask, { once: true })
      return () => window.removeEventListener('click', ask)
    }
  }, [])

  const item = (n: (typeof nav)[number], compact = false) => (
    <NavLink
      key={n.to}
      to={n.to}
      end={n.end}
      title={n.label}
      className={({ isActive }) =>
        clsx(
          'group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition',
          compact && 'justify-center xl:justify-start',
          isActive ? 'bg-white/[0.07] text-white' : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-200',
        )
      }
    >
      <n.icon className="size-[18px] shrink-0" />
      <span className={clsx(compact && 'hidden xl:inline')}>{n.label}</span>
      {n.to === '/app/alerts' && unread > 0 && (
        <span className={clsx('ml-auto rounded-full bg-rose-500 px-1.5 text-[10px] font-semibold leading-4 text-white', compact && 'absolute right-1.5 top-1.5 xl:static')}>{unread > 99 ? '99+' : unread}</span>
      )}
    </NavLink>
  )

  return (
    <div className="min-h-dvh">
      {/* Sidebar: icons only on tablets, full on desktop */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[76px] flex-col border-r border-white/[0.06] bg-ink-950/60 px-3 py-5 backdrop-blur-xl md:flex xl:w-64">
        <Link to="/app" className="mb-7 flex items-center justify-center gap-2.5 px-1 xl:justify-start">
          <Logo className="size-8" />
          <span className="hidden text-lg font-semibold tracking-tight text-white xl:inline">Vigil</span>
        </Link>
        <nav className="flex flex-1 flex-col gap-1 overflow-y-auto scrollbar-thin">{nav.map((n) => item(n, true))}</nav>
        <Link to="/camera" className="mb-3 flex items-center justify-center gap-3 rounded-xl border border-brand-500/30 bg-brand-500/10 px-3 py-2.5 text-sm font-medium text-brand-200 hover:bg-brand-500/15 xl:justify-start" title="Use this device as a camera">
          <Smartphone className="size-[18px] shrink-0" />
          <span className="hidden xl:inline">Use as camera</span>
        </Link>
        <div className="flex items-center justify-center gap-3 border-t border-white/[0.06] pt-4 xl:justify-start">
          <Avatar name={user?.name ?? '?'} src={user?.picture || null} size={34} />
          <div className="hidden min-w-0 flex-1 xl:block">
            <p className="truncate text-sm font-medium text-white">{user?.name}</p>
            <p className="truncate text-xs text-slate-500">{user?.plan_name ?? 'No plan'}</p>
          </div>
          <button
            onClick={async () => {
              await logout()
              navigate('/')
            }}
            className="hidden rounded-lg p-2 text-slate-500 hover:bg-white/5 hover:text-white xl:block"
            title="Sign out"
          >
            <LogOut className="size-4" />
          </button>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex h-[calc(3.5rem+env(safe-area-inset-top))] items-center justify-between border-b border-white/[0.06] bg-ink-900/80 px-4 pt-[env(safe-area-inset-top)] backdrop-blur-xl md:hidden">
        <Link to="/app" className="flex items-center gap-2">
          <Logo className="size-7" />
          <span className="font-semibold text-white">Vigil</span>
        </Link>
        <div className="flex items-center gap-2">
          <span className={clsx('size-2 rounded-full', connected ? 'bg-emerald-400' : 'bg-slate-600')} title={connected ? 'Live' : 'Reconnecting'} />
          <Avatar name={user?.name ?? '?'} src={user?.picture || null} size={30} />
        </div>
      </header>

      <main className="px-4 pb-28 pt-5 sm:px-6 md:ml-[76px] md:pb-10 md:pt-8 lg:px-10 xl:ml-64">
        <div className="mx-auto max-w-7xl">
          <Outlet />
        </div>
      </main>

      {/* Mobile bottom tabs */}
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-white/[0.06] bg-ink-900/90 backdrop-blur-xl md:hidden">
        {mobileNav.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => clsx('relative flex flex-col items-center gap-1 py-2.5 text-[10px] font-medium', isActive ? 'text-white' : 'text-slate-500')}>
            <n.icon className="size-5" />
            {n.label.split(' ')[0]}
            {n.to === '/app/alerts' && unread > 0 && <span className="absolute right-[26%] top-1.5 size-2 rounded-full bg-rose-500" />}
          </NavLink>
        ))}
        <button onClick={() => setMore(true)} className="flex flex-col items-center gap-1 py-2.5 text-[10px] font-medium text-slate-500">
          <Menu className="size-5" />
          More
        </button>
      </nav>

      {more && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-ink-950/70 backdrop-blur-sm" onClick={() => setMore(false)} />
          <div className="safe-bottom absolute inset-x-0 bottom-0 rounded-t-3xl border-t border-white/10 bg-ink-850 p-4">
            <div className="mb-3 flex items-center justify-between px-1">
              <p className="font-semibold text-white">Menu</p>
              <button onClick={() => setMore(false)} className="rounded-lg p-1.5 text-slate-400">
                <X className="size-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {nav.slice(4).map((n) => item(n))}
              <Link to="/camera" className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-brand-200">
                <Smartphone className="size-[18px]" /> Use as camera
              </Link>
              <button
                onClick={async () => {
                  await logout()
                  navigate('/')
                }}
                className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-400"
              >
                <LogOut className="size-[18px]" /> Sign out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Alert toasts */}
      <div className="pointer-events-none fixed inset-x-3 top-16 z-50 flex flex-col items-end gap-2 md:right-6 md:top-6 md:left-auto">
        {toasts.map((t) => (
          <AlertToast key={t.id} ev={t.ev} onClose={() => dismiss(t.id)} />
        ))}
      </div>
    </div>
  )
}

function AlertToast({ ev, onClose }: { ev: Extract<LiveEvent, { type: 'alert' }>; onClose: () => void }) {
  const tone = ev.alert.kind === 'intruder' ? 'rose' : ev.alert.kind === 'zone_violation' ? 'amber' : 'slate'
  const title = { intruder: 'Intruder detected', zone_violation: 'Restricted room', camera_offline: 'Camera offline', camera_moved: 'Camera moved', camera_lost: 'Where is this camera?' }[ev.alert.kind]
  return (
    <Link
      to={ev.alert.kind === 'camera_lost' ? '/app/cameras' : '/app/alerts'}
      onClick={onClose}
      className={clsx(
        'pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl border bg-ink-850/95 p-3.5 shadow-2xl backdrop-blur-xl',
        tone === 'rose' && 'border-rose-500/40',
        tone === 'amber' && 'border-amber-500/40',
        tone === 'slate' && 'border-white/10',
      )}
    >
      <div className={clsx('pulse-ring grid size-9 shrink-0 place-items-center rounded-xl', tone === 'rose' ? 'bg-rose-500/20 text-rose-300' : tone === 'amber' ? 'bg-amber-500/20 text-amber-300' : 'bg-white/10 text-slate-300')}>
        <ShieldAlert className="size-5" />
      </div>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-white">{title}</p>
        <p className="text-sm text-slate-300">{ev.alert.message}</p>
      </div>
    </Link>
  )
}

let audio: AudioContext | null = null
function beep() {
  try {
    audio ??= new AudioContext()
    const o = audio.createOscillator()
    const g = audio.createGain()
    o.frequency.value = 880
    g.gain.setValueAtTime(0.08, audio.currentTime)
    g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.35)
    o.connect(g).connect(audio.destination)
    o.start()
    o.stop(audio.currentTime + 0.35)
  } catch {
    /* audio not allowed yet */
  }
}

export function Section({ title, action, children, className }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={className}>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-slate-200">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}
