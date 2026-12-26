// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
// Makes the installers.  npm run dist            → for the computer you are on
//                        npm run dist -- win     → Windows (x64) installer
//                        npm run dist -- mac     → macOS (this processor) disk image; only on a Mac
import { execFileSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build as bundle } from 'esbuild'
import { build as pack } from 'electron-builder'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const host = process.platform === 'darwin' ? 'mac' : process.platform === 'win32' ? 'win' : 'linux'
const target = process.argv[2] ?? host
const platform = { mac: 'darwin', win: 'win32', linux: 'linux' }[target]
if (!platform) throw new Error('Use: npm run dist -- mac | win | linux')
if (target === 'mac' && host !== 'mac') throw new Error('A Mac app can only be built on a Mac')
const arch = process.argv[3] ?? (target === 'win' ? 'x64' : process.arch)

const stage = join(root, 'release', `stage-${target}-${arch}`)
const run = (cmd, args, cwd, env = {}) => execFileSync(cmd, args, { cwd, stdio: 'inherit', env: { ...process.env, ...env }, shell: process.platform === 'win32' && cmd === 'npm' })
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

console.log(`\n▸ Building the page`)
run('npm', ['run', 'build'], root)
run(process.execPath, [join(root, 'scripts', 'setup-assets.mjs')], root) // fonts and models that are missing

console.log(`\n▸ Collecting the app for ${target} ${arch}`)
rmSync(stage, { recursive: true, force: true })
mkdirSync(stage, { recursive: true })
for (const dir of ['dist', 'fonts', 'models', 'assets', 'desktop']) cpSync(join(root, dir), join(stage, dir), { recursive: true, filter: (f) => !f.endsWith('build.mjs') })

for (const f of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) cpSync(join(root, f), join(stage, f))

// these three carry programs or native code, so they are installed for the target; everything else is bundled
const native = ['ffmpeg-static', '@ffprobe-installer/ffprobe', 'onnxruntime-node']
await bundle({
  entryPoints: { server: join(root, 'server/index.ts'), mcp: join(root, 'server/mcp.ts') },
  outdir: join(stage, 'dist-server'), outExtension: { '.js': '.mjs' }, bundle: true, platform: 'node', format: 'esm', target: 'node22',
  external: native, logLevel: 'warning',
  banner: { js: "/*! Copyright (c) 2026 Nisal Gunawardhana. All rights reserved. See LICENSE. */\nimport { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
})
writeFileSync(join(stage, 'package.json'), JSON.stringify({
  name: pkg.name, productName: 'Cutlino', version: pkg.version, description: 'Video editor', author: 'Cutlino', type: 'module', main: 'desktop/main.mjs',
  // the exact versions this project is tested with
  dependencies: Object.fromEntries(native.map((n) => [n, JSON.parse(readFileSync(join(root, 'node_modules', n, 'package.json'), 'utf8')).version])),
}, null, 2))
run('npm', ['install', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', `--os=${platform}`, `--cpu=${arch}`], stage)
// download FFmpeg for the target (its install step, run by hand because other install scripts stay off)
run(process.execPath, ['install.js'], join(stage, 'node_modules', 'ffmpeg-static'), { npm_config_platform: platform, npm_config_arch: arch })
// the model runtime ships every platform: keep only the one being built
const bin = join(stage, 'node_modules', 'onnxruntime-node', 'bin')
for (const napi of readdirSync(bin)) for (const os of readdirSync(join(bin, napi))) {
  if (os !== platform) rmSync(join(bin, napi, os), { recursive: true, force: true })
  else for (const cpu of readdirSync(join(bin, napi, os))) if (cpu !== arch) rmSync(join(bin, napi, os, cpu), { recursive: true, force: true })
}
const ffmpeg = join(stage, 'node_modules', 'ffmpeg-static', platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg')
if (!existsSync(ffmpeg)) throw new Error(`FFmpeg was not downloaded: ${ffmpeg}`)
const ffprobe = join(stage, 'node_modules', '@ffprobe-installer', `${platform}-${arch}`, platform === 'win32' ? 'ffprobe.exe' : 'ffprobe')
if (!existsSync(ffprobe)) throw new Error(`FFprobe was not installed: ${ffprobe}`)
if (platform !== 'win32') for (const f of [ffmpeg, ffprobe]) chmodSync(f, 0o755)
if (!existsSync(join(bin, readdirSync(bin)[0], platform, arch))) throw new Error(`The AI model engine has no ${target} ${arch} version`)

console.log(`\n▸ Making the installer`)
await pack({
  projectDir: stage,
  [target]: [],
  [arch]: true,
  publish: 'never',
  config: {
    appId: 'studio.cutlino.app', productName: 'Cutlino', asar: false, npmRebuild: false,
    electronVersion: JSON.parse(readFileSync(join(root, 'node_modules/electron/package.json'), 'utf8')).version,
    directories: { output: join(root, 'release'), buildResources: join(root, 'desktop', 'icon') },
    copyright: 'Copyright © 2026 Nisal Gunawardhana. All rights reserved.',
    files: ['**/*'],
    // the default Windows installer compiler is Intel-only and fails on an Apple Silicon Mac without Rosetta
    ...(host === 'mac' && process.arch === 'arm64' ? { toolsets: { nsis: '1.2.1' } } : {}),
    artifactName: 'Cutlino-${version}-${os}-${arch}.${ext}',
    // "-" = signed for this computer only (no paid Apple certificate)
    mac: { target: 'dmg', identity: '-', hardenedRuntime: false, category: 'public.app-category.video', extendInfo: { NSMicrophoneUsageDescription: 'Cutlino records your voiceover.' } },
    win: { target: 'nsis' },
    nsis: { oneClick: false, allowToChangeInstallationDirectory: true },
    linux: { target: 'AppImage', category: 'AudioVideo' },
  },
})
rmSync(stage, { recursive: true, force: true })
for (const d of readdirSync(join(root, 'release'))) if (d.endsWith('-unpacked') || d === 'mac' || d.startsWith('mac-')) if (statSync(join(root, 'release', d)).isDirectory()) rmSync(join(root, 'release', d), { recursive: true, force: true })
console.log(`\n✓ Installer is in ${join(root, 'release')}`)
