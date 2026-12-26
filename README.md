# Virello Studio

An AI-assisted video editor for creators — multi-track timeline, real FFmpeg export, AI background removal,
English + සිංහල captions, colour grading and a Gemini assistant that edits through **validated commands**.

```bash
npm install
npm run setup        # downloads the Sinhala/Latin fonts and the two ONNX models (≈ 36 MB)
cp .env.example .env # add GEMINI_API_KEY and/or OPENAI_API_KEY for the AI features that need them
npm run dev          # API → :8787, editor → http://localhost:5173
```
Node ≥ 22.12. On each new computer run `npm install` and `npm run setup` (do not copy `node_modules` across: FFmpeg is downloaded per platform). FFmpeg 6 + ffprobe are bundled (`ffmpeg-static`, `@ffprobe-installer`); set `FFMPEG_PATH` to use your own.
Production: `npm run build && npm start` (the API serves `dist/`).

## How it fits together

| Layer | What | Why |
|---|---|---|
| `shared/` | Project schema (zod), **command reducer**, colour-grade maths, caption logic, presets | Used by UI, server and AI so they can never disagree |
| `src/` | React + Zustand editor; **Remotion `<Player>`** renders the live preview | Frame-accurate multi-track preview with proxies |
| `server/render/` | Project → FFmpeg `filter_complex` (+ libass for text/captions) | The export is produced from the **original media by FFmpeg**, never from the browser |
| `server/vision/` | RVM video matting (MODNet fallback), YOLOv10n detection (onnxruntime-node), scene/silence/auto-enhance analysis | Real models, run server-side as cancellable jobs |
| `server/ai/` | Provider abstraction for transcription (Gemini · OpenAI Whisper · whisper.cpp), Gemini assistant, image generation | Providers swap without touching the editor |

Remotion was **not** pre-installed in this folder (it was empty); it is added here (`remotion`, `@remotion/player`) and used for
preview. Final rendering deliberately uses FFmpeg: it handles 4K, long timelines, alpha mattes, LUTs and Sinhala shaping (libass +
HarfBuzz) without a headless browser. The same grade maths (`shared/grade.ts`) feeds both the preview's SVG filters and the
export's `colorchannelmixer`/`curves`, so what you see matches what you export.

### The command system (AI safety)
Every edit — toolbar, shortcut, or Gemini — is a `Command` (`shared/commands.ts`), e.g.
`{"action":"adjust_color","target":"clp_x","settings":{"contrast":0.15,"saturation":0.08}}`.
Gemini only returns JSON; it is parsed with zod (unknown actions/fields/ranges are rejected), dry-run against a copy of the
project (semantic errors are dropped), shown as a list you can **Preview** (ghost render) and **Apply** (one undo step).
Slow actions (`remove_background`, `generate_captions`, `auto_reframe`, …) run as server jobs only after you confirm.
Multiplier-style values (`contrast: 1.15`) are normalised to the additive scale.

## Feature status (honest)

**Built and exercised in this repo** (unit tests, FFmpeg smoke tests, and a Chrome end-to-end run against real footage)
- Projects: create / rename / duplicate / delete, autosave, undo/redo (100 steps), export history
- Media: import (MP4/MOV/WebM/MKV/audio/images/.cube), thumbnails, waveforms, 720p seek-friendly proxies, folders/rename
- Timeline: tracks (add/mute/hide/lock), drag/trim/split/duplicate/ripple-delete, snapping, linked detached audio, zoom, transitions (fade, zoom, 4 slides), speed 0.25–4×, crop/rotate/flip/opacity/fit, text, voiceover recording, shortcuts (`?` button)
- Export: H.264 / H.265 / VP9, CRF or bitrate, 24–60 fps, up to 4K, ranges, progress + cancel, error reporting, platform presets (TikTok, Reels, Shorts, YouTube HD/4K, square, 4:5)
- Audio: volume, fades, mute, denoise (`afftdn`), voice enhance, music ducking (sidechain), mixing with limiter
- Colour: exposure…vignette sliders, RGB curves, lift/gamma/gain wheels, `.cube` LUT, 11 cinematic presets, lighting presets, subject/background lighting, **auto-enhance** (frame analysis → editable sliders)
- **Background removal** (Robust Video Matting soft matte → 720p-class VP9-alpha preview + matte for export), replace with solid / gradient / blurred original / image / video / AI-generated image
- Detection (YOLOv10n: people, animals, vehicles, 80 COCO classes), main-subject tracking, **auto-reframe** (smoothed moving crop; identical maths in preview and export), scene-change splitting, out-of-frame warnings, silence removal
- Captions: provider abstraction, timeline-aware extraction (trim/speed), VAD-snapped timings, editable cue list (split/merge/regenerate section/find-replace), 9 animated templates, full styling, SRT/VTT import/export, libass burn-in. **Sinhala shaping verified** in preview and export (Noto Sans Sinhala), Sinhala is never translated or transliterated

