import clsx from 'clsx'
import { Building2, Camera as CameraIcon, DoorOpen, Footprints, MapPin, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge, Button, Card, Empty, ErrorText, Loading, Modal, PageHeader, Toggle } from '../components/ui'
import { api, type Camera, type Person, type Space, type Zone } from '../lib/api'
import { useAuth, useFetch, useLiveEvent } from '../lib/state'

const palette = ['#6366f1', '#22c55e', '#f59e0b', '#ef4444', '#06b6d4', '#ec4899', '#a855f7', '#84cc16']

export default function Spaces() {
  const { user } = useAuth()
  const { data: spaces, reload: reloadSpaces } = useFetch<Space[]>('/api/spaces')
  const { data: zones, reload: reloadZones } = useFetch<Zone[]>('/api/zones')
  const { data: cams, reload: reloadCams } = useFetch<Camera[]>('/api/cameras')
  const { data: people } = useFetch<Person[]>('/api/people')
  const [editSpace, setEditSpace] = useState<Space | 'new' | null>(null)
  const [editRoom, setEditRoom] = useState<{ room: Zone | null; spaceId: number } | null>(null)
  useLiveEvent((e) => (e.type === 'camera_status' || e.type === 'camera_placement') && reloadCams())
  if (!spaces || !zones || !cams || !people) return <Loading />
  const reload = () => {
    reloadSpaces()
    reloadZones()
    reloadCams()
  }
  const max = user?.limits?.spaces
  const atLimit = max != null && spaces.length >= max
  const unplaced = cams.filter((c) => !c.zone_id)

  return (
    <div>
      <PageHeader
        title="Spaces & rooms"
        subtitle={
          <>
            A space is a house, office or site. Each space has rooms, and each camera watches one room. Movable cameras switch rooms on their own when you carry them somewhere else.
            {max != null && ` ${spaces.length} of ${max} spaces used on your plan.`}
          </>
        }
        actions={<Button icon={<Plus className="size-4" />} onClick={() => setEditSpace('new')} disabled={atLimit}>Add space</Button>}
      />
      <div className="space-y-8">
        {spaces.map((s) => {
          const rooms = zones.filter((z) => z.space_id === s.id)
          return (
            <section key={s.id}>
              <div className="mb-3 flex flex-wrap items-center gap-3">
                <div className="grid size-10 place-items-center rounded-xl bg-brand-500/15 text-brand-300">
                  <Building2 className="size-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-lg font-semibold text-white">{s.name}</h2>
                  <p className="truncate text-xs text-slate-500">
                    {s.address && <><MapPin className="mr-1 inline size-3" />{s.address} · </>}
                    {plural(rooms.length, 'room')} · {plural(cams.filter((c) => c.space_id === s.id).length, 'camera')}
                  </p>
                </div>
                <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => setEditSpace(s)}>Edit</Button>
                <Button size="sm" variant="secondary" icon={<Plus className="size-3.5" />} onClick={() => setEditRoom({ room: null, spaceId: s.id })}>Add room</Button>
              </div>
              {rooms.length === 0 ? (
                <Empty icon={<DoorOpen className="size-5" />} title="No rooms yet" body="Add the rooms of this space, such as Living room, Kitchen or Lobby." action={<Button onClick={() => setEditRoom({ room: null, spaceId: s.id })}>Add room</Button>} />
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {rooms.map((z) => (
                    <RoomCard key={z.id} room={z} cams={cams.filter((c) => c.zone_id === z.id)} allowed={people.filter((p) => p.zone_ids.includes(z.id)).length} onEdit={() => setEditRoom({ room: z, spaceId: s.id })} />
                  ))}
                </div>
              )}
            </section>
          )
        })}
        {unplaced.length > 0 && (
          <section>
            <h2 className="mb-3 text-sm font-semibold text-slate-300">Cameras without a room</h2>
            <Card className="flex flex-wrap gap-2 p-4">
              {unplaced.map((c) => <CamChip key={c.id} cam={c} />)}
              <Link to="/app/cameras" className="ml-auto self-center text-xs text-brand-300 hover:underline">Choose rooms on the Cameras page</Link>
            </Card>
          </section>
        )}
      </div>
      {editSpace && <SpaceModal space={editSpace === 'new' ? null : editSpace} onlyOne={spaces.length <= 1} onClose={() => setEditSpace(null)} onSaved={() => { setEditSpace(null); reload() }} />}
      {editRoom && <RoomModal room={editRoom.room} spaceId={editRoom.spaceId} spaces={spaces} nextColor={palette[zones.length % palette.length]!} onClose={() => setEditRoom(null)} onSaved={() => { setEditRoom(null); reload() }} />}
    </div>
  )
}

