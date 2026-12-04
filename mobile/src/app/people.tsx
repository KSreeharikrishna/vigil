import * as WebBrowser from 'expo-web-browser'
import { FlatList, Text, useWindowDimensions, View } from 'react-native'
import { Avatar, Badge, Button, Card, Empty, Loading, s } from '../components/ui'
import { getBaseUrl, mediaUrl, roomLabel, type Person, type Zone } from '../lib/api'
import { useFetch } from '../lib/session'

export default function People() {
  const { width } = useWindowDimensions()
  const cols = width >= 900 ? 3 : width >= 600 ? 2 : 1
  const people = useFetch<Person[]>('/api/people')
  const zones = useFetch<Zone[]>('/api/zones')
  if (!people.data || !zones.data) return <Loading />
  const zmap = new Map(zones.data.map((z) => [z.id, z]))
  return (
    <FlatList
      key={cols}
      data={people.data}
      numColumns={cols}
      keyExtractor={(p) => String(p.id)}
      contentContainerStyle={{ padding: 12, gap: 10 }}
      columnWrapperStyle={cols > 1 ? { gap: 10 } : undefined}
      ListEmptyComponent={<Empty title="No one enrolled" body="Enrol people with their photos on the website." />}
      ListFooterComponent={<View style={{ marginTop: 12 }}><Button title="Manage people on the website" variant="secondary" onPress={() => WebBrowser.openBrowserAsync(`${getBaseUrl()}/app/people`)} /></View>}
      renderItem={({ item: p }) => (
        <Card style={{ flex: 1, padding: 14, flexDirection: 'row', gap: 12 }}>
          <Avatar name={p.name} uri={mediaUrl(p.photo_url)} size={48} />
          <View style={{ flex: 1, gap: 6 }}>
            <View>
              <Text style={s.title}>{p.name}</Text>
              <Text style={s.sub}>{p.role || 'No role'}</Text>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {p.zone_ids.length === 0 && <Badge tone="amber">No rooms</Badge>}
              {p.zone_ids.map((id) => (zmap.get(id) ? <Badge key={id}>{roomLabel({ zone_name: zmap.get(id)!.name, space_name: zmap.get(id)!.space_name })}</Badge> : null))}
            </View>
          </View>
        </Card>
      )}
    />
  )
}
