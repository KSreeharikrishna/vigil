import { Ionicons } from '@expo/vector-icons'
import * as Haptics from 'expo-haptics'
import { router, Tabs } from 'expo-router'
import { useState } from 'react'
import { Platform, Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useLiveEvent, useSession } from '../../lib/session'
import { colors } from '../../lib/theme'

type Banner = { id: number; kind: string; message: string }

export default function TabsLayout() {
  const { unread } = useSession()
  const insets = useSafeAreaInsets()
  const [banner, setBanner] = useState<Banner | null>(null)

  // In-app alert banner for intruders / restricted zones while the app is open
  useLiveEvent((e) => {
    if (e.type !== 'alert') return
    setBanner({ id: e.alert.id, kind: e.alert.kind, message: e.alert.message })
    const urgent = e.alert.kind === 'intruder' || e.alert.kind === 'zone_violation'
    if (urgent && Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {})
    setTimeout(() => setBanner((b) => (b?.id === e.alert.id ? null : b)), 7000)
  })

  const icon = (name: keyof typeof Ionicons.glyphMap) => ({ color, size }: { color: unknown; size: number }) => <Ionicons name={name} color={String(color)} size={size} />
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Tabs
        screenOptions={{
          headerStyle: { backgroundColor: colors.bg },
          headerTintColor: colors.text,
          headerShadowVisible: false,
          headerTitleStyle: { fontWeight: '700' },
          tabBarStyle: { backgroundColor: colors.bgDeep, borderTopColor: colors.border },
          tabBarActiveTintColor: colors.text,
          tabBarInactiveTintColor: colors.faint,
          sceneStyle: { backgroundColor: colors.bg },
        }}
      >
        <Tabs.Screen name="index" options={{ title: 'Overview', tabBarIcon: icon('grid-outline') }} />
        <Tabs.Screen name="live" options={{ title: 'Live', tabBarIcon: icon('videocam-outline') }} />
        <Tabs.Screen name="activity" options={{ title: 'Entry log', tabBarIcon: icon('time-outline') }} />
        <Tabs.Screen name="alerts" options={{ title: 'Alerts', tabBarIcon: icon('notifications-outline'), tabBarBadge: unread > 0 ? (unread > 99 ? '99+' : unread) : undefined }} />
        <Tabs.Screen name="more" options={{ title: 'More', tabBarIcon: icon('ellipsis-horizontal') }} />
      </Tabs>
      {banner && (
        <Pressable
          onPress={() => {
            setBanner(null)
            router.navigate('/alerts')
          }}
          style={{ position: 'absolute', top: insets.top + 8, left: 12, right: 12, alignSelf: 'center', maxWidth: 520, flexDirection: 'row', gap: 12, alignItems: 'center', padding: 14, borderRadius: 16, backgroundColor: '#1a1f33', borderWidth: 1, borderColor: banner.kind === 'intruder' ? colors.red : banner.kind === 'zone_violation' ? colors.amber : colors.border }}
        >
          <Ionicons name="shield-outline" size={22} color={banner.kind === 'intruder' ? colors.red : colors.amber} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontWeight: '700' }}>{({ intruder: 'Intruder detected', zone_violation: 'Restricted room', camera_offline: 'Camera offline', camera_moved: 'Camera moved', camera_lost: 'Where is this camera?' } as Record<string, string>)[banner.kind] ?? 'Alert'}</Text>
            <Text style={{ color: colors.textDim }}>{banner.message}</Text>
          </View>
        </Pressable>
      )}
    </View>
  )
}