function RoomCard({ room, cams, allowed, onEdit }: { room: Zone; cams: Camera[]; allowed: number; onEdit: () => void }) {
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-3">
          <span className="size-3 rounded-full ring-4 ring-white/5" style={{ background: room.color }} />
          <p className="font-semibold text-white">{room.name}</p>
        </div>
        <button onClick={onEdit} className="rounded-lg p-1.5 text-slate-500 hover:bg-white/5 hover:text-white" title="Edit room">
          <Pencil className="size-4" />
        </button>
      </div>
      <div className="mt-4 flex min-h-8 flex-wrap gap-1.5">
        {cams.length ? cams.map((c) => <CamChip key={c.id} cam={c} />) : <p className="text-sm text-slate-500">No cameras in this room</p>}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
        <Badge>{allowed} allowed {allowed === 1 ? 'person' : 'people'}</Badge>
        {room.alert_unknown ? <Badge tone="red" dot>Alerts on unknown faces</Badge> : <Badge>Unknown faces logged only</Badge>}
      </div>
    </Card>
  )
}

function CamChip({ cam }: { cam: Camera }) {
  return (
    <Link
      to={`/app/live/${cam.id}`}
      title={cam.movable ? 'Movable camera: its room is detected automatically' : 'Fixed camera'}
      className={clsx(
        'flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs ring-1 ring-inset hover:bg-white/5',
        cam.placement === 'unsure' ? 'text-violet-200 ring-violet-500/40' : 'text-slate-200 ring-white/10',
      )}
    >
      <span className={clsx('size-1.5 rounded-full', cam.online ? 'bg-emerald-400' : 'bg-slate-500')} />
      {cam.movable ? <Footprints className="size-3 text-sky-300" /> : <CameraIcon className="size-3 text-slate-400" />}
      {cam.name}
      {cam.placement === 'unsure' && <span className="text-violet-300">· room?</span>}
    </Link>
  )
}

function SpaceModal({ space, onlyOne, onClose, onSaved }: { space: Space | null; onlyOne: boolean; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(space?.name ?? '')
  const [address, setAddress] = useState(space?.address ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = async () => {
    setBusy(true)
    setError('')
    try {
      if (space) await api.patch(`/api/spaces/${space.id}`, { name, address })
      else await api.post('/api/spaces', { name, address })
      onSaved()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const remove = async () => {
    if (!space || !confirm(`Delete ${space.name} and its ${space.rooms} rooms? Its cameras stay, without a room. Entry and exit logs are kept.`)) return
    try {
      await api.del(`/api/spaces/${space.id}`)
      onSaved()
    } catch (e) {
      setError((e as Error).message)
    }
  }
  return (
    <Modal open onClose={onClose} title={space ? 'Edit space' : 'Add space'}>
      <div className="space-y-4">
        <div>
          <label className="label">Name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Home, Beach house, Head office" autoFocus />
        </div>
        <div>
          <label className="label">Address or note (optional)</label>
          <input className="input" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="e.g. 12 Park Lane" />
        </div>
        <ErrorText>{error}</ErrorText>
        <div className="flex items-center justify-between">
          {space && !onlyOne ? <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={remove}>Delete</Button> : <span />}
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button onClick={save} loading={busy} disabled={!name.trim()}>Save</Button>
          </div>
        </div>
      </div>
    </Modal>
  )
}

function RoomModal({ room, spaceId, spaces, nextColor, onClose, onSaved }: { room: Zone | null; spaceId: number; spaces: Space[]; nextColor: string; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(room?.name ?? '')
  const [space, setSpace] = useState(String(room?.space_id ?? spaceId))
  const [color, setColor] = useState(room?.color ?? nextColor)
  const [alertUnknown, setAlertUnknown] = useState(room?.alert_unknown ?? true)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const save = async () => {
    setBusy(true)
    setError('')
    try {
      const body = { name, color, alert_unknown: alertUnknown, space_id: Number(space) }
      if (room) await api.patch(`/api/zones/${room.id}`, body)
      else await api.post('/api/zones', body)
      onSaved()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const remove = async () => {
    if (!room || !confirm(`Delete room ${room.name}? Cameras in it will have no room.`)) return
    await api.del(`/api/zones/${room.id}`)
    onSaved()
  }
  const relearn = async () => {
    if (!room) return
    await api.del(`/api/zones/${room.id}/learned`)
    setNote('Done. Cameras in this room will learn how it looks again over the next few seconds.')
  }
  return (
    <Modal open onClose={onClose} title={room ? 'Edit room' : 'Add room'}>
      <div className="space-y-4">
        <div>
          <label className="label">Name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Living room" autoFocus />
        </div>
        {spaces.length > 1 && (
          <div>
            <label className="label">Space</label>
            <select className="input" value={space} onChange={(e) => setSpace(e.target.value)}>
              {spaces.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        )}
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
        {room && (
          <div className="flex items-center justify-between gap-4 rounded-xl bg-white/[0.03] p-3 ring-1 ring-inset ring-white/10">
            <div>
              <p className="text-sm font-medium text-white">Redecorated or moved furniture?</p>
              <p className="text-xs text-slate-500">{note || 'Movable cameras recognise rooms by how they look. Reset this if the room has changed a lot.'}</p>
            </div>
            <Button size="sm" variant="secondary" icon={<RotateCcw className="size-3.5" />} onClick={relearn}>Relearn</Button>
          </div>
        )}
        <ErrorText>{error}</ErrorText>
        <div className="flex items-center justify-between">
          {room ? <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={remove}>Delete</Button> : <span />}
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button onClick={save} loading={busy} disabled={!name.trim()}>Save</Button>
          </div>
        </div>
      </div>
    </Modal>
  )
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
