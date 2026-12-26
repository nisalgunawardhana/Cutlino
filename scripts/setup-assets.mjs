// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
// Downloads fonts (Sinhala + Latin, OFL licensed) and ONNX models used by Cutlino.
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
  // more caption and title fonts (Gemunu Libre, Yaldevi and Stick No Bills Bold are static copies kept in the repository)
  ['fonts/Oswald.ttf', `https://github.com/google/fonts/raw/main/ofl/oswald/Oswald%5Bwght%5D.ttf`, false],
  ['fonts/LilitaOne-Regular.ttf', `https://github.com/google/fonts/raw/main/ofl/lilitaone/LilitaOne-Regular.ttf`, false],
  ['fonts/TitanOne-Regular.ttf', `https://github.com/google/fonts/raw/main/ofl/titanone/TitanOne-Regular.ttf`, false],
  ['fonts/PaytoneOne-Regular.ttf', `https://github.com/google/fonts/raw/main/ofl/paytoneone/PaytoneOne-Regular.ttf`, false],
  ['fonts/RussoOne-Regular.ttf', `https://github.com/google/fonts/raw/main/ofl/russoone/RussoOne-Regular.ttf`, false],
  ['fonts/Righteous-Regular.ttf', `https://github.com/google/fonts/raw/main/ofl/righteous/Righteous-Regular.ttf`, false],
  ['fonts/Staatliches-Regular.ttf', `https://github.com/google/fonts/raw/main/ofl/staatliches/Staatliches-Regular.ttf`, false],
  ['fonts/Kanit-Bold.ttf', `https://github.com/google/fonts/raw/main/ofl/kanit/Kanit-Bold.ttf`, false],
  ['fonts/AlfaSlabOne-Regular.ttf', `https://github.com/google/fonts/raw/main/ofl/alfaslabone/AlfaSlabOne-Regular.ttf`, false],
  ['fonts/BlackOpsOne-Regular.ttf', `https://github.com/google/fonts/raw/main/ofl/blackopsone/BlackOpsOne-Regular.ttf`, false],
  ['fonts/Chewy-Regular.ttf', `https://github.com/google/fonts/raw/main/apache/chewy/Chewy-Regular.ttf`, false],
  ['fonts/Shrikhand-Regular.ttf', `https://github.com/google/fonts/raw/main/ofl/shrikhand/Shrikhand-Regular.ttf`, false],
  ['fonts/AbrilFatface-Regular.ttf', `https://github.com/google/fonts/raw/main/ofl/abrilfatface/AbrilFatface-Regular.ttf`, false],
  ['fonts/PlayfairDisplay.ttf', `https://github.com/google/fonts/raw/main/ofl/playfairdisplay/PlayfairDisplay%5Bwght%5D.ttf`, false],
  ['fonts/Lobster-Regular.ttf', `https://github.com/google/fonts/raw/main/ofl/lobster/Lobster-Regular.ttf`, false],
  ['fonts/Satisfy-Regular.ttf', `https://github.com/google/fonts/raw/main/apache/satisfy/Satisfy-Regular.ttf`, false],
  ['fonts/GreatVibes-Regular.ttf', `https://github.com/google/fonts/raw/main/ofl/greatvibes/GreatVibes-Regular.ttf`, false],
  ['fonts/Kalam-Bold.ttf', `https://github.com/google/fonts/raw/main/ofl/kalam/Kalam-Bold.ttf`, false],
  ['fonts/SpecialElite-Regular.ttf', `https://github.com/google/fonts/raw/main/apache/specialelite/SpecialElite-Regular.ttf`, false],
  ['fonts/Monoton-Regular.ttf', `https://github.com/google/fonts/raw/main/ofl/monoton/Monoton-Regular.ttf`, false],
  ['fonts/PressStart2P-Regular.ttf', `https://github.com/google/fonts/raw/main/ofl/pressstart2p/PressStart2P-Regular.ttf`, false],
  ['fonts/NotoSerifSinhala.ttf', `https://github.com/google/fonts/raw/main/ofl/notoserifsinhala/NotoSerifSinhala%5Bwdth%2Cwght%5D.ttf`, false],
  ['fonts/AbhayaLibre-Bold.ttf', `https://github.com/google/fonts/raw/main/ofl/abhayalibre/AbhayaLibre-Bold.ttf`, false],
  ['fonts/Maname-Regular.ttf', `https://github.com/google/fonts/raw/main/ofl/maname/Maname-Regular.ttf`, false],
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
