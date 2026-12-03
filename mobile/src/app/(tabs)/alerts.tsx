import { router } from 'expo-router'
import { useEffect } from 'react'
import { FlatList, Pressable, RefreshControl, Text, View } from 'react-native'
import { AlertItem } from '../../components/rows'
import { Empty, Loading, s } from '../../components/ui'
import { api, type Alert } from '../../lib/api'
import { useFetch, useLiveEvent, useSession } from '../../lib/session'
import { colors } from '../../lib/theme'

export default function Alerts() {
  const { setUnread } = useSession()
  const alerts = useFetch<{ unacknowledged: number; items: Alert[] }>('/api/alerts?limit=200')
  useLiveEvent((e) => e.type === 'alert' && alerts.reload())
  useEffect(() => {
    if (alerts.data) setUnread(alerts.data.unacknowledged)
  }, [alerts.data, setUnread])
  if (!alerts.data) return <Loading />
  const ack = async (a: Alert) => {
    await api.post(`/api/alerts/${a.id}/ack`)
    alerts.reload()
  }
  return (
    <FlatList
      data={alerts.data.items}
      keyExtractor={(a) => String(a.id)}
      contentContainerStyle={{ padding: 12, maxWidth: 900, width: '100%', alignSelf: 'center' }}
      refreshControl={<RefreshControl refreshing={alerts.refreshing} onRefresh={alerts.refresh} tintColor={colors.muted} />}
      ListHeaderComponent={
        alerts.data.unacknowledged > 0 ? (
          <Pressable
            onPress={async () => {
              await api.post('/api/alerts/ack-all')
              alerts.reload()
            }}
            style={{ alignSelf: 'flex-end', marginBottom: 10, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, borderWidth: 1, borderColor: colors.border }}
          >
            <Text style={{ color: colors.textDim, fontWeight: '600', fontSize: 13 }}>Acknowledge all ({alerts.data.unacknowledged})</Text>
          </Pressable>
        ) : undefined
      }
      ListEmptyComponent={<Empty title="No alerts" body="Unknown faces and people outside their zones show up here." />}
      ItemSeparatorComponent={() => <View style={s.sep} />}
      renderItem={({ item }) => (
        <View style={{ backgroundColor: colors.surface }}>
          <AlertItem alert={item} onAck={() => ack(item)} onPress={() => item.camera_id && router.push(`/camera/${item.camera_id}`)} />
        </View>
      )}
    />
  )
}
