// Downloads fonts (Sinhala + Latin, OFL licensed) and ONNX models used by Virello Studio.
// Usage: npm run setup   (idempotent — skips files that already exist)
import { existsSync, mkdirSync, writeFileSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const GF = 'https://github.com/google/fonts/raw/main/ofl'
const assets = [
  // [relative path, url, required]
  ['fonts/NotoSansSinhala.ttf', `${GF}/notosanssinhala/NotoSansSinhala%5Bwdth%2Cwght%5D.ttf`, true],
  ['fonts/Inter.ttf', `${GF}/inter/Inter%5Bopsz%2Cwght%5D.ttf`, true],
  ['fonts/Montserrat.ttf', `${GF}/montserrat/Montserrat%5Bwght%5D.ttf`, true],
  ['fonts/Poppins-Bold.ttf', `${GF}/poppins/Poppins-Bold.ttf`, true],
  ['fonts/Anton-Regular.ttf', `${GF}/anton/Anton-Regular.ttf`, true],
  ['fonts/Bangers-Regular.ttf', `${GF}/bangers/Bangers-Regular.ttf`, false],
  ['fonts/BebasNeue-Regular.ttf', `${GF}/bebasneue/BebasNeue-Regular.ttf`, false],
  ['fonts/ArchivoBlack-Regular.ttf', `${GF}/archivoblack/ArchivoBlack-Regular.ttf`, false],
  ['fonts/LuckiestGuy-Regular.ttf', 'https://github.com/google/fonts/raw/main/apache/luckiestguy/LuckiestGuy-Regular.ttf', false],
  ['fonts/BowlbyOne-Regular.ttf', `${GF}/bowlbyone/BowlbyOne-Regular.ttf`, false],
  ['fonts/PermanentMarker-Regular.ttf', 'https://github.com/google/fonts/raw/main/apache/permanentmarker/PermanentMarker-Regular.ttf', false],
  ['fonts/Pacifico-Regular.ttf', `${GF}/pacifico/Pacifico-Regular.ttf`, false],
  // Robust Video Matting (GPL-3.0): background removal and “Behind me”; MODNet below is the fallback
  ['models/rvm.onnx', 'https://github.com/PeterL1n/RobustVideoMatting/releases/download/v1.0.0/rvm_mobilenetv3_fp32.onnx', false],
  ['models/modnet.onnx', 'https://huggingface.co/Xenova/modnet/resolve/main/onnx/model.onnx', false],
  ['models/yolov10n.onnx', 'https://huggingface.co/onnx-community/yolov10n/resolve/main/onnx/model.onnx', false],
  // face detector for “follow the speaker’s face” (OpenCV Zoo YuNet, MIT licence, 230 KB)
  ['models/yunet.onnx', 'https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx', false],
  // RNNoise speech-denoising model for FFmpeg arnndn (“beguiling-drafter”, BSD licence)
  ['models/rnnoise.rnnn', 'https://raw.githubusercontent.com/GregorR/rnnoise-models/master/beguiling-drafter-2018-08-30/bd.rnnn', false],
]

for (const [rel, url, required] of assets) {
  const out = resolve(root, rel)
  if (existsSync(out) && statSync(out).size > 5_000) { console.log('✓ have', rel); continue }
  mkdirSync(dirname(out), { recursive: true })
  process.stdout.write(`↓ ${rel} ... `)
  try {
    const res = await fetch(url, { redirect: 'follow' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    writeFileSync(out, Buffer.from(await res.arrayBuffer()))
    console.log('ok')
  } catch (e) {
    console.log('FAILED', e.message)
    if (required) process.exitCode = 1
  }
}