- **Colour / gradient layers** (rail → *Layers*): 17 presets (bottom/top shade, caption band, dim, fade to black, sunset / duotone / teal-orange / purple / moonlight / rose / mint / warm washes, light leak, golden & cool glow, spotlight) plus a full editor — linear or radial gradients, per-end colour + opacity, reach, direction, **blend modes** (multiply, screen, overlay, soft light, hard light, lighten, darken, add, exclusion), strength, fades. A layer is an ordinary clip on its own track (below text/captions), previewed with CSS gradients / `mix-blend-mode` and exported with FFmpeg `gradients` + `blend` (alpha-weighted). **Captions:** 47 templates in 5 categories with a live style preview, plus detail controls — letter spacing, shadow colour, glow, colour-box background with swatches / opacity / padding, horizontal position and spoken-word zoom. Limits: letter spacing is not applied to Sinhala runs (it would split vowel signs).
- **Studio quality / match a look** (Color → Presets): **Match a reference look** compares a still (or video) you like with your clip — exposure, white balance, contrast — and builds smooth R/G/B curves (histogram matching, strength slider, editable under Curves). **Studio Clean** is a one-click bright/neutral/crisp preset with **noise reduction** (FFmpeg `hqdn3d`, export-only) and sharpening; **High** export quality uses a slower x264 preset at CRF 16. Honest limit: grading changes light and colour, not the camera — focus, motion blur, resolution and portrait-mode edge halos in the source stay. Export fidelity measured against a 1080×1920 / 7.7 Mbps phone clip at default settings: SSIM 0.994, PSNR 51 dB.
- **Viral toolkit** (rail → *Viral*): 12 one-click **style packs** (colour + lighting + caption style + hook + optional auto-cut), a **hook builder** (12 animated title templates incl. a glow title, 40+ proven opening lines in 7 groups incl. Sinhala, punch-in zoom, white-flash pattern interrupt, and a **cold-open teaser** that copies a highlight to the start), and **auto-cut** (gentle / tight / aggressive; removes dead air, optional alternating jump-cut zoom, one undo). All are ordinary commands (`apply_style_pack`, `add_hook`, `add_teaser`, `jump_cut_zoom`, `remove_silence`) so the Gemini assistant can use them too. Auto-cut is audio-level based: it does not remove filler words or bad takes. **Sound effects:** 8 built-in effects (whoosh, swipe, pop, click, impact, riser, ding, glitch) are synthesised locally by FFmpeg on first use (no licences), live on dedicated SFX tracks, and are placed automatically on hooks, teaser joins and every auto-cut cut (`add_sfx`, `add_cut_sfx`); the Audio panel has an audition + add library. The sounds are simple synthesised effects — for polished sound design import your own. **Keyword titles:** Text → *Big keyword title* builds GIVEAWAY / LINKEDIN-style words (Outline, Glow or Plain, 9 colours + custom) auto-sized to the frame, with an optional sound.
- Styles: **27 caption styles** (Hormozi, MrBeast-style, neon, highlight box, Sinhala Sigiri/Box/Karaoke…), **29 colour looks** and **18 lighting looks** (grade-based, not AI relighting). 40 fonts, 8 of them Sinhala, all shown in their own face in the font list; licences are in `fonts/LICENSES.md`. Text clips support an outer **glow** (preview: CSS; export: blurred libass layer — close but not pixel-identical).

