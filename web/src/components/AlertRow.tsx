import clsx from 'clsx'
import { Check, MapPinned, MapPinOff, ShieldAlert, ShieldX, WifiOff } from 'lucide-react'
import type { Alert } from '../lib/api'
import { ago, fmtFull } from '../lib/format'

export const alertMeta = {
  intruder: { label: 'Intruder', icon: ShieldX, cls: 'bg-rose-500/15 text-rose-300' },
  zone_violation: { label: 'Restricted room', icon: ShieldAlert, cls: 'bg-amber-500/15 text-amber-300' },
  camera_offline: { label: 'Camera offline', icon: WifiOff, cls: 'bg-white/10 text-slate-300' },
  camera_moved: { label: 'Camera moved', icon: MapPinned, cls: 'bg-sky-500/15 text-sky-300' },
  camera_lost: { label: 'Choose a room', icon: MapPinOff, cls: 'bg-violet-500/15 text-violet-300' },
}

export function AlertRow({ alert, compact, onAck, onOpen }: { alert: Alert; compact?: boolean; onAck?: () => void; onOpen?: () => void }) {
  const m = alertMeta[alert.kind]
  return (
    <div className={clsx('flex items-center gap-3 px-4 py-3', alert.acknowledged_at && !compact && 'opacity-60')}>
      <button onClick={onOpen} className="shrink-0" disabled={!onOpen}>
        {alert.snapshot_url && !compact ? (
          <img src={alert.snapshot_url} alt="" className="h-12 w-16 rounded-lg object-cover ring-1 ring-white/10 sm:h-14 sm:w-20" />
        ) : (
          <div className={clsx('grid size-9 place-items-center rounded-xl', m.cls)}>
            <m.icon className="size-[18px]" />
          </div>
        )}
      </button>
      <button onClick={onOpen} disabled={!onOpen} className="min-w-0 flex-1 text-left">
        <p className="truncate text-sm font-medium text-white">{alert.message}</p>
        <p className="truncate text-xs text-slate-500" title={fmtFull(alert.created_at)}>
          {m.label} · {alert.camera_name ?? 'camera removed'} · {ago(alert.created_at)}
        </p>
      </button>
      {!alert.acknowledged_at && !compact && onAck && (
        <button onClick={onAck} className="flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-300 ring-1 ring-inset ring-white/10 hover:bg-white/5" title="Mark as seen">
          <Check className="size-3.5" /> <span className="hidden sm:inline">Acknowledge</span>
        </button>
      )}
      {!alert.acknowledged_at && compact && <span className="size-2 shrink-0 rounded-full bg-rose-400" />}
    </div>
  )
}
