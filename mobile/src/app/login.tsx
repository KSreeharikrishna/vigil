import { Ionicons } from '@expo/vector-icons'
import * as Linking from 'expo-linking'
import * as WebBrowser from 'expo-web-browser'
import { useEffect, useState } from 'react'
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Button, Card, s } from '../components/ui'
import { api, getBaseUrl, setBaseUrl, type AuthConfig } from '../lib/api'
import { useSession } from '../lib/session'
import { colors } from '../lib/theme'

WebBrowser.maybeCompleteAuthSession()

export default function Login() {
  const { signIn } = useSession()
  const [server, setServer] = useState(getBaseUrl())
  const [cfg, setCfg] = useState<AuthConfig | null>(null)
  const [email, setEmail] = useState('')
  const [passcode, setPasscode] = useState('')
  const [busy, setBusy] = useState<'google' | 'dev' | null>(null)
  const [error, setError] = useState('')

  const check = async (url = server) => {
    setError('')
    setCfg(null)
    if (!url) return
    await setBaseUrl(url)
    try {
      setCfg(await api.get<AuthConfig>('/api/auth/config'))
    } catch (e) {
      setError((e as Error).message)
    }
  }
  useEffect(() => {
    if (server) check()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const google = async () => {
    setBusy('google')
    setError('')
    try {
      // The server runs Google's OAuth flow, then sends the browser back to this app
      // with a one-time code, which we swap for a session token.
      const back = Linking.createURL('auth')
      const res = await WebBrowser.openAuthSessionAsync(`${getBaseUrl()}/api/auth/google/start?app_redirect=${encodeURIComponent(back)}`, back)
      if (res.type !== 'success') return
      const code = Linking.parse(res.url).queryParams?.code
      if (typeof code !== 'string') throw new Error('Sign-in was not completed')
      const r = await api.post<{ token: string }>('/api/auth/exchange', { code })
      await signIn(r.token)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const dev = async () => {
    setBusy('dev')
    setError('')
    try {
      const r = await api.post<{ token: string }>('/api/auth/dev-login', { email, passcode })
      await signIn(r.token)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24, alignItems: 'center' }} keyboardShouldPersistTaps="handled">
          <View style={{ width: '100%', maxWidth: 420 }}>
            <View style={{ alignItems: 'center', marginBottom: 28 }}>
              <View style={{ width: 64, height: 64, borderRadius: 18, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="eye" size={34} color="#fff" />
              </View>
              <Text style={{ color: colors.text, fontSize: 26, fontWeight: '700', marginTop: 14 }}>Vigil</Text>
              <Text style={{ color: colors.muted, marginTop: 4 }}>Your cameras, logs and alerts, anywhere.</Text>
            </View>
            <Card style={{ padding: 20, gap: 14 }}>
              <Text style={{ color: colors.muted, fontSize: 12, fontWeight: '600' }}>SERVER ADDRESS</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TextInput style={[s.input, { flex: 1 }]} value={server} onChangeText={setServer} placeholder="https://vigil.example.com" placeholderTextColor={colors.faint} autoCapitalize="none" autoCorrect={false} keyboardType="url" onSubmitEditing={() => check()} />
                <Button title="Connect" variant="secondary" onPress={() => check()} />
              </View>
              {cfg && (
                <>
                  <Button title="Continue with Google" onPress={google} loading={busy === 'google'} disabled={!cfg.google} icon={<Ionicons name="logo-google" size={18} color="#fff" />} />
                  {!cfg.google && <Text style={{ color: colors.amber, fontSize: 12 }}>Google sign-in isn't configured on this server yet.</Text>}
                  {cfg.dev_login && (
                    <View style={{ gap: 10, marginTop: 4 }}>
                      <Text style={{ color: colors.faint, fontSize: 12, textAlign: 'center' }}>local demo only</Text>
                      <TextInput style={s.input} value={email} onChangeText={setEmail} placeholder="you@example.com" placeholderTextColor={colors.faint} autoCapitalize="none" keyboardType="email-address" />
                      {cfg.dev_login_passcode && <TextInput style={s.input} value={passcode} onChangeText={setPasscode} placeholder="Demo passcode" placeholderTextColor={colors.faint} secureTextEntry autoCapitalize="none" />}
                      <Button title="Demo sign-in" variant="secondary" onPress={dev} loading={busy === 'dev'} disabled={!email.includes('@')} />
                    </View>
                  )}
                </>
              )}
              {error ? <Text style={{ color: colors.red }}>{error}</Text> : null}
            </Card>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}