- **Creator toolkit** (Captions → *Cut by text* / *Polish*; AI Tools; Audio; Export):
  - **Filler-word removal** — `remove_fillers` / `delete_words`: finds “um / uh / hmm / Sinhala අහ්…” (and, opt-in, “like / you know / basically”) in the transcript, lists each one with a ▶ to listen, and ripple-cuts them from the video *and* the transcript. Cuts get a 12 ms fade each side so they don't click. **Word timing matters:** OpenAI Whisper and whisper.cpp give measured word times; Gemini and `.srt` import give phrase times that are spread evenly across the words, so a cut can clip a neighbouring word — the UI says which one you have (`word timing` / `estimated words` badge). “Keep filler words” asks the engine for a verbatim transcript (Gemini tends to tidy fillers away).
  - **Cut by text** — click / ⇧-click words, press Delete: that part of the video + audio is removed and the gap closes (`delete_words`); Undo restores it.
  - **Keyword highlight & emoji** — `highlight_keywords` colours (and optionally enlarges) the most important word per caption (numbers, ALL-CAPS, power words, long uncommon words; stop-words skipped; your own list always wins); `add_emojis` puts a Twemoji sticker above captions that contain a word from a ~400-word English + Sinhala dictionary (a dictionary, not semantic understanding). Stickers are bundled PNGs (`assets/emoji`, CC-BY 4.0), so preview and export match. Both are plain commands (also `mark_word`, `set_cue_emoji`).
  - **Rounded caption boxes in the export** — boxes are drawn as real rounded rectangles (ASS vector drawings) sized from how libass actually renders each line (one ffmpeg “probe” pass measures every line, so it works for any font incl. Sinhala). Corner radius is a style setting (`boxRadius`); preview and export use the same layering (all boxes under all text).
  - **Vertical shorts that follow the face** — AI Tools → *Vertical short*: YuNet face detection (`models/yunet.onnx`, falls back to YOLO person tracking), smoothed pan (calm / normal / snappy), keeps the face in the upper part of the frame, switches the project to 9:16 and moves captions into the safe zone — one undo step (`make_vertical`).
  - **Live preview of noise reduction / sharpness / clarity / glow** — SVG-filter approximations (switchable if playback stutters); the export still uses FFmpeg's `hqdn3d` / `unsharp`, so treat the preview as a guide to the amount, not pixel-exact.
  - **Audio clean-up** — RNNoise neural denoiser (FFmpeg `arnndn`, strength 0–1), volume leveler (`dynaudnorm`), voice EQ/compressor, hiss filter, and **two-pass loudness normalisation** (−14 / −16 / −23 LUFS, true peak ≤ −1.5 dB) at export. The Audio panel renders a real **10 s before / after** from the playhead and reports LUFS, peak and noise floor. Measured on speech + added pink noise + hum: RNNoise lowered the noise floor from −40 dB to −57 dB.
  - **Render queue** — renders run in the background from a project snapshot (keep editing), one at a time in their own lane (AI jobs are never blocked), several formats can be queued at once, and the top bar shows progress/queue position/download from any panel. Renders interrupted by a server restart are marked as such.
  - **Assistant** — tested live against Gemini with 8 requests (`scripts/smoke-assistant.ts`): 8/8 produced valid, applicable commands. That test found and fixed a real bug: the old response schema listed only `action`, so Gemini crammed every argument into the action string and every command with parameters was rejected.

