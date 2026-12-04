import { Download, History, LogIn, LogOut } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Avatar, Badge, Button, Card, Empty, Loading, Modal, PageHeader } from '../components/ui'
import { qs, type Person, type Space, type Visit, type Zone } from '../lib/api'
import { dayLabel, fmtFull, fmtTime, since } from '../lib/format'
import { useFetch, useLiveEvent } from '../lib/state'

const PAGE = 50

export default function Activity() {
  const [date, setDate] = useState('')
  const [person, setPerson] = useState('')
  const [zone, setZone] = useState('')
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState<Visit | null>(null)
  const { data: people } = useFetch<Person[]>('/api/people')
  const { data: zones } = useFetch<Zone[]>('/api/zones')
  const { data: spaces } = useFetch<Space[]>('/api/spaces')

  const range = useMemo(() => {
    if (!date) return {}
    const start = new Date(`${date}T00:00:00`)
    const end = new Date(start)
    end.setDate(end.getDate() + 1)
    return { start: start.toISOString(), end: end.toISOString() }
  }, [date])
  // "s12" filters by a whole space, "z34" by one room.
  const filters = { ...range, person_id: person, space_id: zone.startsWith('s') ? zone.slice(1) : '', zone_id: zone.startsWith('z') ? zone.slice(1) : '', status }
  const query = qs({ ...filters, limit: PAGE, offset: page * PAGE })
  const { data, loading, reload } = useFetch<{ total: number; items: Visit[] }>(`/api/visits${query}`)
  useLiveEvent((e) => (e.type === 'visit_started' || e.type === 'visit_ended') && page === 0 && reload())

  const groups = useMemo(() => {
    const out: [string, Visit[]][] = []
    for (const v of data?.items ?? []) {
      const d = dayLabel(v.entered_at)
      const last = out[out.length - 1]
      if (last && last[0] === d) last[1].push(v)
      else out.push([d, [v]])
    }
    return out
  }, [data])

  const set = (fn: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    fn(e.target.value)
    setPage(0)
  }

  return (
    <div>
      <PageHeader
        title="Entry & exit log"
        subtitle="Every time someone is seen in a room: when they arrived and when they left."
        actions={
          <a href={`/api/visits.csv${qs(filters)}`}>
            <Button variant="secondary" icon={<Download className="size-4" />}>Export CSV</Button>
          </a>
        }
      />
      <Card className="mb-5 grid grid-cols-2 gap-3 p-3 sm:p-4 lg:grid-cols-4">
        <input type="date" className="input" value={date} onChange={set(setDate)} aria-label="Date" />
        <select className="input" value={person} onChange={set(setPerson)} aria-label="Person">
          <option value="">Everyone</option>
          {people?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select className="input" value={zone} onChange={set(setZone)} aria-label="Space or room">
          <option value="">All spaces and rooms</option>
          {spaces?.map((s) => (
            <optgroup key={s.id} label={s.name}>
              <option value={`s${s.id}`}>All of {s.name}</option>
              {zones?.filter((z) => z.space_id === s.id).map((z) => <option key={z.id} value={`z${z.id}`}>{z.name}</option>)}
            </optgroup>
          ))}
        </select>
        <select className="input" value={status} onChange={set(setStatus)} aria-label="Status">
          <option value="">All visits</option>
          <option value="inside">Still inside</option>
          <option value="authorized">Authorised</option>
          <option value="violation">Not allowed in room</option>
          <option value="unknown">Unknown people</option>
        </select>
      </Card>

      {loading && !data ? (
        <Loading />
      ) : !data?.items.length ? (
        <Empty icon={<History className="size-5" />} title="No visits match" body="Entries appear here as soon as a camera sees someone." />
      ) : (
        <div className="space-y-6">
          {groups.map(([day, visits]) => (
            <section key={day}>
              <p className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-slate-500">{day}</p>
              <Card className="overflow-hidden">
                {/* Table on wide screens */}
                <table className="hidden w-full text-sm md:table">
                  <thead>
                    <tr className="border-b border-white/[0.06] text-left text-xs text-slate-500">
                      <th className="px-4 py-2.5 font-medium">Person</th>
                      <th className="px-4 py-2.5 font-medium">Zone</th>
                      <th className="px-4 py-2.5 font-medium">Entered</th>
                      <th className="px-4 py-2.5 font-medium">Left</th>
                      <th className="px-4 py-2.5 font-medium">Duration</th>
                      <th className="px-4 py-2.5 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.04]">
                    {visits.map((v) => (
                      <tr key={v.id} onClick={() => setOpen(v)} className="cursor-pointer hover:bg-white/[0.02]">
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-3">
                            <Avatar name={v.label} src={v.person_photo_url ?? v.snapshot_url} size={32} tone={v.person_id ? undefined : 'unknown'} />
                            <span className="font-medium text-white">{v.label}</span>
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-slate-300">{v.zone_name ?? v.camera_name ?? '—'}</td>
                        <td className="px-4 py-2.5 tabular-nums text-slate-300">{fmtTime(v.entered_at)}</td>
                        <td className="px-4 py-2.5 tabular-nums text-slate-300">{v.exited_at ? fmtTime(v.exited_at) : <span className="text-emerald-400">Inside</span>}</td>
                        <td className="px-4 py-2.5 tabular-nums text-slate-400">{since(v.entered_at, v.exited_at ?? v.last_seen_at)}</td>
                        <td className="px-4 py-2.5"><VisitBadge v={v} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {/* Cards on phones */}
                <div className="divide-y divide-white/[0.05] md:hidden">
                  {visits.map((v) => (
                    <button key={v.id} onClick={() => setOpen(v)} className="flex w-full items-center gap-3 px-4 py-3 text-left">
                      <Avatar name={v.label} src={v.person_photo_url ?? v.snapshot_url} size={40} tone={v.person_id ? undefined : 'unknown'} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <p className="truncate text-sm font-medium text-white">{v.label}</p>
                          <VisitBadge v={v} />
                        </div>
                        <p className="mt-0.5 flex items-center gap-2 text-xs tabular-nums text-slate-400">
                          <LogIn className="size-3" /> {fmtTime(v.entered_at)}
                          <LogOut className="ml-1 size-3" /> {v.exited_at ? fmtTime(v.exited_at) : 'inside'}
                          <span className="text-slate-600">·</span> {v.zone_name ?? v.camera_name}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </Card>
            </section>
          ))}
          <div className="flex items-center justify-between text-sm text-slate-400">
            <span>
              {page * PAGE + 1}–{page * PAGE + data.items.length} of {data.total}
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>Newer</Button>
              <Button size="sm" variant="secondary" disabled={(page + 1) * PAGE >= data.total} onClick={() => setPage(page + 1)}>Older</Button>
            </div>
          </div>
        </div>
      )}

      <Modal open={!!open} onClose={() => setOpen(null)} title={open?.label ?? ''}>
        {open && (
          <div>
            {open.snapshot_url && <img src={open.snapshot_url} alt="" className="mb-4 w-full rounded-xl ring-1 ring-white/10" />}
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <Field k="Room" v={open.zone_name ?? '—'} />
              <Field k="Camera" v={open.camera_name ?? '—'} />
              <Field k="Entered" v={fmtFull(open.entered_at)} />
              <Field k="Left" v={open.exited_at ? fmtFull(open.exited_at) : 'Still inside'} />
              <Field k="Duration" v={since(open.entered_at, open.exited_at ?? open.last_seen_at)} />
              <div>
                <dt className="text-xs text-slate-500">Status</dt>
                <dd className="mt-1"><VisitBadge v={open} /></dd>
              </div>
            </dl>
          </div>
        )}
      </Modal>
    </div>
  )
}

function Field({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{k}</dt>
      <dd className="mt-0.5 text-slate-200">{v}</dd>
    </div>
  )
}

function VisitBadge({ v }: { v: Visit }) {
  if (!v.person_id) return <Badge tone="red">Unknown</Badge>
  if (!v.authorized) return <Badge tone="amber">Not allowed</Badge>
  return <Badge tone="green">Authorised</Badge>
}
