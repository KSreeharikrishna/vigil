import { Camera, Check, CreditCard, ExternalLink, Minus, Plus, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Badge, Button, Card, ErrorText, PageHeader } from '../components/ui'
import { api, type AuthConfig, type Plan, type User } from '../lib/api'
import { fmtDate } from '../lib/format'
import { useAuth, useFetch } from '../lib/state'

const cams = (n: number) => `${n} ${n === 1 ? 'camera' : 'cameras'}`

export default function Billing() {
  const { user, refresh } = useAuth()
  const { data: plans } = useFetch<Plan[]>('/api/billing/plans')
  const { data: cfg } = useFetch<AuthConfig>('/api/auth/config')
  const [params, setParams] = useSearchParams()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const status = params.get('status')
  // Cameras to pay for when choosing a plan.
  const [count, setCount] = useState(1)
  // A new number of cameras for the current plan, while the subscriber is changing it.
  const [newCount, setNewCount] = useState<number | null>(null)

  useEffect(() => {
    if (status !== 'success') return
    // Stripe redirects back before the webhook may have landed; poll briefly.
    let n = 0
    const t = window.setInterval(async () => {
      const u = await refresh()
      if (u?.subscribed || ++n > 10) window.clearInterval(t)
    }, 1500)
    return () => window.clearInterval(t)
  }, [status, refresh])

  const choose = async (plan: string) => {
    setBusy(plan)
    setError('')
    try {
      const r = await api.post<{ url: string | null; user?: User }>('/api/billing/checkout', { plan, cameras: count })
      if (r.url) window.location.href = r.url
      else await refresh()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  const changeCameras = async (cameras: number) => {
    setBusy('cameras')
    setError('')
    try {
      await api.post<{ user: User }>('/api/billing/cameras', { cameras })
      await refresh()
      setNewCount(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  const manage = async () => {
    setBusy('portal')
    setError('')
    try {
      const r = await api.post<{ url: string | null }>('/api/billing/portal')
      if (r.url) window.location.href = r.url
      else await refresh()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const currentPlan = (plans ?? []).find((p) => p.id === user?.plan)
  const tooMany = (p: Plan) => p.max_cameras !== null && count > p.max_cameras
  const legacy = user?.subscribed && user.camera_quantity == null

  return (
    <div>
      <PageHeader title="Subscription" subtitle="You pay per camera. Pick a plan and how many cameras you want to connect. Spaces, rooms and people are unlimited on every plan." />
      {status === 'success' && (
        <div className="mb-5 rounded-2xl bg-emerald-500/10 p-4 text-sm text-emerald-200 ring-1 ring-inset ring-emerald-500/25">
          Payment received. {user?.subscribed ? 'Your plan is active.' : 'Activating your plan…'}
          <button className="ml-2 underline" onClick={() => setParams({})}>Dismiss</button>
        </div>
      )}
      {status === 'cancelled' && <div className="mb-5 rounded-2xl bg-white/5 p-4 text-sm text-slate-300">Checkout was cancelled. You have not been charged.</div>}
      {cfg && !cfg.stripe && cfg.demo_billing && (
        <div className="mb-5 flex items-start gap-3 rounded-2xl bg-amber-500/10 p-4 text-sm text-amber-200 ring-1 ring-inset ring-amber-500/25">
          <Sparkles className="mt-0.5 size-4 shrink-0" />
          Demo mode: Stripe keys aren't configured, so choosing a plan or changing cameras takes effect instantly without payment.
        </div>
      )}
      <ErrorText>{error}</ErrorText>

      {user?.subscribed && (
        <Card className="mb-6 p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <div className="grid size-11 place-items-center rounded-xl bg-brand-500/15 text-brand-300">
              <CreditCard className="size-5" />
            </div>
            <div className="flex-1">
              <p className="flex items-center gap-2 font-semibold text-white">
                {user.plan_name} plan <Badge tone="green" dot>{user.subscription_status}</Badge>
              </p>
              <p className="text-sm text-slate-400">
                {legacy
                  ? `${user.limits?.cameras == null ? 'Unlimited' : `Up to ${user.limits.cameras}`} cameras on your current plan`
                  : `${cams(user.camera_quantity ?? 0)} · $${user.monthly_total}/month`}
                {' · '}
                {user.limits?.retention_days}-day recordings
                {user.current_period_end && ` · renews ${fmtDate(user.current_period_end)}`}
              </p>
            </div>
            <Button variant="secondary" onClick={manage} loading={busy === 'portal'} icon={cfg?.stripe ? <ExternalLink className="size-4" /> : undefined}>
              {cfg?.stripe ? 'Manage billing' : 'Cancel demo plan'}
            </Button>
          </div>
          <div className="mt-5 flex flex-col gap-3 border-t border-white/5 pt-4 sm:flex-row sm:items-center">
            <p className="flex-1 text-sm text-slate-300">
              {legacy
                ? 'Your plan is from before per-camera billing. Choose how many cameras you need to switch to paying per camera.'
                : 'Need more or fewer cameras? The change is prorated on your next invoice.'}
            </p>
            <CameraStepper value={newCount ?? user.camera_quantity ?? 1} max={user.limits?.max_cameras ?? null} onChange={setNewCount} />
            <Button
              disabled={newCount === null || newCount === user.camera_quantity}
              loading={busy === 'cameras'}
              onClick={() => newCount !== null && changeCameras(newCount)}
            >
              {newCount !== null && currentPlan ? `Update to $${currentPlan.price_per_camera * newCount}/month` : 'Update cameras'}
            </Button>
          </div>
        </Card>
      )}

      {!user?.subscribed && (
        <Card className="mb-6 flex flex-col gap-3 p-5 sm:flex-row sm:items-center">
          <div className="grid size-11 place-items-center rounded-xl bg-brand-500/15 text-brand-300">
            <Camera className="size-5" />
          </div>
          <p className="flex-1 text-sm text-slate-300">How many cameras do you want to connect? You can change this any time.</p>
          <CameraStepper value={count} max={null} onChange={setCount} />
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        {(plans ?? []).map((p) => {
          const current = user?.subscribed && user.plan === p.id
          return (
            <Card key={p.id} className={`relative flex flex-col p-6 ${p.id === 'pro' ? 'ring-2 ring-brand-500/50' : ''}`}>
              {p.id === 'pro' && <span className="absolute -top-3 left-6 rounded-full bg-brand-500 px-2.5 py-0.5 text-xs font-medium text-white">Most popular</span>}
              <h3 className="font-semibold text-white">{p.name}</h3>
              <p className="mt-2 text-3xl font-semibold tracking-tight text-white">
                ${p.price_per_camera}
                <span className="text-sm font-normal text-slate-400"> per camera / month</span>
              </p>
              {!user?.subscribed && (
                <p className="mt-1 text-sm text-slate-400">
                  {tooMany(p) ? `Up to ${p.max_cameras} cameras on this plan` : `${cams(count)} = $${p.price_per_camera * count}/month`}
                </p>
              )}
              <ul className="mt-5 flex-1 space-y-2 text-sm text-slate-300">
                {p.features.map((f) => (
                  <li key={f} className="flex items-center gap-2">
                    <Check className="size-4 text-emerald-400" /> {f}
                  </li>
                ))}
              </ul>
              <Button
                className="mt-6"
                variant={current ? 'secondary' : p.id === 'pro' ? 'primary' : 'secondary'}
                disabled={!!current || (user?.subscribed && !!cfg?.stripe) || (!user?.subscribed && tooMany(p))}
                loading={busy === p.id}
                onClick={() => choose(p.id)}
              >
                {current ? 'Current plan' : user?.subscribed && cfg?.stripe ? 'Change in billing portal' : `Choose ${p.name}`}
              </Button>
            </Card>
          )
        })}
      </div>
    </div>
  )
}

function CameraStepper({ value, max, onChange }: { value: number; max: number | null; onChange: (n: number) => void }) {
  const clamp = (n: number) => Math.max(1, max === null ? n : Math.min(max, n))
  return (
    <div className="flex items-center gap-1 rounded-xl bg-white/5 p-1 ring-1 ring-inset ring-white/10">
      <button type="button" aria-label="Fewer cameras" className="grid size-8 place-items-center rounded-lg text-slate-300 hover:bg-white/10 disabled:opacity-40" disabled={value <= 1} onClick={() => onChange(clamp(value - 1))}>
        <Minus className="size-4" />
      </button>
      <input
        type="number"
        min={1}
        max={max ?? undefined}
        value={value}
        aria-label="Number of cameras"
        onChange={(e) => onChange(clamp(Math.floor(Number(e.target.value)) || 1))}
        className="w-16 bg-transparent text-center text-sm font-medium text-white outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
      />
      <button type="button" aria-label="More cameras" className="grid size-8 place-items-center rounded-lg text-slate-300 hover:bg-white/10 disabled:opacity-40" disabled={max !== null && value >= max} onClick={() => onChange(clamp(value + 1))}>
        <Plus className="size-4" />
      </button>
    </div>
  )
}
