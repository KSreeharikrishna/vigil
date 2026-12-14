import { Camera as CameraIcon, Check, Copy, ExternalLink, Footprints, Laptop, Pencil, Plus, QrCode, Smartphone, Trash2 } from 'lucide-react'
import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge, Button, Card, Empty, ErrorText, Loading, Modal, PageHeader, Toggle } from '../components/ui'
import { api, type Camera, type Pairing, type Space, type Zone } from '../lib/api'
import { ago } from '../lib/format'
import { useAuth, useFetch, useLiveEvent } from '../lib/state'

export default function Cameras() {
  const { user } = useAuth()
  const { data: cams, reload } = useFetch<Camera[]>('/api/cameras')
  const { data: zones } = useFetch<Zone[]>('/api/zones')
  const { data: spaces } = useFetch<Space[]>('/api/spaces')
  const [editing, setEditing] = useState<Camera | 'new' | null>(null)
  const [pairing, setPairing] = useState<{ cam: string; p: Pairing } | null>(null)
  useLiveEvent((e) => (e.type === 'camera_status' || e.type === 'camera_placement') && reload())
  if (!cams || !zones || !spaces) return <Loading />
  const limit = user?.limits?.cameras ?? null
  const atLimit = limit !== null && cams.length >= limit
  const confirmRoom = async (c: Camera) => {
    await api.post(`/api/cameras/${c.id}/confirm-room`)
    reload()
  }
  // Group the list by space, then room; cameras without a room come last.
  const groups = spaces
    .map((s) => ({ key: `s${s.id}`, title: s.name, cams: cams.filter((c) => c.space_id === s.id) }))
    .filter((g) => g.cams.length > 0)
  const loose = cams.filter((c) => c.space_id === null)
  if (loose.length) groups.push({ key: 'none', title: 'No room yet', cams: loose })

  const repair = async (c: Camera) => {
    const p = await api.post<Pairing>(`/api/cameras/${c.id}/pair`)
    setPairing({ cam: c.name, p })
  }

  return (
    <div>
      <PageHeader
        title="Cameras"
        subtitle={
          <>
            Any phone, tablet, laptop or PC webcam can be a camera.{' '}
            {limit === null ? `${cams.length} cameras connected.` : `${cams.length} of the ${limit} cameras you pay for are connected.`}
            {atLimit && (
              <>
                {' '}
                <Link to="/app/billing" className="text-brand-300 underline">Add cameras to your subscription</Link> to connect more.
              </>
            )}
          </>
        }
        actions={<Button icon={<Plus className="size-4" />} onClick={() => setEditing('new')} disabled={atLimit}>Add camera</Button>}
      />
      {cams.length === 0 ? (
        <Empty icon={<CameraIcon className="size-5" />} title="No cameras yet" body="Create a camera, then scan its QR code with a phone (or open the link on a laptop) to start streaming." action={<Button icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>Add camera</Button>} />
      ) : (
        <div className="space-y-6">
          {groups.map((g) => (
            <section key={g.key}>
              <h2 className="mb-2 text-sm font-semibold text-slate-300">{g.title}</h2>
              <Card className="divide-y divide-white/[0.05]">
                {g.cams.map((c) => (
                  <div key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-4 sm:flex-nowrap">
                    <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/5 text-slate-300">
                      {/iphone|android|mobile/i.test(c.device_info) ? <Smartphone className="size-5" /> : <Laptop className="size-5" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate font-medium text-white">{c.name}</p>
                        <Badge tone={c.online ? 'green' : c.paired ? 'slate' : 'amber'} dot>{c.online ? 'Live' : c.paired ? 'Offline' : 'Not paired'}</Badge>
                        {c.movable && <Badge tone="blue"><Footprints className="size-3" />Movable</Badge>}
                        {c.placement === 'unsure' && <Badge tone="violet">Room unclear</Badge>}
                      </div>
                      <p className="truncate text-xs text-slate-500">
                        {c.zone_name ? `${c.zone_name}${c.placed_by === 'auto' ? ` (detected ${ago(c.placed_at)})` : ''}` : 'No room'} · Recording {c.record_mode === 'off' ? 'off' : 'on'} · {c.paired ? `last seen ${ago(c.last_seen_at)}` : 'waiting for a device'}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {c.placement === 'unsure' && (
                        <Button size="sm" variant="secondary" icon={<Check className="size-3.5" />} onClick={() => confirmRoom(c)} title={`It is still in ${c.zone_name}`}>
                          Still here
                        </Button>
                      )}
                      <Button size="sm" variant="secondary" icon={<QrCode className="size-3.5" />} onClick={() => repair(c)}>
                        {c.paired ? 'Pair new device' : 'Pair'}
                      </Button>
                      <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => setEditing(c)}>{c.placement === 'unsure' ? 'Choose room' : 'Edit'}</Button>
                    </div>
                  </div>
                ))}
              </Card>
            </section>
          ))}
        </div>
      )}
      {editing && (
        <CameraModal
          cam={editing === 'new' ? null : editing}
          zones={zones}
          spaces={spaces}
          onClose={() => setEditing(null)}
          onSaved={(created) => {
            setEditing(null)
            reload()
            if (created?.pairing) setPairing({ cam: created.name, p: created.pairing })
          }}
        />
      )}
      {pairing && <PairModal name={pairing.cam} pairing={pairing.p} onClose={() => { setPairing(null); reload() }} />}
    </div>
  )
}