**Needs something from you to run**
- Gemini assistant, Gemini transcription, AI background images → `GEMINI_API_KEY`. The assistant is verified live (see above); transcription and image generation are not.
- Whisper API → `OPENAI_API_KEY` (word-level timing — best for filler removal). whisper.cpp → `WHISPER_CPP_BIN` + model: word-level via `--max-len 1 --split-on-word`; the output parsing is unit-tested, the binary itself is **not** (not installed here).

**Not implemented / known limits** — please read
- No HSL / per-colour selective correction, and no standalone skin-tone-protection control (auto-enhance is skin-aware).
- Lighting "presets" are tone/colour/vignette/glow operations. There is **no AI relighting** model.
- Detected objects are listed and the main person is tracked; there is no UI to pick another object, and no object removal/blur.
- Preview approximates export: LUTs, voice enhance / RNNoise, ducking, loudness and >100 % gain are export-only; noise reduction, sharpness, clarity and glow are only approximated in the preview.
- Gemini timings are phrase-level (snapped to detected speech); word-level animation, keyword colours and filler cuts use even spacing inside a phrase. Use Whisper for true word timing.
- Emoji stickers pop in with a short zoom but cannot follow the caption word by word; word-by-word captions keep their full-width box from the first word.
- Face following uses a face detector (YuNet) and a smoothed crop; it follows ONE person (the largest, most persistent face) — no speaker switching between several people.
- Text clips and captions always draw above all video layers. No keyframe animation of transform/colour yet.
- Background removal: ≤ 600 s per clip, about real-time or faster on Apple silicon; trained on people, weakest on busy backdrops and non-person subjects.
- Graphics-hardware export (H.264 / H.265) uses VideoToolbox on macOS and NVENC / Quick Sync / AMF on Windows / Linux, only after a test encode succeeds, with a CPU fallback. Tested on Apple silicon only; VAAPI is not wired. “High” quality always uses the CPU.
- Single-user, local-first. `VIRELLO_API_TOKEN` guards the API if you expose it; there are no accounts.

## AI chat (top bar → *AI chat*)

The chat opens on the right. Choose who answers:

| Choice | Needs | Notes |
|---|---|---|
| Virello assistant | `GEMINI_API_KEY` in `.env` | |
| Claude | Claude Code (app, CLI or VS Code extension), signed in | Uses your own Claude plan. For your own use only: Anthropic does not let other products offer claude.ai sign-in to their users without approval. |
| ChatGPT | Codex (app, CLI or ChatGPT VS Code extension), signed in with ChatGPT | Uses your own plan; check OpenAI's terms before offering this to other people. |

*Sign in* in the chat starts the tool's own browser sign-in. Virello never sees the password or token. For these two choices the project data and sample frames go to that provider, the tools run in an empty temporary folder with their own tools (shell, files, web, connectors) switched off, and no API keys are passed to them. Set `VIRELLO_CLAUDE_BIN` / `VIRELLO_CODEX_BIN` if a tool is not found.

**Claude Desktop (MCP).** Open *Connect Claude Desktop* at the bottom of the chat and paste the shown block into Claude Desktop's config. `server/mcp.ts` gives it `list_projects`, `get_project`, `get_frames`, `get_editing_guide` and `apply_edits`. Virello must be running; an open editor shows outside changes within a few seconds as one undo step, and the version replaced is kept in History. Captions, background removal and other long jobs can only be started inside Virello.

## Desktop app (macOS and Windows)

```
npm run dist -- mac   # .dmg for Apple Silicon Macs (run on a Mac)
npm run dist -- win   # .exe installer for 64-bit Windows
```

Installers are written to `release/`. Install steps for users are in [desktop/INSTALL.md](desktop/INSTALL.md).
All code used only by the app is in `desktop/` and `server/desktop.ts`.

## Effects and editing tools

