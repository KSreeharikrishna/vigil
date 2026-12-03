import { Ionicons } from '@expo/vector-icons'
import { useEffect, useRef, useState } from 'react'
import { Image, StyleSheet, Text, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native'
import { wsUrl } from '../lib/api'
import { colors } from '../lib/theme'

type Face = { box: [number, number, number, number] | null; label: string; status: 'ok' | 'violation' | 'unknown' }
const boxColor = { ok: colors.green, violation: colors.amber, unknown: colors.red }

/** Live camera over a websocket (base64 JPEG text frames) with recognition boxes on top. */
export function LiveFeed({ cameraId, style, labels = true }: { cameraId: number; style?: StyleProp<ViewStyle>; labels?: boolean }) {
  const [frame, setFrame] = useState<string | null>(null)
  const [online, setOnline] = useState<boolean | null>(null)
  const [faces, setFaces] = useState<{ faces: Face[]; size: [number, number]; at: number } | null>(null)
  const [layout, setLayout] = useState({ w: 0, h: 0 })
  const last = useRef(0)

  useEffect(() => {
    let ws: WebSocket | null = null
    let stop = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const connect = () => {
      ws = new WebSocket(wsUrl(`/ws/live/${cameraId}?format=b64`))
      ws.onmessage = (m) => {
        const msg = JSON.parse(String(m.data))
        if (msg.type === 'frame') {
          last.current = Date.now()
          setFrame(`data:image/jpeg;base64,${msg.data}`)
          setOnline(true)
        } else if (msg.type === 'status') setOnline(msg.online)
        else if (msg.type === 'overlay' && msg.frame) setFaces({ faces: msg.faces, size: msg.frame, at: Date.now() })
      }
      ws.onclose = (e) => {
        if (!stop && e.code !== 4404 && e.code !== 4401) timer = setTimeout(connect, 2000)
      }
    }
    connect()
    const stale = setInterval(() => {
      if (last.current && Date.now() - last.current > 6000) {
        setFrame(null)
        setOnline(false)
      }
    }, 2000)
    return () => {
      stop = true
      if (timer) clearTimeout(timer)
      clearInterval(stale)
      ws?.close()
    }
  }, [cameraId])

  const onLayout = (e: LayoutChangeEvent) => setLayout({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })

  // Boxes are in frame pixels; the image is drawn "contain" inside the view.
  let boxes: React.ReactNode = null
  if (labels && faces && frame && Date.now() - faces.at < 2000 && layout.w) {
    const [fw, fh] = faces.size
    const k = Math.min(layout.w / fw, layout.h / fh)
    const ox = (layout.w - fw * k) / 2
    const oy = (layout.h - fh * k) / 2
    boxes = faces.faces.map((f, i) =>
      f.box ? (
        <View key={i} pointerEvents="none" style={{ position: 'absolute', left: ox + f.box[0] * k, top: oy + f.box[1] * k, width: f.box[2] * k, height: f.box[3] * k, borderWidth: 2, borderRadius: 8, borderColor: boxColor[f.status] }}>
          <View style={{ position: 'absolute', top: -20, left: -2, backgroundColor: boxColor[f.status], borderRadius: 5, paddingHorizontal: 5, paddingVertical: 1 }}>
            <Text numberOfLines={1} style={{ color: colors.bg, fontSize: 11, fontWeight: '700' }}>
              {f.status === 'violation' ? `${f.label} · not allowed` : f.label}
            </Text>
          </View>
        </View>
      ) : null,
    )
  }

  return (
    <View style={[styles.wrap, style]} onLayout={onLayout}>
      {frame ? (
        <Image source={{ uri: frame }} style={StyleSheet.absoluteFill} resizeMode="contain" fadeDuration={0} />
      ) : (
        <View style={styles.center}>
          <Ionicons name="videocam-off-outline" size={22} color={colors.faint} />
          <Text style={{ color: colors.faint, fontSize: 12, marginTop: 6 }}>{online === false ? 'Camera offline' : 'Connecting…'}</Text>
        </View>
      )}
      {boxes}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { backgroundColor: colors.bgDeep, aspectRatio: 16 / 9, overflow: 'hidden' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
})
