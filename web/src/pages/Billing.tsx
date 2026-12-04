import { Check, CreditCard, ExternalLink, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Badge, Button, Card, ErrorText, PageHeader } from '../components/ui'
import { api, type AuthConfig, type Plan, type User } from '../lib/api'
import { fmtDate } from '../lib/format'
import { useAuth, useFetch } from '../lib/state'

export default function Billing() {
  const { user, refresh } = useAuth()
  const { data: plans } = useFetch<Plan[]>('/api/billing/plans')
  const { data: cfg } = useFetch<AuthConfig>('/api/auth/config')
  const [params, setParams] = useSearchParams()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const status = params.get('status')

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
      const r = await api.post<{ url: string | null; user?: User }>('/api/billing/checkout', { plan })
      if (r.url) window.location.href = r.url
      else await refresh()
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

  return (
    <div>
      <PageHeader title="Subscription" subtitle="Choose a plan to unlock live cameras, recognition, alerts and recordings." />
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
          Demo mode: Stripe keys aren't configured, so choosing a plan activates it instantly without payment.
        </div>
      )}
      <ErrorText>{error}</ErrorText>

      {user?.subscribed && (
        <Card className="mb-6 flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
          <div className="grid size-11 place-items-center rounded-xl bg-brand-500/15 text-brand-300">
            <CreditCard className="size-5" />
          </div>
          <div className="flex-1">
            <p className="flex items-center gap-2 font-semibold text-white">
              {user.plan_name} plan <Badge tone="green" dot>{user.subscription_status}</Badge>
            </p>
            <p className="text-sm text-slate-400">
              {user.limits?.cameras == null ? "Unlimited" : user.limits.cameras} cameras · {user.limits?.spaces == null ? "unlimited" : user.limits.spaces} spaces · {user.limits?.people} people · {user.limits?.retention_days}-day recordings
              {user.current_period_end && ` · renews ${fmtDate(user.current_period_end)}`}
            </p>
          </div>
          <Button variant="secondary" onClick={manage} loading={busy === 'portal'} icon={cfg?.stripe ? <ExternalLink className="size-4" /> : undefined}>
            {cfg?.stripe ? 'Manage billing' : 'Cancel demo plan'}
          </Button>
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
                ${p.price}
                <span className="text-sm font-normal text-slate-400">/month</span>
              </p>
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
                disabled={!!current || (user?.subscribed && !!cfg?.stripe)}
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
