import { Bell, Camera as CameraIcon, Plus, ShieldAlert, UserCheck, Users } from 'lucide-react'
import { Link } from 'react-router-dom'
import { AlertRow } from '../components/AlertRow'
import { Section } from '../components/Layout'
import { LiveView } from '../components/LiveView'
import { Avatar, Badge, Button, Card, Empty, Loading, PageHeader, Stat } from '../components/ui'
import type { Camera, Overview as O } from '../lib/api'
import { since } from '../lib/format'
import { useAuth, useFetch, useLiveEvent } from '../lib/state'

export default function Overview() {
  const { user } = useAuth()
  const { data, reload } = useFetch<O>('/api/overview')
  const { data: cams, reload: reloadCams } = useFetch<Camera[]>('/api/cameras')
  useLiveEvent((e) => {
    reload()
    if (e.type === 'camera_status') reloadCams()
  })
  if (!data || !cams) return <Loading />
  const hour = new Date().getHours()
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'

  return (
    <div>
      <PageHeader
        title={`${greet}, ${user?.name.split(' ')[0] ?? ''}`}
        subtitle={data.alerts_unacknowledged ? `${data.alerts_unacknowledged} alert${data.alerts_unacknowledged > 1 ? 's' : ''} need your attention.` : 'All quiet. Nothing needs your attention.'}
        actions={
          <Link to="/app/cameras">
            <Button variant="secondary" icon={<Plus className="size-4" />}>Add camera</Button>
          </Link>
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <Stat label="Cameras online" value={`${data.cameras.online}/${data.cameras.total}`} icon={<CameraIcon className="size-4" />} tone={data.cameras.total && data.cameras.online < data.cameras.total ? 'amber' : 'green'} />
        <Stat label="On site now" value={data.present.length} icon={<UserCheck className="size-4" />} hint={`${data.people} people enrolled`} />
        <Stat label="Visits today" value={data.visits_24h} icon={<Users className="size-4" />} hint={`${data.unknown_24h} unknown`} tone="brand" />
        <Stat label="Open alerts" value={data.alerts_unacknowledged} icon={<Bell className="size-4" />} tone={data.alerts_unacknowledged ? 'red' : 'green'} />
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-3">
        <Section title="Cameras" className="lg:col-span-2" action={<Link to="/app/live" className="text-xs font-medium text-brand-300 hover:text-brand-200">Open live view</Link>}>
          {cams.length === 0 ? (
            <Empty icon={<CameraIcon className="size-5" />} title="No cameras yet" body="Add a camera and pair a phone, laptop or PC webcam by scanning a QR code." action={<Link to="/app/cameras"><Button icon={<Plus className="size-4" />}>Add camera</Button></Link>} />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {cams.slice(0, 4).map((c) => (
                <Link key={c.id} to={`/app/live/${c.id}`} className="card group overflow-hidden">
                  <LiveView cameraId={c.id} className="aspect-video" />
                  <div className="flex items-center justify-between px-4 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-white">{c.name}</p>
                      <p className="truncate text-xs text-slate-500">{c.zone_name ? `${c.space_name ? `${c.space_name} › ` : ''}${c.zone_name}` : 'No room'}</p>
                    </div>
                    <Badge tone={c.online ? 'green' : 'slate'} dot>{c.online ? 'Live' : 'Offline'}</Badge>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </Section>

        <div className="space-y-8">
          <Section title="On site now">
            <Card className="divide-y divide-white/[0.05]">
              {data.present.length === 0 && <p className="p-5 text-center text-sm text-slate-500">Nobody is in view right now.</p>}
              {data.present.map((p) => (
                <div key={p.visit_id} className="flex items-center gap-3 px-4 py-3">
                  <Avatar name={p.label} src={p.photo_url} size={34} tone={p.person_id ? undefined : 'unknown'} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-white">{p.label}</p>
                    <p className="truncate text-xs text-slate-500">{p.zone_name ?? p.camera_name} · for {since(p.since)}</p>
                  </div>
                  {!p.authorized && <Badge tone={p.person_id ? 'amber' : 'red'}>{p.person_id ? 'Not allowed' : 'Unknown'}</Badge>}
                </div>
              ))}
            </Card>
          </Section>
          <Section title="Recent alerts" action={<Link to="/app/alerts" className="text-xs font-medium text-brand-300 hover:text-brand-200">View all</Link>}>
            <Card className="divide-y divide-white/[0.05]">
              {data.recent_alerts.length === 0 && (
                <div className="flex flex-col items-center gap-2 p-6 text-center text-sm text-slate-500">
                  <ShieldAlert className="size-5" /> No alerts yet
                </div>
              )}
              {data.recent_alerts.slice(0, 5).map((a) => (
                <AlertRow key={a.id} alert={a} compact />
              ))}
            </Card>
          </Section>
        </div>
      </div>
    </div>
  )
}
