// Copies the face-api model weights the app uses into public/models.
import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = join(root, 'node_modules', '@vladmandic', 'face-api', 'model')
const dest = join(root, 'public', 'models')
const wanted = ['ssd_mobilenetv1_model', 'face_landmark_68_model', 'face_recognition_model']
if (!existsSync(src)) throw new Error('Run npm install first: ' + src)
mkdirSync(dest, { recursive: true })
for (const f of readdirSync(src)) {
  if (wanted.some((w) => f.startsWith(w))) cpSync(join(src, f), join(dest, f))
}
console.log('face models copied to public/models')
