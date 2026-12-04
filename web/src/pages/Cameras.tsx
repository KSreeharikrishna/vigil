import { Camera as CameraIcon, Copy, ExternalLink, Laptop, Pencil, Plus, QrCode, Smartphone, Trash2 } from 'lucide-react'
import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import { Badge, Button, Card, Empty, ErrorText, Loading, Modal, PageHeader } from '../components/ui'
import { api, type Camera, type Pairing, type Zone } from '../lib/api'
import { ago } from '../lib/format'
import { useAuth, useFetch, useLiveEvent } from '../lib/state'

export default function Cameras() {
  const { user } = useAuth()
  const { data: cams, reload } = useFetch<Camera[]>('/api/cameras')
  const { data: zones } = useFetch<Zone[]>('/api/zones')
  const [editing, setEditing] = useState<Camera | 'new' | null>(null)
  const [pairing, setPairing] = useState<{ cam: string; p: Pairing } | null>(null)
  useLiveEvent((e) => e.type === 'camera_status' && reload())
  if (!cams || !zones) return <Loading />
  const limit = user?.limits?.cameras ?? 0

  const repair = async (c: Camera) => {
    const p = await api.post<Pairing>(`/api/cameras/${c.id}/pair`)
    setPairing({ cam: c.name, p })
  }

  return (
    <div>
      <PageHeader
        title="Cameras"
        subtitle={`Any phone, tablet, laptop or PC webcam can be a camera. ${cams.length} of ${limit} used on your plan.`}
        actions={<Button icon={<Plus className="size-4" />} onClick={() => setEditing('new')} disabled={cams.length >= limit}>Add camera</Button>}
      />
      {cams.length === 0 ? (
        <Empty icon={<CameraIcon className="size-5" />} title="No cameras yet" body="Create a camera, then scan its QR code with a phone (or open the link on a laptop) to start streaming." action={<Button icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>Add camera</Button>} />
      ) : (
        <Card className="divide-y divide-white/[0.05]">
          {cams.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-4 sm:flex-nowrap">
              <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/5 text-slate-300">
                {/iphone|android|mobile/i.test(c.device_info) ? <Smartphone className="size-5" /> : <Laptop className="size-5" />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="truncate font-medium text-white">{c.name}</p>
                  <Badge tone={c.online ? 'green' : c.paired ? 'slate' : 'amber'} dot>{c.online ? 'Live' : c.paired ? 'Offline' : 'Not paired'}</Badge>
                </div>
                <p className="truncate text-xs text-slate-500">
                  {c.zone_name ?? 'No zone'} · Recording {c.record_mode === 'off' ? 'off' : 'on'} · {c.paired ? `last seen ${ago(c.last_seen_at)}` : 'waiting for a device'}
                </p>
              </div>
              <div className="flex gap-1.5">
                <Button size="sm" variant="secondary" icon={<QrCode className="size-3.5" />} onClick={() => repair(c)}>
                  {c.paired ? 'Pair new device' : 'Pair'}
                </Button>
                <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => setEditing(c)}>Edit</Button>
              </div>
            </div>
          ))}
        </Card>
      )}
      {editing && (
        <CameraModal
          cam={editing === 'new' ? null : editing}
          zones={zones}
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

function CameraModal({ cam, zones, onClose, onSaved }: { cam: Camera | null; zones: Zone[]; onClose: () => void; onSaved: (c?: Camera) => void }) {
  const [name, setName] = useState(cam?.name ?? '')
  const [zoneId, setZoneId] = useState<string>(cam?.zone_id ? String(cam.zone_id) : zones[0] ? String(zones[0].id) : '')
  const [record, setRecord] = useState(cam?.record_mode ?? 'continuous')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = async () => {
    setBusy(true)
    setError('')
    try {
      if (cam) {
        await api.patch(`/api/cameras/${cam.id}`, { name, zone_id: zoneId ? Number(zoneId) : null, clear_zone: !zoneId, record_mode: record })
        onSaved()
      } else {
        onSaved(await api.post<Camera>('/api/cameras', { name, zone_id: zoneId ? Number(zoneId) : null, record_mode: record }))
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
          <label className="label">Zone it watches</label>
          <select className="input" value={zoneId} onChange={(e) => setZoneId(e.target.value)}>
            <option value="">No zone</option>
            {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
          </select>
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
