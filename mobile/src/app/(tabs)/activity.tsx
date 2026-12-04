import { Image } from 'expo-image'
import { useMemo, useState } from 'react'
import { Modal, Pressable, RefreshControl, ScrollView, SectionList, Text, View } from 'react-native'
import { VisitBadge, VisitItem } from '../../components/rows'
import { Card, Empty, Loading, s } from '../../components/ui'
import { mediaUrl, type Visit } from '../../lib/api'
import { dayLabel, fmtTimeSec, since } from '../../lib/format'
import { useFetch, useLiveEvent } from '../../lib/session'
import { colors } from '../../lib/theme'

const filters = [
  { id: '', label: 'All' },
  { id: 'inside', label: 'Inside now' },
  { id: 'unknown', label: 'Unknown' },
  { id: 'violation', label: 'Not allowed' },
  { id: 'authorized', label: 'Authorised' },
]

export default function Activity() {
  const [status, setStatus] = useState('')
  const [open, setOpen] = useState<Visit | null>(null)
  const visits = useFetch<{ total: number; items: Visit[] }>(`/api/visits?limit=300${status ? `&status=${status}` : ''}`)
  useLiveEvent((e) => (e.type === 'visit_started' || e.type === 'visit_ended') && visits.reload())
  const sections = useMemo(() => {
    const out: { title: string; data: Visit[] }[] = []
    for (const v of visits.data?.items ?? []) {
      const t = dayLabel(v.entered_at)
      if (out.at(-1)?.title === t) out.at(-1)!.data.push(v)
      else out.push({ title: t, data: [v] })
    }
    return out
  }, [visits.data])

  return (
    <View style={{ flex: 1 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ padding: 12, gap: 8 }}>
        {filters.map((f) => (
          <Pressable key={f.id} onPress={() => setStatus(f.id)} style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: status === f.id ? colors.brand : colors.surface, borderWidth: 1, borderColor: status === f.id ? colors.brand : colors.border }}>
            <Text style={{ color: status === f.id ? '#fff' : colors.textDim, fontWeight: '600', fontSize: 13 }}>{f.label}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {!visits.data ? (
        <Loading />
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(v) => String(v.id)}
          contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 30, maxWidth: 900, width: '100%', alignSelf: 'center' }}
          refreshControl={<RefreshControl refreshing={visits.refreshing} onRefresh={visits.refresh} tintColor={colors.muted} />}
          ListEmptyComponent={<Empty title="No visits yet" body="Entries appear as soon as a camera sees someone." />}
          renderSectionHeader={({ section }) => <Text style={{ color: colors.faint, fontWeight: '700', fontSize: 12, letterSpacing: 1, marginTop: 14, marginBottom: 6, textTransform: 'uppercase', backgroundColor: colors.bg }}>{section.title}</Text>}
          renderItem={({ item, index }) => (
            <View style={{ backgroundColor: colors.surface, borderLeftWidth: 1, borderRightWidth: 1, borderColor: colors.border, borderTopWidth: index === 0 ? 1 : 0, borderTopLeftRadius: index === 0 ? 16 : 0, borderTopRightRadius: index === 0 ? 16 : 0 }}>
              {index > 0 && <View style={s.sep} />}
              <VisitItem v={item} onPress={() => setOpen(item)} />
            </View>
          )}
          renderSectionFooter={() => <View style={{ height: 12, backgroundColor: colors.surface, borderBottomLeftRadius: 16, borderBottomRightRadius: 16, borderWidth: 1, borderTopWidth: 0, borderColor: colors.border }} />}
        />
      )}
      <Modal visible={!!open} transparent animationType="slide" onRequestClose={() => setOpen(null)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end', alignItems: 'center' }} onPress={() => setOpen(null)}>
          {open && (
            <Card style={{ width: '100%', maxWidth: 560, padding: 18, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }}>
              {open.snapshot_url && <Image source={{ uri: mediaUrl(open.snapshot_url) }} style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: 12 }} contentFit="cover" />}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14 }}>
                <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700' }}>{open.label}</Text>
                <VisitBadge v={open} />
              </View>
              <Text style={[s.sub, { fontSize: 14, marginTop: 8 }]}>Zone: {open.zone_name ?? '—'} · Camera: {open.camera_name ?? '—'}</Text>
              <Text style={[s.sub, { fontSize: 14 }]}>Entered: {new Date(open.entered_at).toLocaleDateString()} {fmtTimeSec(open.entered_at)}</Text>
              <Text style={[s.sub, { fontSize: 14 }]}>Left: {open.exited_at ? fmtTimeSec(open.exited_at) : 'still inside'} · {since(open.entered_at, open.exited_at ?? open.last_seen_at)}</Text>
              <View style={{ height: 24 }} />
            </Card>
          )}
        </Pressable>
      </Modal>
    </View>
  )
}
