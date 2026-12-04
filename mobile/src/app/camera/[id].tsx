import { Stack, useLocalSearchParams } from 'expo-router'
import { ScrollView, Text, useWindowDimensions, View } from 'react-native'
import { LiveFeed } from '../../components/LiveFeed'
import { VisitItem } from '../../components/rows'
import { Badge, Card, Loading, s, SectionTitle } from '../../components/ui'
import { roomLabel, type Camera, type Visit } from '../../lib/api'
import { useFetch, useLiveEvent } from '../../lib/session'
import { colors } from '../../lib/theme'

export default function CameraScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { width } = useWindowDimensions()
  const wide = width >= 900
  const cams = useFetch<Camera[]>('/api/cameras')
  const visits = useFetch<{ items: Visit[] }>(`/api/visits?camera_id=${id}&limit=40`)
  useLiveEvent((e) => {
    if (e.type === 'camera_status') cams.reload()
    if (e.type === 'visit_started' || e.type === 'visit_ended') visits.reload()
  })
  const cam = cams.data?.find((c) => String(c.id) === id)
  if (!cams.data) return <Loading />
  return (
    <>
      <Stack.Screen options={{ title: cam?.name ?? 'Camera' }} />
      <ScrollView contentContainerStyle={{ padding: wide ? 20 : 0, flexDirection: wide ? 'row' : 'column', gap: 20 }}>
        <View style={{ flex: wide ? 2 : undefined }}>
          <Card style={wide ? undefined : { borderRadius: 0, borderWidth: 0 }}>
            <LiveFeed cameraId={Number(id)} />
          </Card>
          <View style={[s.row, { paddingHorizontal: wide ? 0 : 16 }]}>
            <View style={{ flex: 1 }}>
              <Text style={[s.title, { fontSize: 18 }]}>{cam?.name}</Text>
              <Text style={s.sub}>{cam ? roomLabel(cam) : ''}{cam?.movable ? ' · movable' : ''}</Text>
            </View>
            <Badge tone={cam?.online ? 'green' : 'slate'}>{cam?.online ? 'Live' : 'Offline'}</Badge>
          </View>
          <View style={{ flexDirection: 'row', gap: 14, paddingHorizontal: wide ? 0 : 16 }}>
            {[['Allowed', colors.green], ['Not allowed here', colors.amber], ['Unknown', colors.red]].map(([l, c]) => (
              <View key={l} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={{ width: 10, height: 10, borderRadius: 3, borderWidth: 2, borderColor: c }} />
                <Text style={{ color: colors.muted, fontSize: 12 }}>{l}</Text>
              </View>
            ))}
          </View>
        </View>
        <View style={{ flex: wide ? 1 : undefined, paddingHorizontal: wide ? 0 : 12 }}>
          <SectionTitle>Recent activity here</SectionTitle>
          <Card>
            {!visits.data?.items.length && <Text style={{ color: colors.faint, padding: 18, textAlign: 'center' }}>No one seen yet.</Text>}
            {visits.data?.items.map((v, i) => (
              <View key={v.id}>
                {i > 0 && <View style={s.sep} />}
                <VisitItem v={v} />
              </View>
            ))}
          </Card>
        </View>
      </ScrollView>
    </>
  )
}
