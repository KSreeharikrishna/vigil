import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { Loading } from '../components/ui'
import { SessionProvider, useSession } from '../lib/session'
import { colors } from '../lib/theme'

function RootStack() {
  const { ready, user } = useSession()
  if (!ready) return <Loading />
  const header = {
    headerStyle: { backgroundColor: colors.bg },
    headerTintColor: colors.text,
    headerShadowVisible: false,
    contentStyle: { backgroundColor: colors.bg },
  }
  return (
    <Stack screenOptions={header}>
      <Stack.Protected guard={!user}>
        <Stack.Screen name="login" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={!!user && !user.subscribed}>
        <Stack.Screen name="subscribe" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={!!user?.subscribed}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="camera/[id]" options={{ title: 'Live' }} />
        <Stack.Screen name="recordings" options={{ title: 'Recordings' }} />
        <Stack.Screen name="people" options={{ title: 'People' }} />
      </Stack.Protected>
    </Stack>
  )
}

export default function RootLayout() {
  return (
    <SafeAreaProvider style={{ flex: 1, backgroundColor: colors.bg }}>
      <SessionProvider>
        <StatusBar style="light" />
        <RootStack />
      </SessionProvider>
    </SafeAreaProvider>
  )
}
