import { Ionicons } from '@expo/vector-icons'
import { Image } from 'expo-image'
import { Pressable, Text, View } from 'react-native'
import { mediaUrl, type Alert, type Visit } from '../lib/api'
import { ago, fmtTime, since } from '../lib/format'
import { colors } from '../lib/theme'
import { Avatar, Badge, s } from './ui'

const meta = {
  intruder: { label: 'Intruder', icon: 'shield-outline', color: colors.red, bg: colors.redSoft },
  zone_violation: { label: 'Restricted room', icon: 'warning-outline', color: colors.amber, bg: colors.amberSoft },
  camera_offline: { label: 'Camera offline', icon: 'cloud-offline-outline', color: colors.muted, bg: colors.surface2 },
  camera_moved: { label: 'Camera moved', icon: 'navigate-outline', color: colors.sky, bg: colors.skySoft },
  camera_lost: { label: 'Choose a room', icon: 'help-circle-outline', color: colors.violet, bg: colors.violetSoft },
} as const

export function AlertItem({ alert, compact, onPress, onAck }: { alert: Alert; compact?: boolean; onPress?: () => void; onAck?: () => void }) {
  const m = meta[alert.kind]
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={[s.row, alert.acknowledged_at && !compact ? { opacity: 0.55 } : null]}>
      {alert.snapshot_url && !compact ? (
        <Image source={{ uri: mediaUrl(alert.snapshot_url) }} style={{ width: 64, height: 48, borderRadius: 8 }} contentFit="cover" />
      ) : (
        <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: m.bg, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={m.icon} size={18} color={m.color} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Text style={s.title} numberOfLines={2}>
          {alert.message}
        </Text>
        <Text style={s.sub} numberOfLines={1}>
          {m.label} · {alert.camera_name ?? 'camera removed'} · {ago(alert.created_at)}
        </Text>
      </View>
      {!alert.acknowledged_at && onAck && (
        <Pressable onPress={onAck} hitSlop={8} style={{ padding: 8, borderRadius: 10, borderWidth: 1, borderColor: colors.border }}>
          <Ionicons name="checkmark" size={18} color={colors.textDim} />
        </Pressable>
      )}
      {!alert.acknowledged_at && compact && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.red }} />}
    </Pressable>
  )
}

export function VisitItem({ v, onPress }: { v: Visit; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={s.row}>
      <Avatar name={v.label} uri={mediaUrl(v.person_photo_url ?? v.snapshot_url)} unknown={!v.person_id} size={42} />
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={s.title} numberOfLines={1}>
            {v.label}
          </Text>
          <VisitBadge v={v} />
        </View>
        <Text style={s.sub} numberOfLines={1}>
          In {fmtTime(v.entered_at)} · {v.exited_at ? `Out ${fmtTime(v.exited_at)}` : 'Inside'} · {since(v.entered_at, v.exited_at ?? v.last_seen_at)} · {v.zone_name ?? v.camera_name ?? '—'}
        </Text>
      </View>
    </Pressable>
  )
}

export function VisitBadge({ v }: { v: Visit }) {
  if (!v.person_id) return <Badge tone="red">Unknown</Badge>
  if (!v.authorized) return <Badge tone="amber">Not allowed</Badge>
  return <Badge tone="green">Authorised</Badge>
}
