import { CheckCircle2, Download, MonitorSmartphone, PlusSquare, Share, Smartphone } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Logo } from '../components/Logo'
import { Button } from '../components/ui'
import { canPrompt, isAndroid, isIOS, isStandalone, onInstallChange, promptInstall } from '../lib/install'
import { useFetch } from '../lib/state'

type AppInfo = { android_apk: boolean; apk_size: number | null; apk_updated: string | null }

export default function GetApp() {
  const [, force] = useState(0)
  useEffect(() => {
    const off = onInstallChange(() => force((n) => n + 1))
    return () => {
      off()
    }
  }, [])
  const { data: info } = useFetch<AppInfo>('/api/app/info')
  const ios = isIOS()
  const android = isAndroid()
  const installed = isStandalone()

  return (
    <div className="mx-auto max-w-4xl px-5 py-10">
      <div className="pointer-events-none fixed inset-0 -z-10 bg-[radial-gradient(50%_40%_at_50%_0%,rgba(99,102,241,0.22),transparent_70%)]" />
      <Link to="/" className="mb-10 flex items-center gap-2.5">
        <Logo className="size-8" />
        <span className="text-lg font-semibold">Vigil</span>
      </Link>
      <h1 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">Get the Vigil app</h1>
      <p className="mt-2 max-w-2xl text-slate-400">Watch your cameras, get intruder alerts and check the entry log from your phone, tablet or computer. Free, with no app store needed.</p>

      {installed && (
        <div className="mt-6 flex items-center gap-2 rounded-2xl bg-emerald-500/10 p-4 text-sm text-emerald-200 ring-1 ring-inset ring-emerald-500/25">
          <CheckCircle2 className="size-4" /> You're using the installed app.
        </div>
      )}

      <div className="mt-8 grid gap-4 md:grid-cols-2">
        <div className={`card p-6 ${ios ? 'ring-2 ring-brand-500/50' : ''}`}>
          <div className="flex items-center gap-3">
            <div className="grid size-10 place-items-center rounded-xl bg-white/5 text-white"><Smartphone className="size-5" /></div>
            <div>
              <h2 className="font-semibold text-white">iPhone and iPad</h2>
              <p className="text-xs text-slate-500">Install from Safari</p>
            </div>
          </div>
          <ol className="mt-5 space-y-3 text-sm text-slate-300">
            <li className="flex gap-3"><Step n={1} /> <span>Open this page in <b>Safari</b>.</span></li>
            <li className="flex gap-3"><Step n={2} /> <span>Tap <Share className="inline size-4 -translate-y-0.5 text-brand-300" /> <b>Share</b> in the toolbar.</span></li>
            <li className="flex gap-3"><Step n={3} /> <span>Choose <PlusSquare className="inline size-4 -translate-y-0.5 text-brand-300" /> <b>Add to Home Screen</b>, then <b>Add</b>.</span></li>
            <li className="flex gap-3"><Step n={4} /> <span>Open Vigil from your home screen and sign in.</span></li>
          </ol>
        </div>

        <div className={`card p-6 ${android ? 'ring-2 ring-brand-500/50' : ''}`}>
          <div className="flex items-center gap-3">
            <div className="grid size-10 place-items-center rounded-xl bg-white/5 text-white"><Smartphone className="size-5" /></div>
            <div>
              <h2 className="font-semibold text-white">Android</h2>
              <p className="text-xs text-slate-500">Install the web app, or download the full app</p>
            </div>
          </div>
          <div className="mt-5 space-y-3">
            {canPrompt() ? (
              <Button className="w-full" icon={<PlusSquare className="size-4" />} onClick={() => promptInstall()}>Install web app</Button>
            ) : (
              <p className="text-sm text-slate-300">In Chrome, open the <b>⋮</b> menu and tap <b>Install app</b> (or <b>Add to Home screen</b>).</p>
            )}
            {info?.android_apk ? (
              <>
                <a href="/download/vigil.apk" download className="block">
                  <Button variant="secondary" className="w-full" icon={<Download className="size-4" />}>
                    Download Android app (APK{info.apk_size ? `, ${Math.round(info.apk_size / 1024 / 1024)} MB` : ''})
                  </Button>
                </a>
                <p className="text-xs text-slate-500">Android will ask you to allow installs from your browser the first time. That's expected for apps from outside Google Play.</p>
              </>
            ) : (
              <p className="text-xs text-slate-500">The downloadable Android app isn't on this server yet.</p>
            )}
          </div>
        </div>

        <div className="card p-6 md:col-span-2">
          <div className="flex items-center gap-3">
            <div className="grid size-10 place-items-center rounded-xl bg-white/5 text-white"><MonitorSmartphone className="size-5" /></div>
            <div>
              <h2 className="font-semibold text-white">Windows, Mac and Chromebook</h2>
              <p className="text-xs text-slate-500">Chrome or Edge</p>
            </div>
          </div>
          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
            {canPrompt() ? (
              <Button icon={<PlusSquare className="size-4" />} onClick={() => promptInstall()}>Install Vigil</Button>
            ) : (
              <p className="text-sm text-slate-300">Click the install icon at the right of the address bar, or the browser menu → <b>Install Vigil</b>.</p>
            )}
            <p className="text-sm text-slate-500">Want to use this device as a camera instead? <Link to="/camera" className="text-brand-300 hover:text-brand-200">Open the camera page</Link>.</p>
          </div>
        </div>
      </div>
    </div>
  )
}

function Step({ n }: { n: number }) {
  return <span className="grid size-6 shrink-0 place-items-center rounded-full bg-brand-500/15 text-xs font-semibold text-brand-300">{n}</span>
}
