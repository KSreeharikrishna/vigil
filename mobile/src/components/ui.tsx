import { Image } from 'expo-image'
import type { ReactNode } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native'
import { colors, radius } from '../lib/theme'

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>
}

const tones = {
  slate: [colors.surface2, colors.textDim],
  green: [colors.greenSoft, colors.green],
  amber: [colors.amberSoft, colors.amber],
  red: [colors.redSoft, colors.red],
  brand: [colors.brandSoft, colors.brandText],
  sky: [colors.skySoft, colors.sky],
  violet: [colors.violetSoft, colors.violet],
} as const

export function Badge({ tone = 'slate', children }: { tone?: keyof typeof tones; children: ReactNode }) {
  const [bg, fg] = tones[tone]
  return (
    <View style={[s.badge, { backgroundColor: bg }]}>
      <Text style={[s.badgeText, { color: fg }]}>{children}</Text>
    </View>
  )
}

export function Avatar({ name, uri, size = 40, unknown }: { name: string; uri?: string; size?: number; unknown?: boolean }) {
  if (uri) return <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2 }} contentFit="cover" transition={150} />
  const ini = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('')
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: unknown ? colors.redSoft : colors.brandSoft }}>
      <Text style={{ color: unknown ? colors.red : colors.brandText, fontWeight: '700', fontSize: size * 0.34 }}>{unknown ? '?' : ini}</Text>
    </View>
  )
}

export function Button({ title, onPress, variant = 'primary', loading, disabled, icon }: { title: string; onPress: () => void; variant?: 'primary' | 'secondary' | 'danger'; loading?: boolean; disabled?: boolean; icon?: ReactNode }) {
  const bg = variant === 'primary' ? colors.brand : variant === 'danger' ? colors.redSoft : 'rgba(255,255,255,0.06)'
  const fg = variant === 'danger' ? colors.red : colors.text
  return (
    <Pressable onPress={onPress} disabled={disabled || loading} style={({ pressed }) => [s.btn, { backgroundColor: bg, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 }, variant === 'secondary' && { borderWidth: 1, borderColor: colors.border }]}>
      {loading ? <ActivityIndicator color={fg} /> : icon}
      <Text style={[s.btnText, { color: fg }]}>{title}</Text>
    </Pressable>
  )
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <View style={s.sectionRow}>
      <Text style={s.section}>{children}</Text>
      {right}
    </View>
  )
}

export function Empty({ title, body }: { title: string; body?: string }) {
  return (
    <View style={s.empty}>
      <Text style={{ color: colors.text, fontWeight: '600', fontSize: 15 }}>{title}</Text>
      {body ? <Text style={{ color: colors.muted, marginTop: 4, textAlign: 'center' }}>{body}</Text> : null}
    </View>
  )
}

export function Loading() {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 40 }}>
      <ActivityIndicator color={colors.muted} />
    </View>
  )
}

export const s = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, alignSelf: 'flex-start' },
  badgeText: { fontSize: 11, fontWeight: '600' },
  btn: { height: 48, borderRadius: radius.md, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  btnText: { fontSize: 15, fontWeight: '600' },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 24, marginBottom: 10 },
  section: { color: colors.textDim, fontSize: 14, fontWeight: '700' },
  empty: { alignItems: 'center', padding: 28, borderRadius: radius.lg, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginLeft: 16 },
  title: { color: colors.text, fontSize: 15, fontWeight: '600' },
  sub: { color: colors.muted, fontSize: 12, marginTop: 2 },
  input: { height: 48, borderRadius: radius.md, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', backgroundColor: colors.bgDeep, color: colors.text, paddingHorizontal: 14, fontSize: 15 },
})
