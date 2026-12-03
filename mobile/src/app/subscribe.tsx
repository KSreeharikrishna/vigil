import { Ionicons } from '@expo/vector-icons'
import * as WebBrowser from 'expo-web-browser'
import { useState } from 'react'
import { Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Button, Card } from '../components/ui'
import { getBaseUrl } from '../lib/api'
import { useSession } from '../lib/session'
import { colors } from '../lib/theme'

export default function Subscribe() {
  const { user, refresh, signOut } = useSession()
  const [busy, setBusy] = useState(false)
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg, justifyContent: 'center', padding: 24, alignItems: 'center' }}>
      <Card style={{ padding: 24, gap: 14, width: '100%', maxWidth: 440 }}>
        <Ionicons name="card-outline" size={32} color={colors.brandText} />
        <Text style={{ color: colors.text, fontSize: 20, fontWeight: '700' }}>Choose a plan to continue</Text>
        <Text style={{ color: colors.muted, lineHeight: 20 }}>
          Hi {user?.name.split(' ')[0]}, your account doesn't have an active subscription yet. Pick a plan on the Vigil website, then come back here.
        </Text>
        <Button title="See plans" onPress={() => WebBrowser.openBrowserAsync(`${getBaseUrl()}/app/billing`)} icon={<Ionicons name="open-outline" size={18} color="#fff" />} />
        <Button
          title="I've subscribed"
          variant="secondary"
          loading={busy}
          onPress={async () => {
            setBusy(true)
            await refresh()
            setBusy(false)
          }}
        />
        <Text onPress={signOut} style={{ color: colors.muted, textAlign: 'center', marginTop: 4 }}>
          Sign out
        </Text>
      </Card>
    </SafeAreaView>
  )
}
