// In-browser face detection and 128-d face descriptors (face-api / TensorFlow.js).
// Only descriptors (numbers) are sent to the server for matching; matching, zone rules and
// logging happen on the server.
import * as faceapi from '@vladmandic/face-api'

export type DetectedFace = { box: [number, number, number, number]; score: number; descriptor: number[] }

let loading: Promise<void> | null = null

export function loadFaceModels(): Promise<void> {
  if (!loading) {
    loading = (async () => {
      // face-api's bundled TensorFlow.js picks WebGL when available and falls back to CPU.
      const tf = faceapi.tf as unknown as { setBackend: (b: string) => Promise<boolean>; ready: () => Promise<void> }
      try {
        if (!(await tf.setBackend('webgl'))) await tf.setBackend('cpu')
      } catch {
        await tf.setBackend('cpu')
      }
      await tf.ready()
      await Promise.all([
        faceapi.nets.ssdMobilenetv1.loadFromUri('/models'),
        faceapi.nets.faceLandmark68Net.loadFromUri('/models'),
        faceapi.nets.faceRecognitionNet.loadFromUri('/models'),
      ])
      // Warm up: the first inference compiles GPU shaders and can take seconds.
      const c = document.createElement('canvas')
      c.width = 160
      c.height = 120
      c.getContext('2d')!.fillRect(0, 0, 160, 120)
      await faceapi.detectAllFaces(c, new faceapi.SsdMobilenetv1Options()).withFaceLandmarks().withFaceDescriptors()
    })().catch((e) => {
      loading = null
      throw e
    })
  }
  return loading
}

type Input = HTMLVideoElement | HTMLImageElement | HTMLCanvasElement

export async function detectFaces(input: Input, minConfidence = 0.6, minSize = 48): Promise<DetectedFace[]> {
  await loadFaceModels()
  const results = await faceapi
    .detectAllFaces(input, new faceapi.SsdMobilenetv1Options({ minConfidence, maxResults: 10 }))
    .withFaceLandmarks()
    .withFaceDescriptors()
  return results
    .filter((r) => r.detection.box.width >= minSize && r.detection.box.height >= minSize)
    .map((r) => {
      const b = r.detection.box
      return {
        box: [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)],
        score: r.detection.score,
        descriptor: Array.from(r.descriptor, (v) => Math.round(v * 1e5) / 1e5),
      }
    })
}

/** For enrolment: the photo must contain exactly one clear face. */
export async function descriptorFromImage(img: HTMLImageElement | HTMLCanvasElement): Promise<number[]> {
  const faces = await detectFaces(img, 0.5, 40)
  if (faces.length === 0) throw new Error('No face found. Use a clear, front-facing photo.')
  if (faces.length > 1) throw new Error('More than one face found. Use a photo of just this person.')
  return faces[0]!.descriptor
}

export function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Could not read this image'))
    img.src = url
  })
}
