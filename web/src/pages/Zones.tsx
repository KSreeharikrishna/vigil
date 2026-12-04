import { Map, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Badge, Button, Card, Empty, ErrorText, Loading, Modal, PageHeader, Toggle } from '../components/ui'
import { api, type Camera, type Person, type Zone } from '../lib/api'
import { useFetch } from '../lib/state'

const palette = ['#6366f1', '#22c55e', '#f59e0b', '#ef4444', '#06b6d4', '#ec4899', '#a855f7', '#84cc16']

export default function Zones() {
  const { data: zones, reload } = useFetch<Zone[]>('/api/zones')
  const { data: cams } = useFetch<Camera[]>('/api/cameras')
  const { data: people } = useFetch<Person[]>('/api/people')
  const [editing, setEditing] = useState<Zone | 'new' | null>(null)
  if (!zones || !cams || !people) return <Loading />
  return (
    <div>
      <PageHeader title="Zones" subtitle="Areas of your building. Assign each camera to a zone and choose who may enter it." actions={<Button icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>Add zone</Button>} />
      {zones.length === 0 ? (
        <Empty icon={<Map className="size-5" />} title="No zones" action={<Button onClick={() => setEditing('new')}>Add zone</Button>} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {zones.map((z) => {
            const zc = cams.filter((c) => c.zone_id === z.id)
            const zp = people.filter((p) => p.zone_ids.includes(z.id))
            return (
              <Card key={z.id} className="p-5">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <span className="size-3 rounded-full ring-4 ring-white/5" style={{ background: z.color }} />
                    <p className="font-semibold text-white">{z.name}</p>
                  </div>
                  <button onClick={() => setEditing(z)} className="rounded-lg p-1.5 text-slate-500 hover:bg-white/5 hover:text-white" title="Edit">
                    <Pencil className="size-4" />
                  </button>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <p className="text-xs text-slate-500">Cameras</p>
                    <p className="mt-0.5 truncate text-slate-200">{zc.length ? zc.map((c) => c.name).join(', ') : '—'}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Allowed people</p>
                    <p className="mt-0.5 text-slate-200">{zp.length}</p>
                  </div>
                </div>
                <div className="mt-4">{z.alert_unknown ? <Badge tone="red" dot>Alerts on unknown faces</Badge> : <Badge>Unknown faces logged only</Badge>}</div>
              </Card>
            )
          })}
        </div>
      )}
      {editing && <ZoneModal zone={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload() }} />}
    </div>
  )
}

function ZoneModal({ zone, onClose, onSaved }: { zone: Zone | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(zone?.name ?? '')
  const [color, setColor] = useState(zone?.color ?? palette[0]!)
  const [alertUnknown, setAlertUnknown] = useState(zone?.alert_unknown ?? true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = async () => {
    setBusy(true)
    setError('')
    try {
      const body = { name, color, alert_unknown: alertUnknown }
      if (zone) await api.patch(`/api/zones/${zone.id}`, body)
      else await api.post('/api/zones', body)
      onSaved()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const remove = async () => {
    if (!zone || !confirm(`Delete zone ${zone.name}? Cameras in it will have no zone.`)) return
    await api.del(`/api/zones/${zone.id}`)
    onSaved()
  }
  return (
    <Modal open onClose={onClose} title={zone ? 'Edit zone' : 'Add zone'}>
      <div className="space-y-4">
        <div>
          <label className="label">Name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Server room" autoFocus />
        </div>
        <div>
          <label className="label">Colour</label>
          <div className="flex flex-wrap gap-2">
            {palette.map((c) => (
              <button key={c} onClick={() => setColor(c)} className={`size-8 rounded-full ring-offset-2 ring-offset-ink-850 ${color === c ? 'ring-2 ring-white' : ''}`} style={{ background: c }} aria-label={c} />
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between gap-4 rounded-xl bg-white/[0.03] p-3 ring-1 ring-inset ring-white/10">
          <div>
            <p className="text-sm font-medium text-white">Alert on unknown faces</p>
            <p className="text-xs text-slate-500">Turn off for public areas such as a shop floor. Entries are still logged.</p>
          </div>
          <Toggle checked={alertUnknown} onChange={setAlertUnknown} label="Alert on unknown faces" />
        </div>
        <ErrorText>{error}</ErrorText>
        <div className="flex items-center justify-between">
          {zone ? <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={remove}>Delete</Button> : <span />}
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button onClick={save} loading={busy} disabled={!name.trim()}>Save</Button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
