import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Logo } from '../components/Logo'
import { Button, ErrorText } from '../components/ui'
import { api, type AuthConfig } from '../lib/api'
import { useAuth, useFetch } from '../lib/state'

const errors: Record<string, string> = {
  invalid_state: 'Your sign-in session expired. Please try again.',
  google_failed: 'Google sign-in failed. Please try again.',
  unverified: 'Your Google email address is not verified.',
  access_denied: 'Sign-in was cancelled.',
}

export default function Login() {
  const { user, refresh } = useAuth()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { data: cfg } = useFetch<AuthConfig>('/api/auth/config')
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [passcode, setPasscode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(errors[params.get('error') ?? ''] ?? (params.get('error') ? 'Sign-in failed.' : ''))
  const next = params.get('next') || '/app'

  useEffect(() => {
    if (user) navigate(next.startsWith('/') ? next : '/app', { replace: true })
  }, [user, next, navigate])

  const devLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await api.post('/api/auth/dev-login', { email, name, passcode })
      await refresh()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid min-h-dvh place-items-center px-5 py-10">
      <div className="pointer-events-none fixed inset-0 -z-10 bg-[radial-gradient(50%_40%_at_50%_0%,rgba(99,102,241,0.25),transparent_70%)]" />
      <div className="w-full max-w-sm">
        <Link to="/" className="mb-8 flex items-center justify-center gap-2.5">
          <Logo className="size-10" />
          <span className="text-xl font-semibold tracking-tight">Vigil</span>
        </Link>
        <div className="card p-6 sm:p-7">
          <h1 className="text-center text-xl font-semibold text-white">Welcome back</h1>
          <p className="mt-1 text-center text-sm text-slate-400">Sign in to watch your cameras and logs.</p>
          <div className="mt-6 space-y-4">
            <ErrorText>{error}</ErrorText>
            <a
              href={cfg?.google ? '/api/auth/google/start' : undefined}
              aria-disabled={!cfg?.google}
              className={`flex h-12 w-full items-center justify-center gap-3 rounded-xl bg-white font-medium text-slate-800 shadow transition hover:bg-slate-100 ${cfg?.google ? '' : 'pointer-events-none opacity-50'}`}
            >
              <GoogleIcon /> Continue with Google
            </a>
            {cfg && !cfg.google && (
              <p className="text-center text-xs text-amber-300/90">Google sign-in isn't configured on this server yet. Add the OAuth client ID and secret (see README).</p>
            )}
            {cfg?.dev_login && (
              <>
                <div className="flex items-center gap-3 text-xs text-slate-500">
                  <span className="h-px flex-1 bg-white/10" /> local demo only <span className="h-px flex-1 bg-white/10" />
                </div>
                <form onSubmit={devLogin} className="space-y-3">
                  <input className="input" type="email" required placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
                  <input className="input" placeholder="Your name (optional)" value={name} onChange={(e) => setName(e.target.value)} />
                  {cfg.dev_login_passcode && <input className="input" type="password" required placeholder="Demo passcode" value={passcode} onChange={(e) => setPasscode(e.target.value)} />}
                  <Button type="submit" variant="secondary" className="w-full" loading={busy}>
                    Demo sign-in
                  </Button>
                </form>
              </>
            )}
          </div>
        </div>
        <p className="mt-6 text-center text-xs text-slate-500">By continuing you agree to the <Link to="/terms" className="underline">terms</Link> and <Link to="/privacy" className="underline">privacy policy</Link>: use Vigil only where you have the right to record, and enrol people only with their consent.</p>
      </div>
    </div>
  )
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 48 48" className="size-5" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  )
}
