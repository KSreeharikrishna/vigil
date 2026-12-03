import { Bell, CheckCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertRow, alertMeta } from '../components/AlertRow'
import { Badge, Button, Card, Empty, Loading, Modal, PageHeader } from '../components/ui'
import { api, type Alert } from '../lib/api'
import { fmtFull } from '../lib/format'
import { useEvents, useFetch, useLiveEvent } from '../lib/state'

export default function Alerts() {
  const [onlyOpen, setOnlyOpen] = useState(false)
  const [open, setOpen] = useState<Alert | null>(null)
  const { setUnread } = useEvents()
  const { data, reload, setData } = useFetch<{ total: number; unacknowledged: number; items: Alert[] }>(`/api/alerts?limit=200${onlyOpen ? '&unacknowledged=true' : ''}`)
  useLiveEvent((e) => e.type === 'alert' && reload())
  useEffect(() => {
    if (data) setUnread(data.unacknowledged)
  }, [data, setUnread])

  const ack = async (a: Alert) => {
    const upd = await api.post<Alert>(`/api/alerts/${a.id}/ack`)
    setData((d) => d && { ...d, unacknowledged: Math.max(0, d.unacknowledged - 1), items: d.items.map((x) => (x.id === a.id ? { ...x, acknowledged_at: upd.acknowledged_at } : x)) })
  }
  const ackAll = async () => {
    await api.post('/api/alerts/ack-all')
    reload()
  }

  return (
    <div>
      <PageHeader
        title="Alerts"
        subtitle="Unknown faces, people outside their permitted zones, and cameras going offline."
        actions={
          <>
            <div className="flex rounded-xl p-1 ring-1 ring-inset ring-white/10">
              {[false, true].map((v) => (
                <button key={String(v)} onClick={() => setOnlyOpen(v)} className={`rounded-lg px-3 py-1.5 text-xs font-medium ${onlyOpen === v ? 'bg-white/10 text-white' : 'text-slate-400'}`}>
                  {v ? 'Open' : 'All'}
                </button>
              ))}
            </div>
            <Button variant="secondary" icon={<CheckCheck className="size-4" />} disabled={!data?.unacknowledged} onClick={ackAll}>
              Acknowledge all
            </Button>
          </>
        }
      />
      {!data ? (
        <Loading />
      ) : data.items.length === 0 ? (
        <Empty icon={<Bell className="size-5" />} title={onlyOpen ? 'No open alerts' : 'No alerts yet'} body="You'll be alerted here, in the mobile app and with a browser notification." />
      ) : (
        <Card className="divide-y divide-white/[0.05]">
          {data.items.map((a) => (
            <AlertRow key={a.id} alert={a} onAck={() => ack(a)} onOpen={() => setOpen(a)} />
          ))}
        </Card>
      )}
      <Modal open={!!open} onClose={() => setOpen(null)} title={open ? alertMeta[open.kind].label : ''}>
        {open && (
          <div>
            {open.snapshot_url && <img src={open.snapshot_url} alt="Snapshot" className="mb-4 w-full rounded-xl ring-1 ring-white/10" />}
            <p className="font-medium text-white">{open.message}</p>
            <p className="mt-1 text-sm text-slate-400">
              {fmtFull(open.created_at)} · {open.camera_name ?? 'camera removed'}
            </p>
            <div className="mt-2">{open.acknowledged_at ? <Badge>Acknowledged</Badge> : <Badge tone="red" dot>Open</Badge>}</div>
            <div className="mt-6 flex flex-wrap justify-end gap-2">
              {open.camera_id && (
                <Link to={`/app/live/${open.camera_id}`}>
                  <Button variant="secondary">Watch live</Button>
                </Link>
              )}
              <Link to={`/app/recordings${open.camera_id ? `?camera=${open.camera_id}&at=${encodeURIComponent(open.created_at)}` : ''}`}>
                <Button variant="secondary">Footage</Button>
              </Link>
              {!open.acknowledged_at && (
                <Button
                  onClick={async () => {
                    await ack(open)
                    setOpen(null)
                  }}
                >
                  Acknowledge
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
