import { router } from 'expo-router'
import { useState } from 'react'
import { Pressable, RefreshControl, ScrollView, Text, useWindowDimensions, View } from 'react-native'
import { LiveFeed } from '../../components/LiveFeed'
import { Badge, Card, Empty, Loading, s } from '../../components/ui'
import type { Camera, Space } from '../../lib/api'
import { useFetch, useLiveEvent } from '../../lib/session'
import { colors } from '../../lib/theme'

type Group = { key: string; title: string; rooms: { name: string; cams: Camera[] }[] }

/** Cameras grouped by space (house, office), then by room. */
function group(cams: Camera[], spaces: Space[]): Group[] {
  const out: Group[] = []
  for (const sp of spaces) {
    const inSpace = cams.filter((c) => c.space_id === sp.id)
    if (!inSpace.length) continue
    const rooms = new Map<string, Camera[]>()
    for (const c of inSpace) rooms.set(c.zone_name ?? '', [...(rooms.get(c.zone_name ?? '') ?? []), c])
    out.push({ key: `s${sp.id}`, title: sp.name, rooms: [...rooms].sort(([a], [b]) => a.localeCompare(b)).map(([name, list]) => ({ name, cams: list })) })
  }
  const loose = cams.filter((c) => c.space_id === null)
  if (loose.length) out.push({ key: 'none', title: 'Cameras without a room', rooms: [{ name: '', cams: loose }] })
  return out
}

export default function Live() {
  const { width } = useWindowDimensions()
  const cols = width >= 1100 ? 3 : width >= 700 ? 2 : 1
  const cams = useFetch<Camera[]>('/api/cameras')
  const spaces = useFetch<Space[]>('/api/spaces')
  const [filter, setFilter] = useState<string>('all')
  useLiveEvent((e) => (e.type === 'camera_status' || e.type === 'camera_placement') && cams.reload())
  if (!cams.data || !spaces.data) return <Loading />
  const groups = group(cams.data, spaces.data).filter((g) => filter === 'all' || g.key === filter)
  const cardWidth = `${100 / cols}%` as const
  return (
    <ScrollView
      contentContainerStyle={{ padding: 12, gap: 16 }}
      refreshControl={<RefreshControl refreshing={cams.refreshing} onRefresh={() => { cams.refresh(); spaces.reload() }} tintColor={colors.muted} />}
    >
      {spaces.data.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {[{ key: 'all', name: 'All spaces' }, ...spaces.data.map((sp) => ({ key: `s${sp.id}`, name: sp.name }))].map((o) => (
            <Pressable key={o.key} onPress={() => setFilter(o.key)} style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12, borderWidth: 1, borderColor: filter === o.key ? colors.brand : colors.border, backgroundColor: filter === o.key ? colors.brandSoft : 'transparent' }}>
              <Text style={{ color: filter === o.key ? colors.text : colors.muted, fontSize: 13 }}>{o.name}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
      {cams.data.length === 0 && <Empty title="No cameras yet" body="Add one on the website, then open the camera link on a phone or laptop." />}
      {groups.map((g) => (
        <View key={g.key} style={{ gap: 10 }}>
          <Text style={{ color: colors.text, fontWeight: '700', fontSize: 16 }}>{g.title}</Text>
          {g.rooms.map((r) => (
            <View key={r.name} style={{ gap: 8 }}>
              {r.name ? <Text style={{ color: colors.faint, fontSize: 12, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.6 }}>{r.name}</Text> : null}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6 }}>
                {r.cams.map((c) => (
                  <Pressable key={c.id} style={{ width: cardWidth, padding: 6 }} onPress={() => router.push(`/camera/${c.id}`)}>
                    <Card>
                      <LiveFeed cameraId={c.id} />
                      <View style={[s.row, { justifyContent: 'space-between' }]}>
                        <View style={{ flex: 1 }}>
                          <Text style={s.title}>{c.name}</Text>
                          <Text style={s.sub}>{c.movable ? 'Movable · room detected automatically' : 'Fixed camera'}</Text>
                        </View>
                        {c.placement === 'unsure' ? <Badge tone="violet">Room?</Badge> : null}
                        <Badge tone={c.online ? 'green' : 'slate'}>{c.online ? 'Live' : 'Offline'}</Badge>
                      </View>
                    </Card>
                  </Pressable>
                ))}
              </View>
            </View>
          ))}
        </View>
      ))}
    </ScrollView>
  )
}
