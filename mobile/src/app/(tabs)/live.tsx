import { router } from 'expo-router'
import { FlatList, Pressable, RefreshControl, Text, useWindowDimensions, View } from 'react-native'
import { LiveFeed } from '../../components/LiveFeed'
import { Badge, Card, Empty, Loading, s } from '../../components/ui'
import type { Camera } from '../../lib/api'
import { useFetch, useLiveEvent } from '../../lib/session'
import { colors } from '../../lib/theme'

export default function Live() {
  const { width } = useWindowDimensions()
  const cols = width >= 1100 ? 3 : width >= 700 ? 2 : 1
  const cams = useFetch<Camera[]>('/api/cameras')
  useLiveEvent((e) => e.type === 'camera_status' && cams.reload())
  if (!cams.data) return <Loading />
  return (
    <FlatList
      key={cols}
      data={cams.data}
      numColumns={cols}
      keyExtractor={(c) => String(c.id)}
      contentContainerStyle={{ padding: 12, gap: 12 }}
      columnWrapperStyle={cols > 1 ? { gap: 12 } : undefined}
      refreshControl={<RefreshControl refreshing={cams.refreshing} onRefresh={cams.refresh} tintColor={colors.muted} />}
      ListEmptyComponent={<Empty title="No cameras yet" body="Add one on the website, then open the camera link on a phone or laptop." />}
      renderItem={({ item: c }) => (
        <Pressable style={{ flex: 1 }} onPress={() => router.push(`/camera/${c.id}`)}>
          <Card>
            <LiveFeed cameraId={c.id} />
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <View style={{ flex: 1 }}>
                <Text style={s.title}>{c.name}</Text>
                <Text style={s.sub}>{c.zone_name ?? 'No zone'}</Text>
              </View>
              <Badge tone={c.online ? 'green' : 'slate'}>{c.online ? 'Live' : 'Offline'}</Badge>
            </View>
          </Card>
        </Pressable>
      )}
    />
  )
}
