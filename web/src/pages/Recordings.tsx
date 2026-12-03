import clsx from 'clsx'
import { Download, Film, Play, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button, Card, Empty, Loading, PageHeader } from '../components/ui'
import { api, qs, type Camera, type Recording } from '../lib/api'
import { bytes, fmtDuration, fmtTimeSec } from '../lib/format'
import { useFetch } from '../lib/state'

function localDay(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export default function Recordings() {
  const [params] = useSearchParams()
  const at = params.get('at')
  const [camera, setCamera] = useState(params.get('camera') ?? '')
  const [day, setDay] = useState(localDay(at ? new Date(at) : new Date()))
  const { data: cams } = useFetch<Camera[]>('/api/cameras')
  // Ask for the local day, converted to a UTC range
  const range = useMemo(() => {
    const s = new Date(`${day}T00:00:00`)
    const e = new Date(s)
    e.setDate(e.getDate() + 1)
    return { start: s.toISOString(), end: e.toISOString() }
  }, [day])
  const { data: recs, reload } = useFetch<Recording[]>(`/api/recordings${qs({ camera_id: camera, limit: 1000, ...range })}`)
  const list = useMemo(() => recs ?? [], [recs])
  const [current, setCurrent] = useState<Recording | null>(null)

  useEffect(() => {
    if (!list.length) return setCurrent(null)
    if (at) {
      const t = new Date(at).getTime()
      const hit = list.find((r) => new Date(r.started_at).getTime() <= t && new Date(r.ended_at).getTime() + 2000 >= t)
      if (hit) return setCurrent(hit)
    }
    setCurrent((c) => (c && list.some((r) => r.id === c.id) ? c : list[0]!))
  }, [list, at])

  const remove = async (r: Recording) => {
    await api.del(`/api/recordings/${r.id}`)
    reload()
  }

  return (
    <div>
      <PageHeader title="Recordings" subtitle="Footage is uploaded by each camera in one-minute segments." />
      <Card className="mb-5 grid grid-cols-2 gap-3 p-3 sm:max-w-lg sm:p-4">
        <input type="date" className="input" value={day} onChange={(e) => setDay(e.target.value)} aria-label="Day" />
        <select className="input" value={camera} onChange={(e) => setCamera(e.target.value)} aria-label="Camera">
          <option value="">All cameras</option>
          {cams?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </Card>
      {!recs ? (
        <Loading />
      ) : list.length === 0 ? (
        <Empty icon={<Film className="size-5" />} title="No recordings for this day" body="Cameras with recording turned on upload footage while they are streaming." />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
          <div>
            {current && (
              <Card className="overflow-hidden">
                <video key={current.id} src={current.url} controls autoPlay playsInline className="aspect-video w-full bg-black" />
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                  <div>
                    <p className="text-sm font-medium text-white">{current.camera_name ?? 'Camera'}</p>
                    <p className="text-xs tabular-nums text-slate-500">
                      {fmtTimeSec(current.started_at)} – {fmtTimeSec(current.ended_at)} · {bytes(current.size)}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <a href={current.url} download>
                      <Button size="sm" variant="secondary" icon={<Download className="size-3.5" />}>Download</Button>
                    </a>
                    <Button size="sm" variant="danger" icon={<Trash2 className="size-3.5" />} onClick={() => remove(current)}>Delete</Button>
                  </div>
                </div>
              </Card>
            )}
          </div>
          <Card className="max-h-[70vh] divide-y divide-white/[0.05] overflow-y-auto scrollbar-thin">
            {list.map((r) => (
              <button key={r.id} onClick={() => setCurrent(r)} className={clsx('flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-white/[0.03]', current?.id === r.id && 'bg-brand-500/10')}>
                <div className={clsx('grid size-9 place-items-center rounded-lg', current?.id === r.id ? 'bg-brand-500 text-white' : 'bg-white/5 text-slate-400')}>
                  <Play className="size-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium tabular-nums text-white">{fmtTimeSec(r.started_at)}</p>
                  <p className="truncate text-xs text-slate-500">{r.camera_name} · {fmtDuration(r.duration)}</p>
                </div>
              </button>
            ))}
          </Card>
        </div>
      )}
    </div>
  )
}
