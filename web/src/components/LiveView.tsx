import clsx from 'clsx'
import { VideoOff } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { wsUrl } from '../lib/api'

type OverlayFace = { box: [number, number, number, number] | null; label: string; status: 'ok' | 'violation' | 'unknown' }
const colors = { ok: '#34d399', violation: '#fbbf24', unknown: '#fb7185' }

/** Live camera feed over a websocket (JPEG frames) with recognition boxes drawn on top. */
export function LiveView({ cameraId, className, showLabels = true, onStatus }: { cameraId: number; className?: string; showLabels?: boolean; onStatus?: (online: boolean) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [hasFrame, setHasFrame] = useState(false)
  const [online, setOnline] = useState<boolean | null>(null)
  const overlay = useRef<{ faces: OverlayFace[]; at: number }>({ faces: [], at: 0 })
  const onStatusRef = useRef(onStatus)
  onStatusRef.current = onStatus

  useEffect(() => {
    let ws: WebSocket | null = null
    let stop = false
    let timer: number | undefined
    let lastFrame = 0
    let staleTimer: number | undefined
    const draw = (bmp: ImageBitmap) => {
      const c = canvas.current
      if (!c) return
      if (c.width !== bmp.width || c.height !== bmp.height) {
        c.width = bmp.width
        c.height = bmp.height
      }
      const ctx = c.getContext('2d')!
      ctx.drawImage(bmp, 0, 0)
      bmp.close()
      const ov = overlay.current
      if (showLabels && Date.now() - ov.at < 1500) {
        const scale = c.width / 640
        ctx.lineWidth = Math.max(2, 2.5 * scale)
        ctx.font = `600 ${Math.round(13 * scale)}px Inter, system-ui, sans-serif`
        for (const f of ov.faces) {
          if (!f.box) continue
          const [x, y, w, h] = f.box
          const col = colors[f.status]
          ctx.strokeStyle = col
          ctx.beginPath()
          ctx.roundRect(x, y, w, h, 8 * scale)
          ctx.stroke()
          const text = f.status === 'violation' ? `${f.label} · not allowed` : f.label
          const tw = ctx.measureText(text).width + 12 * scale
          const th = 20 * scale
          ctx.fillStyle = col
          ctx.beginPath()
          ctx.roundRect(x, Math.max(0, y - th - 4 * scale), tw, th, 6 * scale)
          ctx.fill()
          ctx.fillStyle = '#0b1020'
          ctx.fillText(text, x + 6 * scale, Math.max(0, y - th - 4 * scale) + 14.5 * scale)
        }
      }
    }
    const connect = () => {
      ws = new WebSocket(wsUrl(`/ws/live/${cameraId}`))
      ws.binaryType = 'blob'
      ws.onmessage = async (m) => {
        if (typeof m.data === 'string') {
          const msg = JSON.parse(m.data)
          if (msg.type === 'status') {
            setOnline(msg.online)
            onStatusRef.current?.(msg.online)
          } else if (msg.type === 'overlay') overlay.current = { faces: msg.faces, at: Date.now() }
          return
        }
        lastFrame = Date.now()
        setHasFrame(true)
        setOnline(true)
        try {
          draw(await createImageBitmap(m.data as Blob))
        } catch {
          /* dropped frame */
        }
      }
      ws.onclose = (e) => {
        if (stop || e.code === 4404 || e.code === 4401) return
        timer = window.setTimeout(connect, 2000)
      }
    }
    connect()
    staleTimer = window.setInterval(() => {
      if (lastFrame && Date.now() - lastFrame > 6000) {
        setHasFrame(false)
        setOnline(false)
        onStatusRef.current?.(false)
      }
    }, 2000)
    return () => {
      stop = true
      window.clearTimeout(timer)
      window.clearInterval(staleTimer)
      ws?.close()
    }
  }, [cameraId, showLabels])

  return (
    <div className={clsx('relative overflow-hidden bg-ink-950', className)}>
      <canvas ref={canvas} className={clsx('size-full object-contain transition-opacity', hasFrame ? 'opacity-100' : 'opacity-0')} />
      {!hasFrame && (
        <div className="absolute inset-0 grid place-items-center text-center">
          <div className="flex flex-col items-center gap-2 text-slate-500">
            <VideoOff className="size-6" />
            <span className="text-xs">{online === false ? 'Camera offline' : 'Connecting…'}</span>
          </div>
        </div>
      )}
    </div>
  )
}
