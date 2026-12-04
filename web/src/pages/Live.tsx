import clsx from 'clsx'
import { ArrowLeft, Building2, Camera as CameraIcon, Footprints, Grid2x2, Maximize2, Plus } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { LiveView } from '../components/LiveView'
import { Avatar, Badge, Button, Card, Empty, Loading, PageHeader } from '../components/ui'
import type { Camera, Space, Visit } from '../lib/api'
import { fmtTime, since } from '../lib/format'
import { useFetch, useLiveEvent } from '../lib/state'

export default function Live() {
  const { id } = useParams()
  const { data: cams, reload } = useFetch<Camera[]>('/api/cameras')
  const { data: spaces } = useFetch<Space[]>('/api/spaces')
  const [spaceFilter, setSpaceFilter] = useState<number | 'all'>('all')
  useLiveEvent((e) => (e.type === 'camera_status' || e.type === 'camera_placement') && reload())
  if (!cams || !spaces) return <Loading />
  if (id) {
    const cam = cams.find((c) => c.id === Number(id))
    if (!cam) return <Empty icon={<CameraIcon className="size-5" />} title="Camera not found" action={<Link to="/app/live"><Button variant="secondary">Back to cameras</Button></Link>} />
    return <Single cam={cam} cams={cams} />
  }
  return (
    <div>
      <PageHeader title="Live view" subtitle="Green boxes are people allowed here, amber are people outside their zones, red are unknown faces." />
      {cams.length === 0 ? (
        <Empty icon={<CameraIcon className="size-5" />} title="No cameras yet" body="Add a camera first, then open the camera page on a phone or laptop to start streaming." action={<Link to="/app/cameras"><Button icon={<Plus className="size-4" />}>Add camera</Button></Link>} />
      ) : (
        <>
          {spaces.length > 1 && (
            <div className="mb-5 flex gap-2 overflow-x-auto pb-1 scrollbar-thin">
              {[{ id: 'all' as const, name: 'All spaces' }, ...spaces].map((s) => (
                <button key={s.id} onClick={() => setSpaceFilter(s.id)} className={clsx('shrink-0 rounded-xl px-3 py-2 text-xs ring-1 ring-inset', spaceFilter === s.id ? 'bg-white/10 text-white ring-white/20' : 'text-slate-400 ring-white/10 hover:text-white')}>
                  {s.name}
                </button>
              ))}
            </div>
          )}
          <div className="space-y-8">
            {groupCameras(cams, spaces)
              .filter((g) => spaceFilter === 'all' || g.space?.id === spaceFilter)
              .map((g) => (
                <section key={g.space?.id ?? 'none'}>
                  <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-200">
                    <Building2 className="size-4 text-brand-300" /> {g.space?.name ?? 'Cameras without a room'}
                  </h2>
                  <div className="space-y-5">
                    {g.rooms.map((r) => (
                      <div key={r.name}>
                        {g.space && <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">{r.name}</p>}
                        <div className={clsx('grid gap-3 sm:grid-cols-2', r.cams.length > 4 && 'xl:grid-cols-3')}>
                          {r.cams.map((c) => (
                            <Link key={c.id} to={`/app/live/${c.id}`} className="card overflow-hidden">
                              <div className="relative">
                                <LiveView cameraId={c.id} className="aspect-video" />
                                <span className="absolute left-3 top-3 flex items-center gap-1.5 rounded-md bg-black/55 px-2 py-1 text-[11px] font-medium text-white backdrop-blur">
                                  <span className={clsx('size-1.5 rounded-full', c.online ? 'bg-rose-500' : 'bg-slate-500')} />
                                  {c.online ? 'LIVE' : 'OFFLINE'} · {c.name}
                                  {c.movable && <Footprints className="size-3 text-sky-300" />}
                                </span>
                              </div>
                            </Link>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              ))}
          </div>
        </>
      )}
    </div>
  )
}

type Group = { space: Space | null; rooms: { name: string; cams: Camera[] }[] }

/** Cameras grouped by space, then by room. */
function groupCameras(cams: Camera[], spaces: Space[]): Group[] {
  const out: Group[] = []
  for (const s of spaces) {
    const inSpace = cams.filter((c) => c.space_id === s.id)
    if (!inSpace.length) continue
    const rooms = new Map<string, Camera[]>()
    for (const c of inSpace) rooms.set(c.zone_name ?? '', [...(rooms.get(c.zone_name ?? '') ?? []), c])
    out.push({ space: s, rooms: [...rooms].sort(([a], [b]) => a.localeCompare(b)).map(([name, list]) => ({ name, cams: list })) })
  }
  const loose = cams.filter((c) => c.space_id === null)
  if (loose.length) out.push({ space: null, rooms: [{ name: '', cams: loose }] })
  return out
}

function Single({ cam, cams }: { cam: Camera; cams: Camera[] }) {
  const box = useRef<HTMLDivElement>(null)
  const { data: visits, reload } = useFetch<{ items: Visit[] }>(`/api/visits?camera_id=${cam.id}&limit=30`, [cam.id])
  useLiveEvent((e) => (e.type === 'visit_started' || e.type === 'visit_ended') && reload())
  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Link to="/app/live" className="rounded-xl p-2 text-slate-400 ring-1 ring-inset ring-white/10 hover:bg-white/5 hover:text-white" title="All cameras">
          <ArrowLeft className="size-4" />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-semibold text-white">{cam.name}</h1>
          <p className="text-sm text-slate-400">
            {cam.zone_name ? `${cam.space_name ? `${cam.space_name} › ` : ''}${cam.zone_name}` : 'No room assigned'}
            {cam.movable && ' · movable, room detected automatically'}
          </p>
        </div>
        <Badge tone={cam.online ? 'green' : 'slate'} dot>{cam.online ? 'Live' : 'Offline'}</Badge>
        <Button variant="secondary" size="sm" icon={<Maximize2 className="size-3.5" />} onClick={() => box.current?.requestFullscreen?.()}>
          Fullscreen
        </Button>
      </div>
      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <div>
          <div ref={box} className="card overflow-hidden">
            <LiveView cameraId={cam.id} className="aspect-video w-full" />
          </div>
          {cams.length > 1 && (
            <div className="mt-3 flex gap-2 overflow-x-auto pb-1 scrollbar-thin">
              <Link to="/app/live" className="flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-xs text-slate-400 ring-1 ring-inset ring-white/10 hover:text-white">
                <Grid2x2 className="size-3.5" /> All
              </Link>
              {cams.map((c) => (
                <Link key={c.id} to={`/app/live/${c.id}`} className={clsx('shrink-0 rounded-xl px-3 py-2 text-xs ring-1 ring-inset', c.id === cam.id ? 'bg-white/10 text-white ring-white/20' : 'text-slate-400 ring-white/10 hover:text-white')}>
                  {c.name}
                </Link>
              ))}
            </div>
          )}
        </div>
        <Card className="flex max-h-[70vh] flex-col overflow-hidden">
          <p className="border-b border-white/[0.06] px-4 py-3 text-sm font-semibold text-white">Recent activity on this camera</p>
          <div className="flex-1 divide-y divide-white/[0.05] overflow-y-auto scrollbar-thin">
            {visits?.items.length === 0 && <p className="p-6 text-center text-sm text-slate-500">No one seen yet.</p>}
            {visits?.items.map((v) => (
              <div key={v.id} className="flex items-center gap-3 px-4 py-3">
                <Avatar name={v.label} src={v.person_photo_url ?? v.snapshot_url} size={36} tone={v.person_id ? undefined : 'unknown'} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-white">{v.label}</p>
                  <p className="text-xs text-slate-500">
                    In {fmtTime(v.entered_at)} · {v.exited_at ? `out ${fmtTime(v.exited_at)}` : <span className="text-emerald-400">still here</span>} · {since(v.entered_at, v.exited_at ?? v.last_seen_at)}
                  </p>
                </div>
                {!v.authorized && <Badge tone={v.person_id ? 'amber' : 'red'}>{v.person_id ? 'Not allowed' : 'Unknown'}</Badge>}
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  )
}
