// The camera agent: turns this phone / laptop / PC webcam into a Vigil camera.
// It streams JPEG frames, runs face detection + descriptors locally, sends descriptors for
// recognition, and uploads one-minute recording segments.
import clsx from 'clsx'
import { Circle, Loader2, LogOut, Pause, Play, RefreshCw, ShieldCheck, SwitchCamera, Wifi, WifiOff } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Logo } from '../components/Logo'
import { Button, ErrorText } from '../components/ui'
import { api, wsUrl, type Camera } from '../lib/api'
import { detectFaces, loadFaceModels } from '../lib/face'

const TOKEN_KEY = 'vigil_camera_token'
const FRAME_WIDTH = 640
const FRAME_MS = 250 // ~4 fps live preview
const DETECT_MS = 700 // face recognition rate
const SEGMENT_MS = 60_000 // recording segment length

type Result = { box: [number, number, number, number] | null; label: string; status: 'ok' | 'violation' | 'unknown' }
type Status = 'idle' | 'starting' | 'live' | 'reconnecting' | 'stopped'

export default function Agent() {
  const [params, setParams] = useSearchParams()
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY))
  const [cam, setCam] = useState<Camera | null>(null)
  const [error, setError] = useState('')
  const [code, setCode] = useState('')
  const [pairing, setPairing] = useState(false)

  const pair = useCallback(
    async (c: string) => {
      setPairing(true)
      setError('')
      try {
        const r = await api.post<{ token: string; camera: Camera }>('/api/agent/pair', { code: c, device_info: deviceInfo() })
        localStorage.setItem(TOKEN_KEY, r.token)
        setToken(r.token)
        setCam(r.camera)
      } catch (e) {
        setError((e as Error).message)
      } finally {
        setPairing(false)
        if (params.get('pair')) setParams({}, { replace: true })
      }
    },
    [params, setParams],
  )

  useEffect(() => {
    const p = params.get('pair')
    if (p) pair(p)
  }, [params, pair])

  useEffect(() => {
    if (!token || cam) return
    fetch('/api/agent/me', { headers: { 'X-Camera-Token': token } }).then(async (r) => {
      if (r.ok) setCam(await r.json())
      else if (r.status === 401) unpair()
      else setError(r.status === 402 ? 'The subscription for this camera is not active.' : 'Could not reach the server.')
    })
  }, [token, cam])

  const unpair = () => {
    localStorage.removeItem(TOKEN_KEY)
    setToken(null)
    setCam(null)
  }

  if (!token || !cam) {
    return (
      <div className="grid min-h-dvh place-items-center px-5 py-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center justify-center gap-2.5">
            <Logo className="size-10" />
            <span className="text-xl font-semibold">Vigil Camera</span>
          </div>
          <div className="card p-6">
            {token && !error ? (
              <div className="flex justify-center py-6"><Loader2 className="size-6 animate-spin text-slate-400" /></div>
            ) : (
              <>
                <h1 className="text-lg font-semibold text-white">Use this device as a camera</h1>
                <p className="mt-1 text-sm text-slate-400">In the Vigil dashboard, open <b>Cameras → Add camera</b>, then scan the QR code with this device or type the code below.</p>
                <form
                  className="mt-5 space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault()
                    pair(code)
                  }}
                >
                  <input className="input text-center font-mono text-lg uppercase tracking-[0.3em]" placeholder="ABCD-1234" value={code} onChange={(e) => setCode(e.target.value)} maxLength={9} autoCapitalize="characters" />
                  <ErrorText>{error}</ErrorText>
                  <Button type="submit" className="w-full" loading={pairing} disabled={code.replace('-', '').length < 8}>Pair camera</Button>
                </form>
              </>
            )}
            {!window.isSecureContext && <p className="mt-4 text-xs text-amber-300">Cameras only work over https (or on localhost). Open this page through your https address.</p>}
          </div>
          <p className="mt-6 text-center text-sm text-slate-500"><Link to="/app" className="hover:text-slate-300">Go to dashboard</Link></p>
        </div>
      </div>
    )
  }
  return <Streamer token={token} cam={cam} onUnpair={unpair} />
}