function CameraModal({ cam, zones, spaces, onClose, onSaved }: { cam: Camera | null; zones: Zone[]; spaces: Space[]; onClose: () => void; onSaved: (c?: Camera) => void }) {
  const [name, setName] = useState(cam?.name ?? '')
  const [zoneId, setZoneId] = useState<string>(cam?.zone_id ? String(cam.zone_id) : zones[0] ? String(zones[0].id) : '')
  const [record, setRecord] = useState(cam?.record_mode ?? 'continuous')
  const [movable, setMovable] = useState(cam?.movable ?? false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = async () => {
    setBusy(true)
    setError('')
    try {
      if (cam) {
        await api.patch(`/api/cameras/${cam.id}`, { name, zone_id: zoneId ? Number(zoneId) : null, clear_zone: !zoneId, record_mode: record, movable })
        onSaved()
      } else {
        onSaved(await api.post<Camera>('/api/cameras', { name, zone_id: zoneId ? Number(zoneId) : null, record_mode: record, movable }))
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const remove = async () => {
    if (!cam || !confirm(`Delete camera ${cam.name}? Its recordings stay until they expire.`)) return
    await api.del(`/api/cameras/${cam.id}`)
    onSaved()
  }
  return (
    <Modal open onClose={onClose} title={cam ? 'Edit camera' : 'Add camera'}>
      <div className="space-y-4">
        <div>
          <label className="label">Name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Front door" autoFocus />
        </div>
        <div>
          <label className="label">Room it watches</label>
          <select className="input" value={zoneId} onChange={(e) => setZoneId(e.target.value)}>
            <option value="">No room</option>
            {spaces.map((s) => (
              <optgroup key={s.id} label={s.name}>
                {zones.filter((z) => z.space_id === s.id).map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
              </optgroup>
            ))}
          </select>
        </div>
        <div className="flex items-center justify-between gap-4 rounded-xl bg-white/[0.03] p-3 ring-1 ring-inset ring-white/10">
          <div>
            <p className="text-sm font-medium text-white">Movable camera</p>
            <p className="text-xs text-slate-500">For a phone or laptop you carry around. When it's set down in another room, Vigil recognises the room from the view and moves the camera there. Rooms are learned from the cameras placed in them.</p>
          </div>
          <Toggle checked={movable} onChange={setMovable} label="Movable camera" />
        </div>
        <div>
          <label className="label">Recording</label>
          <select className="input" value={record} onChange={(e) => setRecord(e.target.value as Camera['record_mode'])}>
            <option value="continuous">Record continuously</option>
            <option value="off">Live only, don't record</option>
          </select>
        </div>
        <ErrorText>{error}</ErrorText>
        <div className="flex items-center justify-between">
          {cam ? <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={remove}>Delete</Button> : <span />}
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button onClick={save} loading={busy} disabled={!name.trim()}>{cam ? 'Save' : 'Create & pair'}</Button>
          </div>
        </div>
      </div>
    </Modal>
  )
}

function PairModal({ name, pairing, onClose }: { name: string; pairing: Pairing; onClose: () => void }) {
  const [qr, setQr] = useState('')
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    QRCode.toDataURL(pairing.url, { margin: 1, width: 440, color: { dark: '#0b1020', light: '#ffffff' } }).then(setQr)
  }, [pairing.url])
  const code = `${pairing.code.slice(0, 4)}-${pairing.code.slice(4)}`
  return (
    <Modal open onClose={onClose} title={`Pair “${name}”`}>
      <div className="flex flex-col items-center text-center">
        <p className="text-sm text-slate-400">Scan with the phone you want to use as this camera, or open the link on a laptop or PC.</p>
        {qr && <img src={qr} alt="Pairing QR code" className="mt-5 size-56 rounded-2xl bg-white p-2" />}
        <p className="mt-5 text-xs text-slate-500">Or enter this code on the camera page</p>
        <p className="mt-1 font-mono text-2xl font-semibold tracking-[0.2em] text-white">{code}</p>
        <p className="mt-1 text-xs text-slate-500">Valid for 15 minutes, one device.</p>
        <div className="mt-6 flex w-full flex-col gap-2 sm:flex-row">
          <Button
            variant="secondary"
            className="flex-1"
            icon={<Copy className="size-4" />}
            onClick={() => {
              navigator.clipboard?.writeText(pairing.url)
              setCopied(true)
            }}
          >
            {copied ? 'Copied' : 'Copy link'}
          </Button>
          <a href={pairing.url} target="_blank" rel="noreferrer" className="flex-1">
            <Button className="w-full" icon={<ExternalLink className="size-4" />}>Use this device</Button>
          </a>
        </div>
      </div>
    </Modal>
  )
}
