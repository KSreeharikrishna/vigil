import clsx from 'clsx'
import { Camera as CameraIcon, CheckCircle2, ImagePlus, Loader2, Pencil, Plus, Trash2, Users, XCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Avatar, Badge, Button, Card, Empty, ErrorText, Loading, Modal, PageHeader } from '../components/ui'
import { api, type Person, type Space, type Zone } from '../lib/api'
import { descriptorFromImage, loadFaceModels, loadImage } from '../lib/face'
import { useAuth, useFetch } from '../lib/state'

type Sample = { id: number; preview: string; blob: Blob; status: 'pending' | 'ok' | 'error'; descriptor?: number[]; error?: string }

export default function People() {
  const { user } = useAuth()
  const { data: people, reload } = useFetch<Person[]>('/api/people')
  const { data: zones } = useFetch<Zone[]>('/api/zones')
  const { data: spaces } = useFetch<Space[]>('/api/spaces')
  const [editing, setEditing] = useState<Person | 'new' | null>(null)
  if (!people || !zones || !spaces) return <Loading />
  const multi = spaces.length > 1
  const zoneById = new Map(zones.map((z) => [z.id, z]))
  const limit = user?.limits?.people ?? 0

  return (
    <div>
      <PageHeader
        title="People"
        subtitle={`Enrolled faces are recognised on every camera. ${people.length} of ${limit} used on your plan.`}
        actions={<Button icon={<Plus className="size-4" />} onClick={() => setEditing('new')} disabled={people.length >= limit}>Add person</Button>}
      />
      {people.length === 0 ? (
        <Empty icon={<Users className="size-5" />} title="No one enrolled yet" body="Add the people who are allowed on site, with one to five clear photos each, and choose the rooms they may enter." action={<Button icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>Add person</Button>} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {people.map((p) => (
            <Card key={p.id} className="flex items-start gap-4 p-4">
              <Avatar name={p.name} src={p.photo_url} size={56} />
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-white">{p.name}</p>
                    <p className="truncate text-xs text-slate-500">{p.role || 'No role'} · {p.faces} face sample{p.faces === 1 ? '' : 's'}</p>
                  </div>
                  <button onClick={() => setEditing(p)} className="rounded-lg p-1.5 text-slate-500 hover:bg-white/5 hover:text-white" title="Edit">
                    <Pencil className="size-4" />
                  </button>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {p.zone_ids.length === 0 && <Badge tone="amber">No rooms allowed</Badge>}
                  {p.zone_ids.map((id) => {
                    const z = zoneById.get(id)
                    return z ? (
                      <span key={id} className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.05] px-2 py-0.5 text-[11px] text-slate-300 ring-1 ring-inset ring-white/10">
                        <span className="size-1.5 rounded-full" style={{ background: z.color }} /> {multi && z.space_name ? `${z.space_name} › ` : ''}{z.name}
                      </span>
                    ) : null
                  })}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
      {editing && <PersonModal person={editing === 'new' ? null : editing} zones={zones} spaces={spaces} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload() }} />}
    </div>
  )
}

function PersonModal({ person, zones, spaces, onClose, onSaved }: { person: Person | null; zones: Zone[]; spaces: Space[]; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(person?.name ?? '')
  const [role, setRole] = useState(person?.role ?? '')
  const [zoneIds, setZoneIds] = useState<number[]>(person?.zone_ids ?? [])
  const [consent, setConsent] = useState(!!person)
  const [samples, setSamples] = useState<Sample[]>([])
  const [camOpen, setCamOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [modelsReady, setModelsReady] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const nextId = useRef(1)

  useEffect(() => {
    loadFaceModels().then(() => setModelsReady(true), () => setError('Could not load the face recognition models.'))
  }, [])

  const addBlobs = async (blobs: Blob[]) => {
    const added = blobs.slice(0, 5 - samples.length).map((blob) => ({ id: nextId.current++, blob, preview: URL.createObjectURL(blob), status: 'pending' as const }))
    setSamples((s) => [...s, ...added])
    for (const smp of added) {
      try {
        const img = await loadImage(smp.blob)
        const d = await descriptorFromImage(img)
        setSamples((s) => s.map((x) => (x.id === smp.id ? { ...x, status: 'ok', descriptor: d } : x)))
      } catch (e) {
        setSamples((s) => s.map((x) => (x.id === smp.id ? { ...x, status: 'error', error: (e as Error).message } : x)))
      }
    }
  }

  const good = samples.filter((s) => s.status === 'ok')
  const pending = samples.some((s) => s.status === 'pending')

  const save = async () => {
    setError('')
    if (!name.trim()) return setError('Enter a name.')
    if (!person && good.length === 0) return setError('Add at least one photo with a clear face.')
    if (!consent) return setError('Confirm this person has agreed to be enrolled.')
    setBusy(true)
    try {
      if (person) {
        await api.patch(`/api/people/${person.id}`, { name, role, zone_ids: zoneIds })
        if (good.length) {
          const fd = new FormData()
          fd.set('descriptors', JSON.stringify(good.map((g) => g.descriptor)))
          fd.set('photo', good[0]!.blob, 'photo.jpg')
          await api.post(`/api/people/${person.id}/faces`, fd)
        }
      } else {
        const fd = new FormData()
        fd.set('name', name)
        fd.set('role', role)
        fd.set('consent', 'true')
        fd.set('zone_ids', JSON.stringify(zoneIds))
        fd.set('descriptors', JSON.stringify(good.map((g) => g.descriptor)))
        fd.set('photo', good[0]!.blob, 'photo.jpg')
        await api.post('/api/people', fd)
      }
      onSaved()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!person || !confirm(`Remove ${person.name} and their face data?`)) return
    await api.del(`/api/people/${person.id}`)
    onSaved()
  }

  return (
    <Modal open onClose={onClose} title={person ? `Edit ${person.name}` : 'Add person'} wide>
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-4">
          <div>
            <label className="label">Full name</label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Priya Sharma" autoFocus />
          </div>
          <div>
            <label className="label">Role (optional)</label>
            <input className="input" value={role} onChange={(e) => setRole(e.target.value)} placeholder="e.g. Staff, Family, Cleaner" />
          </div>
          <div>
            <label className="label">Rooms they may enter</label>
            <div className="space-y-3">
              {spaces.map((s) => {
                const rooms = zones.filter((z) => z.space_id === s.id)
                if (!rooms.length) return null
                const all = rooms.every((z) => zoneIds.includes(z.id))
                const ids = rooms.map((z) => z.id)
                return (
                  <div key={s.id}>
                    <div className="mb-1.5 flex items-center justify-between">
                      <p className="text-xs font-medium text-slate-400">{s.name}</p>
                      <button type="button" className="text-xs text-brand-300 hover:underline" onClick={() => setZoneIds(all ? zoneIds.filter((x) => !ids.includes(x)) : [...new Set([...zoneIds, ...ids])])}>
                        {all ? 'Clear' : 'Whole space'}
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {rooms.map((z) => {
                        const on = zoneIds.includes(z.id)
                        return (
                          <button key={z.id} type="button" onClick={() => setZoneIds(on ? zoneIds.filter((x) => x !== z.id) : [...zoneIds, z.id])} className={clsx('inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm ring-1 ring-inset transition', on ? 'bg-brand-500/15 text-white ring-brand-400/50' : 'text-slate-400 ring-white/10 hover:text-slate-200')}>
                            <span className="size-2 rounded-full" style={{ background: z.color }} /> {z.name}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>
            <p className="mt-2 text-xs text-slate-500">Seen in any other room, they trigger a restricted-room alert.</p>
          </div>
        </div>
        <div>
          <label className="label">Face photos {person ? '(add more samples)' : ''}</label>
          <div className="grid grid-cols-3 gap-2">
            {samples.map((s) => (
              <div key={s.id} className="relative aspect-square overflow-hidden rounded-xl ring-1 ring-white/10" title={s.error}>
                <img src={s.preview} alt="" className="size-full object-cover" />
                <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/80 p-1.5">
                  {s.status === 'pending' && <Loader2 className="size-4 animate-spin text-white" />}
                  {s.status === 'ok' && <CheckCircle2 className="size-4 text-emerald-400" />}
                  {s.status === 'error' && <XCircle className="size-4 text-rose-400" />}
                  <button onClick={() => setSamples(samples.filter((x) => x.id !== s.id))} className="rounded p-0.5 text-white/80 hover:text-white">
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
            ))}
            {samples.length < 5 && (
              <>
                <button type="button" onClick={() => fileInput.current?.click()} className="flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-white/15 text-xs text-slate-400 hover:border-brand-400/50 hover:text-slate-200">
                  <ImagePlus className="size-5" /> Upload
                </button>
                <button type="button" onClick={() => setCamOpen(true)} className="flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-white/15 text-xs text-slate-400 hover:border-brand-400/50 hover:text-slate-200">
                  <CameraIcon className="size-5" /> Take photo
                </button>
              </>
            )}
          </div>
          <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => { addBlobs(Array.from(e.target.files ?? [])); e.target.value = '' }} />
          {samples.some((s) => s.status === 'error') && <p className="mt-2 text-xs text-rose-300">{samples.find((s) => s.status === 'error')?.error}</p>}
          <p className="mt-2 text-xs text-slate-500">{modelsReady ? 'Use 2 to 5 clear, front-facing photos in different lighting for best accuracy.' : 'Loading face models…'}</p>
          {camOpen && <WebcamCapture onClose={() => setCamOpen(false)} onCapture={(b) => addBlobs([b])} />}
        </div>
      </div>
      {!person && (
        <label className="mt-5 flex items-start gap-3 rounded-xl bg-white/[0.03] p-3 text-sm text-slate-300 ring-1 ring-inset ring-white/10">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 size-4 accent-brand-500" />
          This person has agreed to have their face enrolled for building access and recognition.
        </label>
      )}
      <div className="mt-4"><ErrorText>{error}</ErrorText></div>
      <div className="mt-5 flex items-center justify-between gap-2">
        {person ? <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={remove}>Remove</Button> : <span />}
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={busy} disabled={pending}>{person ? 'Save' : 'Enrol person'}</Button>
        </div>
      </div>
    </Modal>
  )
}

function WebcamCapture({ onCapture, onClose }: { onCapture: (b: Blob) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let stream: MediaStream | null = null
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 } }, audio: false })
      .then((s) => {
        stream = s
        if (video.current) video.current.srcObject = s
      })
      .catch(() => setErr('Camera access was blocked. Allow camera access, or upload a photo instead.'))
    if (!navigator.mediaDevices) setErr('Camera needs a secure (https) connection.')
    return () => stream?.getTracks().forEach((t) => t.stop())
  }, [])
  const snap = () => {
    const v = video.current
    if (!v || !v.videoWidth) return
    const c = document.createElement('canvas')
    c.width = v.videoWidth
    c.height = v.videoHeight
    c.getContext('2d')!.drawImage(v, 0, 0)
    c.toBlob((b) => b && onCapture(b), 'image/jpeg', 0.92)
  }
  return (
    <div className="mt-3 overflow-hidden rounded-xl ring-1 ring-white/10">
      {err ? <p className="p-4 text-sm text-rose-300">{err}</p> : <video ref={video} autoPlay playsInline muted className="aspect-video w-full -scale-x-100 bg-black object-cover" />}
      <div className="flex justify-end gap-2 bg-white/[0.03] p-2">
        <Button size="sm" variant="ghost" onClick={onClose}>Done</Button>
        {!err && <Button size="sm" onClick={snap} icon={<CameraIcon className="size-3.5" />}>Capture</Button>}
      </div>
    </div>
  )
}