| Feature | Where |
|---|---|
| Keyframes (position, scale, opacity, volume) | Clip panel → Animate & effects |
| Copy / paste clips, paste effects | ⌘/Ctrl + C, V, ⇧⌘/Ctrl + V |
| Cross-dissolve | Clip panel → Transitions → In |
| Markers, in / out points | M, I, O (X clears); the export panel can use the marked range |
| Freeze frame, reverse, speed ramps | Clip panel → Speed ramp, freeze, reverse |
| Background blur, colour, image or video | Clip panel → Background |
| Green screen, mask | Clip panel → Animate & effects |
| Adjustment layer, blur area, face blur | Timeline toolbar, or Clip panel → Blur a face |
| HSL, scopes | Color → Basic edit |
| Equaliser, track volume, meter | Clip panel; Audio workspace |
| Several caption tracks | Captions workspace |
| ProRes 422 HQ | Export → codec |

### Viral toolkit

- **Packs** for YouTube, TikTok and Instagram set the video size, colour, light, captions and opening title. Some add a title behind you, background blur, edge glow, zooms or cross-dissolves.
- **Titles** go behind your head (automatic cut-out), behind an object (you place a mask; camera and object should be still) or in front.
- **Frames**: rounded card, colour border, moving glow light. **Layouts**: screen recording with you in a card, or split screen.

Limits: a speed ramp changes speed in 8 steps. Green screen works with green, blue or red. The equaliser is heard on export and in the before / after preview, not during normal playback. HSL on an adjustment layer shows only in the export, pixelate previews as a blur, and adjustment-layer colour preview needs Chrome or Edge. Reverse handles up to 2 minutes at a time.

## Resource use and safety
- **Export in passes:** long timelines are rendered a few clips at a time (the number depends on RAM and frame size), audio is mixed once, and the parts are joined without re-encoding. On a 60 s, 100-clip 1080p test on an M4 peak FFmpeg memory fell from 3.4 GB to 1.5 GB.
- **CPU:** FFmpeg and the AI models leave one or two cores free and renders run at below-normal priority. Machines with under 12 GB RAM or 6 cores run one AI job at a time.
- **Overrides:** `VIRELLO_THREADS`, `VIRELLO_MAX_CLIPS_PER_PASS`, `VIRELLO_HARDWARE=off`, `MAX_CONCURRENT_JOBS`.
- **Your work:** a save from an out-of-date window is refused, earlier versions are kept in `data/backups` (top bar → *History*), and media used by a project cannot be deleted.

## Security & limits
API keys stay in the server environment. Uploads are extension-allow-listed, `ffprobe`-validated and size-capped; `.cube` files are checked;
all request bodies are zod-validated; AI/paid endpoints are rate-limited; jobs are concurrency-limited and cancellable; temp files are removed.

## Development
```bash
npm test                 # shared logic: commands, grade maths, captions, ASS
npm run smoke:features   # compiles + renders every filter path with FFmpeg (VIRELLO_DATA_DIR=/tmp/v)
npm run smoke:render     # multi-clip render incl. Sinhala captions
node scripts/e2e.mjs …   # Playwright (system Chrome) UI flow; see scripts/
node scripts/e2e-features.mjs <out> <landscape.mp4>   # creator features end to end (use a 2nd instance: PORT=8788 tsx server/index.ts + vite --port 5174 --bypass-lock)
tsx scripts/smoke-boxes.ts <out>      # rounded caption boxes + keyword colours + emoji through the real export compiler
tsx scripts/smoke-audio.ts <speech.mp4> <out>   # RNNoise / leveler / two-pass loudness on speech + added noise
tsx --env-file=.env scripts/smoke-assistant.ts <out>   # real Gemini round trip (sends only a test pattern + fake transcript)
tsx scripts/fetch-emoji.ts            # (re)download the Twemoji PNGs into assets/emoji
```

## Licences to be aware of
Remotion needs a company licence for for-profit teams of 4+ (free for individuals/small teams). `ffmpeg-static` builds are GPL (x264/x265).
YOLOv10 weights are AGPL-3.0; Robust Video Matting is GPL-3.0; MODNet is Apache-2.0; Noto/Inter/Montserrat/Poppins/Anton/Bangers fonts are OFL.
