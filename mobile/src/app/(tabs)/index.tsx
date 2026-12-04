import { Link, router } from 'expo-router'
import { Pressable, RefreshControl, ScrollView, Text, useWindowDimensions, View } from 'react-native'
import { LiveFeed } from '../../components/LiveFeed'
import { AlertItem } from '../../components/rows'
import { Avatar, Badge, Card, Empty, Loading, s, SectionTitle } from '../../components/ui'
import { mediaUrl, type Camera, type Overview } from '../../lib/api'
import { since } from '../../lib/format'
import { useFetch, useLiveEvent, useSession } from '../../lib/session'
import { colors } from '../../lib/theme'

export default function Home() {
  const { user } = useSession()
  const { width } = useWindowDimensions()
  const wide = width >= 768
  const ov = useFetch<Overview>('/api/overview')
  const cams = useFetch<Camera[]>('/api/cameras')
  useLiveEvent((e) => {
    ov.reload()
    if (e.type === 'camera_status') cams.reload()
  })
  if (!ov.data || !cams.data) return <Loading />
  const d = ov.data
  const stats = [
    { label: 'Cameras online', value: `${d.cameras.online}/${d.cameras.total}`, color: colors.green },
    { label: 'On site now', value: d.present.length, color: colors.brandText },
    { label: 'Visits today', value: d.visits_24h, color: colors.brandText },
    { label: 'Open alerts', value: d.alerts_unacknowledged, color: d.alerts_unacknowledged ? colors.red : colors.green },
  ]
  const camCols = width >= 1000 ? 3 : wide ? 2 : 1
  return (
    <ScrollView
      contentContainerStyle={{ padding: 16, paddingBottom: 40, maxWidth: 1200, width: '100%', alignSelf: 'center' }}
      refreshControl={<RefreshControl refreshing={ov.refreshing} onRefresh={() => (ov.refresh(), cams.refresh())} tintColor={colors.muted} />}
    >
      <Text style={{ color: colors.text, fontSize: 24, fontWeight: '700' }}>Hello, {user?.name.split(' ')[0]}</Text>
      <Text style={{ color: colors.muted, marginTop: 4 }}>{d.alerts_unacknowledged ? `${d.alerts_unacknowledged} alert(s) need your attention.` : 'All quiet right now.'}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 18 }}>
        {stats.map((st) => (
          <Card key={st.label} style={{ padding: 14, flexGrow: 1, flexBasis: wide ? '22%' : '45%' }}>
            <Text style={{ color: colors.muted, fontSize: 12 }}>{st.label}</Text>
            <Text style={{ color: st.color, fontSize: 26, fontWeight: '700', marginTop: 6 }}>{st.value}</Text>
          </Card>
        ))}
      </View>

      <View style={{ flexDirection: wide ? 'row' : 'column', gap: wide ? 20 : 0 }}>
        <View style={{ flex: 2 }}>
          <SectionTitle right={<Link href="/live" style={{ color: colors.brandText, fontSize: 13 }}>All cameras</Link>}>Cameras</SectionTitle>
          {cams.data.length === 0 ? (
            <Empty title="No cameras yet" body="Add a camera on the website and pair a phone or webcam." />
          ) : (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              {cams.data.slice(0, 4).map((c) => (
                <Pressable key={c.id} onPress={() => router.push(`/camera/${c.id}`)} style={{ flexBasis: camCols === 1 ? '100%' : '48%', flexGrow: 1 }}>
                  <Card>
                    <LiveFeed cameraId={c.id} />
                    <View style={[s.row, { justifyContent: 'space-between' }]}>
                      <View>
                        <Text style={s.title}>{c.name}</Text>
                        <Text style={s.sub}>{c.zone_name ?? 'No zone'}</Text>
                      </View>
                      <Badge tone={c.online ? 'green' : 'slate'}>{c.online ? 'Live' : 'Offline'}</Badge>
                    </View>
                  </Card>
                </Pressable>
              ))}
            </View>
          )}
        </View>
        <View style={{ flex: 1 }}>
          <SectionTitle>On site now</SectionTitle>
          <Card>
            {d.present.length === 0 && <Text style={{ color: colors.faint, padding: 18, textAlign: 'center' }}>Nobody in view right now.</Text>}
            {d.present.map((p, i) => (
              <View key={p.visit_id}>
                {i > 0 && <View style={s.sep} />}
                <View style={s.row}>
                  <Avatar name={p.label} uri={mediaUrl(p.photo_url)} unknown={!p.person_id} size={36} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.title}>{p.label}</Text>
                    <Text style={s.sub}>
                      {p.zone_name ?? p.camera_name} · for {since(p.since)}
                    </Text>
                  </View>
                  {!p.authorized && <Badge tone={p.person_id ? 'amber' : 'red'}>{p.person_id ? 'Not allowed' : 'Unknown'}</Badge>}
                </View>
              </View>
            ))}
          </Card>
          <SectionTitle right={<Link href="/alerts" style={{ color: colors.brandText, fontSize: 13 }}>View all</Link>}>Recent alerts</SectionTitle>
          <Card>
            {d.recent_alerts.length === 0 && <Text style={{ color: colors.faint, padding: 18, textAlign: 'center' }}>No alerts yet.</Text>}
            {d.recent_alerts.slice(0, 5).map((a, i) => (
              <View key={a.id}>
                {i > 0 && <View style={s.sep} />}
                <AlertItem alert={a} compact />
              </View>
            ))}
          </Card>
        </View>
      </View>
    </ScrollView>
  )
}
