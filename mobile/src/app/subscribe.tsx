import { Ionicons } from '@expo/vector-icons'
import { useState } from 'react'
import { Text } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Button, Card } from '../components/ui'
import { useSession } from '../lib/session'
import { colors } from '../lib/theme'

// App Store and Google Play rules: the app doesn't sell or link to subscriptions.
// It's a companion for accounts that already have an active plan.
export default function Subscribe() {
  const { user, refresh, signOut } = useSession()
  const [busy, setBusy] = useState(false)
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg, justifyContent: 'center', padding: 24, alignItems: 'center' }}>
      <Card style={{ padding: 24, gap: 14, width: '100%', maxWidth: 440 }}>
        <Ionicons name="lock-closed-outline" size={32} color={colors.brandText} />
        <Text style={{ color: colors.text, fontSize: 20, fontWeight: '700' }}>No active subscription</Text>
        <Text style={{ color: colors.muted, lineHeight: 20 }}>
          Hi {user?.name.split(' ')[0]}, the account {user?.email} doesn't have an active Vigil plan, so there are no cameras to show yet. Once the account has an active plan, tap Refresh.
        </Text>
        <Button
          title="Refresh"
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
