import { ArrowRight, Bell, Building2, Check, Clock, Film, Lock, MapPinned, ScanFace, Smartphone } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Logo } from '../components/Logo'
import type { Plan } from '../lib/api'
import { useAuth, useFetch } from '../lib/state'

const features = [
  { icon: ScanFace, title: 'Knows who is at the door', body: 'Enrol your family, staff or tenants once. Every face on camera is named, or flagged as unknown, in real time.' },
  { icon: MapPinned, title: 'Per-room access rules', body: 'Allow each person into specific rooms only. Step into the server room without clearance and you get an alert.' },
  { icon: Building2, title: 'Houses, rooms and roaming cameras', body: 'Group cameras by room and rooms by house or office. Carry a phone camera to another room and it works out where it is.' },
  { icon: Bell, title: 'Instant intruder alerts', body: 'Unknown faces and restricted-room visits reach your phone and browser in seconds, with a snapshot.' },
  { icon: Clock, title: 'Entry and exit log', body: 'Who came in, where, when they arrived and when they left. Filter, search and export to CSV.' },
  { icon: Film, title: 'Live and recorded footage', body: 'Watch every camera live, or scrub through recordings from the website or the mobile app.' },
  { icon: Smartphone, title: 'Any device is a camera', body: 'Turn a spare phone, laptop or PC webcam into a smart camera by scanning a QR code. No hardware to buy.' },
]

