import { LogOut, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Avatar, Button, Card, ErrorText, Modal, PageHeader } from '../components/ui'
import { api } from '../lib/api'
import { fmtFull } from '../lib/format'
import { useAuth } from '../lib/state'

export default function Account() {
  const { user, logout, refresh } = useAuth()
  const navigate = useNavigate()
  const [confirm, setConfirm] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!user) return null
  const remove = async () => {
    setBusy(true)
    try {
      await api.del('/api/me')
      await refresh()
      navigate('/')
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <div className="max-w-2xl">
      <PageHeader title="Account" />
      <Card className="flex items-center gap-4 p-5">
        <Avatar name={user.name} src={user.picture || null} size={56} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-semibold text-white">{user.name}</p>
          <p className="truncate text-sm text-slate-400">{user.email}</p>
          <p className="mt-0.5 text-xs text-slate-500">Plan: {user.plan_name ?? 'none'}{user.current_period_end ? ` · until ${fmtFull(user.current_period_end)}` : ''}</p>
        </div>
        <Button
          variant="secondary"
          icon={<LogOut className="size-4" />}
          onClick={async () => {
            await logout()
            navigate('/')
          }}
        >
          Sign out
        </Button>
      </Card>
      <Card className="mt-6 border-rose-500/20 p-5">
        <h2 className="font-semibold text-white">Delete account</h2>
        <p className="mt-1 text-sm text-slate-400">Permanently deletes your cameras, enrolled faces, entry/exit logs, alerts and recordings, and cancels your subscription.</p>
        <Button className="mt-4" variant="danger" icon={<Trash2 className="size-4" />} onClick={() => setConfirm(true)}>
          Delete everything
        </Button>
      </Card>
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Delete account?">
        <p className="text-sm text-slate-300">This cannot be undone. Type <b>DELETE</b> to confirm.</p>
        <input className="input mt-4" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="DELETE" />
        <div className="mt-3"><ErrorText>{error}</ErrorText></div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirm(false)}>Cancel</Button>
          <Button variant="danger" disabled={typed !== 'DELETE'} loading={busy} onClick={remove}>Delete account</Button>
        </div>
      </Modal>
    </div>
  )
}
