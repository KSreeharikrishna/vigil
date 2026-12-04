import { Ionicons } from '@expo/vector-icons'
import { useVideoPlayer, VideoView } from 'expo-video'
import { useMemo, useState } from 'react'
import { FlatList, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native'
import { Card, Empty, Loading, s } from '../components/ui'
import { mediaUrl, type Camera, type Recording } from '../lib/api'
import { fmtDuration, fmtTimeSec, localDay } from '../lib/format'
import { useFetch } from '../lib/session'
import { colors } from '../lib/theme'

function Player({ rec }: { rec: Recording }) {
  const player = useVideoPlayer(mediaUrl(rec.url) ?? null, (p) => {
    p.play()
  })
  return <VideoView player={player} style={{ width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000' }} nativeControls contentFit="contain" />
}

export default function Recordings() {
  const { width } = useWindowDimensions()
  const wide = width >= 900
  const [offset, setOffset] = useState(0)
  const [camera, setCamera] = useState<number | null>(null)
  const day = useMemo(() => {
    const d = new Date()
    d.setDate(d.getDate() - offset)
    return d
  }, [offset])
  const range = useMemo(() => {
    const s0 = new Date(`${localDay(day)}T00:00:00`)
    const e0 = new Date(s0)
    e0.setDate(e0.getDate() + 1)
    return `start=${encodeURIComponent(s0.toISOString())}&end=${encodeURIComponent(e0.toISOString())}`
  }, [day])
  const cams = useFetch<Camera[]>('/api/cameras')
  const recs = useFetch<Recording[]>(`/api/recordings?${range}${camera ? `&camera_id=${camera}` : ''}`)
  const [current, setCurrent] = useState<Recording | null>(null)
  const shown = current && recs.data?.some((r) => r.id === current.id) ? current : (recs.data?.[0] ?? null)

  return (
    <View style={{ flex: 1, flexDirection: wide ? 'row' : 'column' }}>
      <View style={{ flex: wide ? 2 : undefined, padding: wide ? 16 : 0 }}>
        {shown ? <Player key={shown.id} rec={shown} /> : <View style={{ aspectRatio: 16 / 9, backgroundColor: colors.bgDeep, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="film-outline" size={28} color={colors.faint} /></View>}
        {shown && (
          <Text style={[s.sub, { padding: 12 }]}>
            {shown.camera_name} · {fmtTimeSec(shown.started_at)} – {fmtTimeSec(shown.ended_at)}
          </Text>
        )}
      </View>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingTop: 8 }}>
          <Pressable onPress={() => setOffset(offset + 1)} hitSlop={10}><Ionicons name="chevron-back" size={22} color={colors.text} /></Pressable>
          <Text style={[s.title]}>{offset === 0 ? 'Today' : offset === 1 ? 'Yesterday' : day.toDateString()}</Text>
          <Pressable onPress={() => setOffset(Math.max(0, offset - 1))} hitSlop={10} disabled={offset === 0}><Ionicons name="chevron-forward" size={22} color={offset === 0 ? colors.faint : colors.text} /></Pressable>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ padding: 12, gap: 8 }}>
          {[{ id: null as number | null, name: 'All cameras' }, ...(cams.data ?? [])].map((c) => (
            <Pressable key={String(c.id)} onPress={() => setCamera(c.id)} style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: camera === c.id ? colors.brand : colors.surface, borderWidth: 1, borderColor: colors.border }}>
              <Text style={{ color: camera === c.id ? '#fff' : colors.textDim, fontSize: 13, fontWeight: '600' }}>{c.name}</Text>
            </Pressable>
          ))}
        </ScrollView>
        {!recs.data ? (
          <Loading />
        ) : (
          <FlatList
            data={recs.data}
            keyExtractor={(r) => String(r.id)}
            contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 30 }}
            ListEmptyComponent={<Empty title="No recordings" body="Cameras with recording on upload one-minute segments while streaming." />}
            renderItem={({ item }) => (
              <Pressable onPress={() => setCurrent(item)}>
                <Card style={{ marginBottom: 8, borderColor: shown?.id === item.id ? colors.brand : colors.border }}>
                  <View style={s.row}>
                    <Ionicons name="play-circle" size={28} color={shown?.id === item.id ? colors.brand : colors.muted} />
                    <View style={{ flex: 1 }}>
                      <Text style={s.title}>{fmtTimeSec(item.started_at)}</Text>
                      <Text style={s.sub}>{item.camera_name} · {fmtDuration(item.duration)}</Text>
                    </View>
                  </View>
                </Card>
              </Pressable>
            )}
          />
        )}
      </View>
    </View>
  )
}
