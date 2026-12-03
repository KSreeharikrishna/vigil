import { Ionicons } from '@expo/vector-icons'
import { router } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { Avatar, Card, s } from '../../components/ui'
import { getBaseUrl } from '../../lib/api'
import { useSession } from '../../lib/session'
import { colors } from '../../lib/theme'

export default function More() {
  const { user, signOut } = useSession()
  const items: { icon: keyof typeof Ionicons.glyphMap; label: string; sub: string; onPress: () => void }[] = [
    { icon: 'film-outline', label: 'Recordings', sub: 'Play back recorded footage', onPress: () => router.push('/recordings') },
    { icon: 'people-outline', label: 'People', sub: 'Enrolled faces and their zones', onPress: () => router.push('/people') },
    { icon: 'phone-portrait-outline', label: 'Use this phone as a camera', sub: 'Opens the camera page; pair it with a code', onPress: () => WebBrowser.openBrowserAsync(`${getBaseUrl()}/camera`) },
    { icon: 'globe-outline', label: 'Open the website', sub: 'Manage cameras, zones, people and billing', onPress: () => WebBrowser.openBrowserAsync(`${getBaseUrl()}/app`) },
  ]
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 16, maxWidth: 700, width: '100%', alignSelf: 'center' }}>
      <Card style={{ padding: 16, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Avatar name={user?.name ?? '?'} uri={user?.picture || undefined} size={52} />
        <View style={{ flex: 1 }}>
          <Text style={[s.title, { fontSize: 17 }]}>{user?.name}</Text>
          <Text style={s.sub}>{user?.email}</Text>
          <Text style={[s.sub, { color: colors.brandText }]}>{user?.plan_name} plan</Text>
        </View>
      </Card>
      <Card>
        {items.map((it, i) => (
          <View key={it.label}>
            {i > 0 && <View style={s.sep} />}
            <Pressable onPress={it.onPress} style={s.row}>
              <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: colors.brandSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name={it.icon} size={18} color={colors.brandText} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.title}>{it.label}</Text>
                <Text style={s.sub}>{it.sub}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.faint} />
            </Pressable>
          </View>
        ))}
      </Card>
      <Pressable onPress={signOut} style={[s.row, { justifyContent: 'center' }]}>
        <Ionicons name="log-out-outline" size={18} color={colors.red} />
        <Text style={{ color: colors.red, fontWeight: '600' }}>Sign out</Text>
      </Pressable>
      <Text style={{ color: colors.faint, textAlign: 'center', fontSize: 12 }}>Connected to {getBaseUrl()}</Text>
    </ScrollView>
  )
}