export default function Landing() {
  const { user } = useAuth()
  const { data: plans } = useFetch<Plan[]>('/api/billing/plans')
  const cta = user ? '/app' : '/login'
  return (
    <div className="min-h-dvh overflow-hidden">
      <div className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[720px] bg-[radial-gradient(60%_50%_at_50%_0%,rgba(99,102,241,0.28),transparent_70%)]" />
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <Link to="/" className="flex items-center gap-2.5">
          <Logo className="size-8" />
          <span className="text-lg font-semibold tracking-tight">Vigil</span>
        </Link>
        <nav className="flex items-center gap-1 text-sm sm:gap-3">
          <a href="#features" className="hidden rounded-lg px-3 py-2 text-slate-300 hover:text-white sm:block">Features</a>
          <a href="#pricing" className="hidden rounded-lg px-3 py-2 text-slate-300 hover:text-white sm:block">Pricing</a>
          <Link to="/get-app" className="rounded-lg px-3 py-2 text-slate-300 hover:text-white">Get the app</Link>
          <Link to={cta} className="rounded-xl bg-white px-4 py-2 font-medium text-ink-900 hover:bg-slate-200">
            {user ? 'Open dashboard' : 'Sign in'}
          </Link>
        </nav>
      </header>

      <section className="mx-auto max-w-6xl px-5 pb-20 pt-12 text-center sm:pt-20">
        <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs text-slate-300">
          <span className="size-1.5 rounded-full bg-emerald-400" /> Face recognition security for homes and businesses
        </span>
        <h1 className="mx-auto mt-6 max-w-3xl text-4xl font-semibold tracking-tight text-white sm:text-6xl">
          Know exactly who walks through <span className="bg-gradient-to-r from-brand-300 to-fuchsia-300 bg-clip-text text-transparent">every door</span>.
        </h1>
        <p className="mx-auto mt-5 max-w-2xl text-base text-slate-400 sm:text-lg">
          Vigil turns the cameras you already have into a smart security system. It recognises the people you trust, logs when they come and go, and alerts you the moment a stranger or an unauthorised visitor appears.
        </p>
        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link to={cta} className="inline-flex h-12 items-center gap-2 rounded-xl bg-brand-500 px-6 font-medium text-white shadow-xl shadow-brand-600/30 hover:bg-brand-400">
            Get started <ArrowRight className="size-4" />
          </Link>
          <a href="#pricing" className="inline-flex h-12 items-center rounded-xl border border-white/10 px-6 font-medium text-slate-200 hover:bg-white/5">
            See pricing
          </a>
        </div>
        <HeroMock />
      </section>

      <section id="features" className="mx-auto max-w-6xl px-5 py-16">
        <h2 className="text-center text-2xl font-semibold tracking-tight text-white sm:text-3xl">Everything you need to secure a building</h2>
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((f) => (
            <div key={f.title} className="card p-6">
              <div className="mb-4 grid size-10 place-items-center rounded-xl bg-brand-500/10 text-brand-300">
                <f.icon className="size-5" />
              </div>
              <h3 className="font-semibold text-white">{f.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-400">{f.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="pricing" className="mx-auto max-w-6xl px-5 py-16">
        <h2 className="text-center text-2xl font-semibold tracking-tight text-white sm:text-3xl">Pay per camera</h2>
        <p className="mt-2 text-center text-slate-400">Pick a plan, then pay only for the cameras you connect. Unlimited spaces, rooms and people on every plan. Cancel any time.</p>
        <div className="mt-10 grid gap-4 md:grid-cols-3">
          {(plans ?? []).map((p) => (
            <div key={p.id} className={`card relative flex flex-col p-6 ${p.id === 'pro' ? 'ring-2 ring-brand-500/60' : ''}`}>
              {p.id === 'pro' && <span className="absolute -top-3 left-6 rounded-full bg-brand-500 px-2.5 py-0.5 text-xs font-medium text-white">Most popular</span>}
              <h3 className="font-semibold text-white">{p.name}</h3>
              <p className="mt-3 text-4xl font-semibold tracking-tight text-white">
                ${p.price_per_camera}
                <span className="text-base font-normal text-slate-400"> per camera / month</span>
              </p>
              <ul className="mt-6 flex-1 space-y-2.5 text-sm text-slate-300">
                {p.features.map((f) => (
                  <li key={f} className="flex items-center gap-2">
                    <Check className="size-4 text-emerald-400" /> {f}
                  </li>
                ))}
              </ul>
              <Link to={user ? '/app/billing' : '/login?next=/app/billing'} className={`mt-6 inline-flex h-11 items-center justify-center rounded-xl font-medium ${p.id === 'pro' ? 'bg-brand-500 text-white hover:bg-brand-400' : 'border border-white/10 text-slate-200 hover:bg-white/5'}`}>
                Choose {p.name}
              </Link>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 pb-20">
        <div className="card flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center">
          <div className="grid size-10 place-items-center rounded-xl bg-emerald-500/10 text-emerald-300">
            <Lock className="size-5" />
          </div>
          <div className="flex-1">
            <h3 className="font-semibold text-white">Private by design</h3>
            <p className="text-sm text-slate-400">Each subscriber's cameras, faces, logs and recordings are isolated to their account. Faces are only enrolled with the person's consent, and you can delete everything at any time.</p>
          </div>
        </div>
      </section>

      <footer className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 border-t border-white/[0.06] py-8 text-sm text-slate-500">
        <span>© {new Date().getFullYear()} Vigil</span>
        <Link to="/privacy" className="hover:text-slate-300">Privacy</Link>
        <Link to="/terms" className="hover:text-slate-300">Terms</Link>
      </footer>
    </div>
  )
}

function HeroMock() {
  return (
    <div className="relative mx-auto mt-14 max-w-4xl">
      <div className="card overflow-hidden p-2 sm:p-3">
        <div className="grid gap-2 sm:grid-cols-[1.6fr_1fr] sm:gap-3">
          <div className="relative aspect-video overflow-hidden rounded-xl bg-gradient-to-br from-ink-700 to-ink-950">
            <div className="absolute left-[18%] top-[22%] h-[44%] w-[22%] rounded-lg border-2 border-emerald-400">
              <span className="absolute -top-6 left-0 rounded-md bg-emerald-400 px-1.5 py-0.5 text-[10px] font-semibold text-ink-900">Priya · Staff</span>
            </div>
            <div className="absolute right-[16%] top-[30%] h-[40%] w-[20%] rounded-lg border-2 border-rose-400">
              <span className="absolute -top-6 left-0 rounded-md bg-rose-400 px-1.5 py-0.5 text-[10px] font-semibold text-ink-900">Unknown</span>
            </div>
            <span className="absolute left-3 top-3 flex items-center gap-1.5 rounded-md bg-black/50 px-2 py-1 text-[10px] font-medium text-white"><span className="size-1.5 rounded-full bg-rose-500" /> LIVE · Front door</span>
          </div>
          <div className="flex flex-col gap-2 text-left">
            {[
              ['Unknown person in Front door', 'now', 'rose'],
              ['Priya entered Front door', '1 min ago', 'emerald'],
              ['Arjun left Warehouse', '12 min ago', 'slate'],
              ['Ravi is not allowed in Server room', '1 h ago', 'amber'],
            ].map(([t, w, c]) => (
              <div key={t} className="flex items-center gap-2.5 rounded-xl bg-white/[0.03] p-2.5">
                <span className={`size-2 shrink-0 rounded-full ${c === 'rose' ? 'bg-rose-400' : c === 'emerald' ? 'bg-emerald-400' : c === 'amber' ? 'bg-amber-400' : 'bg-slate-500'}`} />
                <span className="flex-1 truncate text-xs text-slate-200">{t}</span>
                <span className="text-[10px] text-slate-500">{w}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