function Streamer({ token, cam, onUnpair }: { token: string; cam: Camera; onUnpair: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const overlay = useRef<HTMLCanvasElement>(null)
  const [status, setStatus] = useState<Status>('idle')
  const [error, setError] = useState('')
  const [facing, setFacing] = useState<'user' | 'environment'>(/android|iphone|ipad/i.test(navigator.userAgent) ? 'environment' : 'user')
  const [faces, setFaces] = useState<Result[]>([])
  const [recording, setRecording] = useState(false)
  const [uploads, setUploads] = useState(0)
  const [modelsReady, setModelsReady] = useState(false)
  const [running, setRunning] = useState(false)
  const stats = useRef({ frames: 0 })
  const modelsRef = useRef(false)
  modelsRef.current = modelsReady
  const unpairRef = useRef(onUnpair)
  unpairRef.current = onUnpair
  const [fps, setFps] = useState(0)
  const [scans, setScans] = useState(0)
  // The server may move a movable camera to another room; it tells us in a config message.
  const [info, setInfo] = useState<Camera>(cam)
  const roomLabel = info.zone_name ? `${info.space_name ? `${info.space_name} › ` : ''}${info.zone_name}` : 'No room'

  useEffect(() => {
    loadFaceModels().then(() => setModelsReady(true), () => setError('Could not load face recognition models.'))
  }, [])

  useEffect(() => {
    if (!running) return
    let stop = false
    let stream: MediaStream | null = null
    let ws: WebSocket | null = null
    let wakeLock: { release: () => Promise<void> } | null = null
    let recorder: MediaRecorder | null = null
    let segTimer: number | undefined
    let reconnectTimer: number | undefined
    let lastDetect = 0
    let detecting = false
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: false })!

    const connect = () => {
      ws = new WebSocket(wsUrl('/ws/agent'))
      ws.binaryType = 'arraybuffer'
      ws.onopen = () => ws!.send(JSON.stringify({ token }))
      ws.onmessage = (m) => {
        const msg = JSON.parse(m.data)
        if (msg.type === 'config') {
          setStatus('live')
          if (msg.camera) setInfo(msg.camera)
        }
        else if (msg.type === 'result') {
          setFaces(msg.faces)
          drawOverlay(msg.faces)
        } else if (msg.type === 'error') setError(msg.error === 'subscription_inactive' ? 'The subscription for this camera is not active.' : 'This camera is no longer paired.')
      }
      ws.onclose = (e) => {
        if (stop) return
        if (e.code === 4401) return unpairRef.current()
        if (e.code === 4402) return setStatus('stopped')
        if (e.code === 4409) {
          setError('Another device took over this camera.')
          setStatus('stopped')
          return
        }
        setStatus('reconnecting')
        reconnectTimer = window.setTimeout(connect, 2000)
      }
    }

    const drawOverlay = (rs: Result[]) => {
      const o = overlay.current
      const v = video.current
      if (!o || !v || !canvas.width) return
      o.width = o.clientWidth * devicePixelRatio
      o.height = o.clientHeight * devicePixelRatio
      const g = o.getContext('2d')!
      g.clearRect(0, 0, o.width, o.height)
      // map frame coordinates to the displayed (object-contain) video
      const scale = Math.min(o.width / canvas.width, o.height / canvas.height)
      const dx = (o.width - canvas.width * scale) / 2
      const dy = (o.height - canvas.height * scale) / 2
      const mirror = facing === 'user'
      g.lineWidth = 3 * devicePixelRatio
      g.font = `600 ${13 * devicePixelRatio}px Inter, system-ui, sans-serif`
      for (const f of rs) {
        if (!f.box) continue
        let [x, y, w, h] = f.box
        x = x * scale + dx
        y = y * scale + dy
        w *= scale
        h *= scale
        if (mirror) x = o.width - x - w
        const col = f.status === 'ok' ? '#34d399' : f.status === 'violation' ? '#fbbf24' : '#fb7185'
        g.strokeStyle = col
        g.beginPath()
        g.roundRect(x, y, w, h, 10 * devicePixelRatio)
        g.stroke()
        const label = f.status === 'violation' ? `${f.label} · not allowed` : f.label
        const tw = g.measureText(label).width + 14 * devicePixelRatio
        g.fillStyle = col
        g.beginPath()
        g.roundRect(x, y - 26 * devicePixelRatio, tw, 22 * devicePixelRatio, 6 * devicePixelRatio)
        g.fill()
        g.fillStyle = '#0b1020'
        g.fillText(label, x + 7 * devicePixelRatio, y - 10 * devicePixelRatio)
      }
    }

    const startRecorder = () => {
      if (cam.record_mode === 'off' || !stream || typeof MediaRecorder === 'undefined') return
      const types = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4']
      const mimeType = types.find((t) => MediaRecorder.isTypeSupported(t))
      const segment = () => {
        if (stop || !stream) return
        const chunks: Blob[] = []
        const started = new Date()
        recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 900_000 })
        recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data)
        recorder.onstop = () => {
          const blob = new Blob(chunks, { type: recorder?.mimeType || mimeType })
          if (blob.size > 1000) upload(blob, started, new Date())
          if (!stop) segment()
        }
        recorder.start()
        setRecording(true)
        segTimer = window.setTimeout(() => recorder?.state === 'recording' && recorder.stop(), SEGMENT_MS)
      }
      segment()
    }

    const upload = async (blob: Blob, start: Date, end: Date) => {
      const fd = new FormData()
      fd.set('started_at', start.toISOString())
      fd.set('ended_at', end.toISOString())
      fd.set('file', blob, blob.type.includes('mp4') ? 'segment.mp4' : 'segment.webm')
      try {
        const r = await fetch('/api/agent/recordings', { method: 'POST', body: fd, headers: { 'X-Camera-Token': token } })
        if (r.ok) setUploads((n) => n + 1)
      } catch {
        /* offline: segment is dropped */
      }
    }

    const loop = async () => {
      while (!stop) {
        const t0 = performance.now()
        const v = video.current
        if (v && v.readyState >= 2 && v.videoWidth) {
          const w = FRAME_WIDTH
          const h = Math.round((v.videoHeight / v.videoWidth) * w)
          if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w
            canvas.height = h
          }
          ctx.drawImage(v, 0, 0, w, h)
          if (ws?.readyState === WebSocket.OPEN && ws.bufferedAmount < 512 * 1024) {
            const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.6))
            if (blob && ws.readyState === WebSocket.OPEN) {
              ws.send(await blob.arrayBuffer())
              stats.current.frames++
            }
            if (modelsRef.current && !detecting && t0 - lastDetect > DETECT_MS) {
              lastDetect = t0
              detecting = true
              // detect on the same frame that was just sent, so boxes and snapshots line up
              detectFaces(canvas)
                .then((found) => {
                  setScans((n) => n + 1)
                  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'faces', frame: [canvas.width, canvas.height], faces: found.map((f) => ({ box: f.box, descriptor: f.descriptor, score: f.score })) }))
                  if (!found.length) {
                    setFaces([])
                    drawOverlay([])
                  }
                })
                .catch(() => {})
                .finally(() => (detecting = false))
            }
          }
        }
        const wait = FRAME_MS - (performance.now() - t0)
        await new Promise((r) => setTimeout(r, Math.max(10, wait)))
      }
    }

    ;(async () => {
      setStatus('starting')
      setError('')
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } } })
      } catch {
        setError('Camera access was blocked. Allow camera access for this site and try again.')
        setStatus('stopped')
        setRunning(false)
        return
      }
      if (stop) return stream.getTracks().forEach((t) => t.stop())
      video.current!.srcObject = stream
      await video.current!.play().catch(() => {})
      try {
        wakeLock = await (navigator as unknown as { wakeLock: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock.request('screen')
      } catch {
        /* not supported */
      }
      connect()
      startRecorder()
      loop()
    })()

    // A movable camera tells the server when it is picked up, so it re-checks its room sooner.
    let lastMotion = 0
    let calm: number[] = []
    const onMotion = (e: DeviceMotionEvent) => {
      const a = e.accelerationIncludingGravity
      if (!cam.movable || !a || a.x == null || a.y == null || a.z == null) return
      const g = Math.hypot(a.x, a.y, a.z)
      calm = [...calm.slice(-19), g]
      const mean = calm.reduce((s, v) => s + v, 0) / calm.length
      const jolt = Math.abs(g - mean)
      const now = Date.now()
      if (jolt > 2.5 && now - lastMotion > 5000 && ws?.readyState === WebSocket.OPEN) {
        lastMotion = now
        ws.send(JSON.stringify({ type: 'motion' }))
      }
    }
    window.addEventListener('devicemotion', onMotion)

    const fpsTimer = window.setInterval(() => {
      setFps(stats.current.frames / 2)
      stats.current.frames = 0
    }, 2000)

    return () => {
      stop = true
      window.clearTimeout(segTimer)
      window.clearTimeout(reconnectTimer)
      window.clearInterval(fpsTimer)
      window.removeEventListener('devicemotion', onMotion)
      if (recorder?.state === 'recording') recorder.stop()
      setRecording(false)
      ws?.close()
      stream?.getTracks().forEach((t) => t.stop())
      wakeLock?.release().catch(() => {})
      setStatus('idle')
    }
  }, [running, facing, token, cam.record_mode, cam.movable])

  const live = status === 'live'
  return (
    <div className="relative flex h-dvh flex-col bg-black">
      <div className="relative flex-1 overflow-hidden">
        <video ref={video} playsInline muted className={clsx('absolute inset-0 size-full object-contain', facing === 'user' && '-scale-x-100')} />
        <canvas ref={overlay} className="pointer-events-none absolute inset-0 size-full" />
        {!running && (
          <div className="absolute inset-0 grid place-items-center bg-ink-900 px-6">
            <div className="max-w-sm text-center">
              <Logo className="mx-auto size-14" />
              <h1 className="mt-5 text-xl font-semibold text-white">{cam.name}</h1>
              <p className="mt-1 text-sm text-slate-400">{roomLabel} · recording {cam.record_mode === 'off' ? 'off' : 'on'}</p>
              {cam.movable && <p className="mt-2 text-xs text-sky-300">Movable camera: when you set it down in another room, it works out which room it is in.</p>}
              <p className="mt-4 text-sm text-slate-400">Point this device at the area to watch and keep it plugged in. The screen stays on while streaming.</p>
              <ErrorText>{error}</ErrorText>
              <Button size="lg" className="mt-6 w-full" icon={modelsReady ? <Play className="size-5" /> : <Loader2 className="size-5 animate-spin" />} onClick={() => { askMotionPermission(cam.movable); setRunning(true) }} disabled={!modelsReady}>
                {modelsReady ? 'Start camera' : 'Loading face models…'}
              </Button>
              <button onClick={onUnpair} className="mt-4 inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-300">
                <LogOut className="size-3.5" /> Unpair this device
              </button>
            </div>
          </div>
        )}
        {running && (
          <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-2 bg-gradient-to-b from-black/70 to-transparent p-4 pt-[max(1rem,env(safe-area-inset-top))]">
            <div>
              <p className="flex items-center gap-2 text-sm font-semibold text-white">
                <span className={clsx('size-2 rounded-full', live ? 'bg-rose-500' : 'bg-amber-400')} />
                {live ? 'LIVE' : status === 'reconnecting' ? 'Reconnecting…' : 'Starting…'} · {cam.name}
              </p>
              <p className="mt-0.5 text-xs text-white/70">
                {roomLabel} · {fps.toFixed(1)} fps · {scans} scans {recording && <> · <Circle className="inline size-2.5 fill-rose-500 text-rose-500" /> REC · {uploads} uploaded</>}
              </p>
            </div>
            {live ? <Wifi className="size-5 text-emerald-400" /> : <WifiOff className="size-5 text-amber-400" />}
          </div>
        )}
        {error && running && <div className="absolute inset-x-4 top-20"><ErrorText>{error}</ErrorText></div>}
      </div>
      {running && (
        <div className="safe-bottom flex items-center gap-3 border-t border-white/10 bg-ink-900 px-4 py-3">
          <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto">
            {faces.length === 0 ? (
              <span className="flex items-center gap-1.5 text-xs text-slate-500"><ShieldCheck className="size-4" /> No faces in view</span>
            ) : (
              faces.map((f, i) => (
                <span key={i} className={clsx('whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium', f.status === 'ok' ? 'bg-emerald-500/15 text-emerald-300' : f.status === 'violation' ? 'bg-amber-500/15 text-amber-300' : 'bg-rose-500/15 text-rose-300')}>
                  {f.label}
                </span>
              ))
            )}
          </div>
          <button onClick={() => setFacing(facing === 'user' ? 'environment' : 'user')} className="grid size-11 place-items-center rounded-full bg-white/10 text-white" title="Switch camera">
            <SwitchCamera className="size-5" />
          </button>
          <button onClick={() => setRunning(false)} className="grid size-11 place-items-center rounded-full bg-rose-500 text-white" title="Stop">
            <Pause className="size-5" />
          </button>
          {status === 'stopped' && (
            <button onClick={() => { setRunning(false); setTimeout(() => setRunning(true), 50) }} className="grid size-11 place-items-center rounded-full bg-white/10 text-white" title="Retry">
              <RefreshCw className="size-5" />
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function deviceInfo(): string {
  const ua = navigator.userAgent
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Device'
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  return `${os} · ${br}${/Mobile/.test(ua) ? ' (mobile)' : ''}`
}

/** iOS asks before sharing motion sensors; the request must come from a tap. */
function askMotionPermission(movable: boolean) {
  const DME = (window as unknown as { DeviceMotionEvent?: { requestPermission?: () => Promise<string> } }).DeviceMotionEvent
  if (movable && typeof DME?.requestPermission === 'function') DME.requestPermission().catch(() => {})
}
