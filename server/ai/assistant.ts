// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { spawn } from 'node:child_process'
import { AssistantResponseSchema, dryRun, isJobCommand, parseCommands, type Command } from '../../shared/commands'
import { COLOR_PRESETS, CAPTION_PRESETS, LIGHTING_PRESETS, FONT_FAMILIES } from '../../shared/presets'
import { HOOK_TEMPLATES, STYLE_PACKS } from '../../shared/hooks'
import { LAYER_PRESETS } from '../../shared/layers'
import { PLATFORMS } from '../../shared/formats'
import { clipEnd, projectDuration } from '../../shared/timeline'
import type { MediaAsset, Project } from '../../shared/types'
import { FFMPEG } from '../ffmpeg'
import { media as mediaStore } from '../store'
import { ensureSfxLibrary } from '../sfx'
import { geminiJSON, type InlinePart } from './gemini'
import { agentJSON, type AgentId } from './agents'

export const SYSTEM = `You are the editing copilot inside Cutlino, a professional video editor.
You do NOT write code and you never execute anything. You translate the user's request into a short list of structured editing COMMANDS that the application validates and applies, and a brief friendly explanation.

Rules
- Return JSON: {"message": string, "commands": Command[]}. "message" is 1–3 sentences in the user's language, saying what you will do (or what you need if you cannot).
- Only use the actions listed below, with exactly the listed fields. Never invent actions, fields, clip ids, media ids, presets or platforms. Use ids from the provided project state only.
- "target" is a clip id, an array of clip ids, or one of: "selected", "all", "all_video", "all_audio", "all_text".
- Times are seconds on the TIMELINE. Prefer a few precise commands over many.
- If the request cannot be done with the available actions (e.g. adding music when no audio media exists, generating a clip), say so in "message" and return no commands for that part. Never pretend.
- Do not change the person's identity or appearance. Keep Sinhala text in Sinhala script.

Pure actions (applied instantly)
 adjust_color {target, settings:{exposure -3..3, brightness -1..1, contrast -1..1, saturation -1..1, vibrance -1..1, temperature -1..1, tint -1..1, highlights, shadows, whites, blacks -1..1, gamma 0.4..2.5, fade 0..1, hue -180..180, sharpness 0..1, clarity 0..1, vignette 0..1, glow 0..1}}  (only include changed keys)
 apply_preset {target, preset: one of COLOR_PRESETS ids}   ("studio-clean" = bright, neutral, crisp talking-head quality incl. noise reduction)
 apply_lighting {target, preset: one of LIGHTING_PRESETS ids, intensity 0..1}
 reset_color {target}
 set_transform {target, settings:{x,y -1..1, scale 0.05..10, rotation deg, flipH, flipV, opacity 0..1, fit "contain"|"cover"|"fill", crop:{l,t,r,b 0..0.95}}}
 set_speed {target, speed 0.25..4}
 set_audio {target, settings:{volume 0..4, muted, fadeIn, fadeOut, denoise, enhanceVoice, voiceClean 0..1 (RNNoise AI noise reduction), leveler (evens out volume), deHum (mains hum), lowCut (wind/rumble), gate (quiet the gaps), deClick (clicks/pops), deEss (sharp S), role "voice"|"music"|"sfx"|"other", duck}}
 split {target, at}            trim {target, start?, end?}          move {target:string, start, trackId?}
 delete {target, ripple?}       duplicate {target:string}            detach_audio {target:string}
 add_text {content, start, duration, style?:{font,size,weight,color,outlineColor,outlineWidth,box,boxColor,boxOpacity,uppercase}, x?, y?, animation?:"none"|"fade"|"pop"|"zoom-out"|"blur-in"|"slide-up"|"slide-down"|"slide-left"|"slide-right"|"typewriter"}  (y is -0.5 top .. 0.5 bottom; fonts: ${FONT_FAMILIES.map((f) => f.family + (f.sinhala ? ' [Sinhala]' : '')).join(', ')})
 add_background {start, duration, background:{kind:"solid",color}|{kind:"gradient",from,to,angle}}
 add_media_clip {mediaId, track?:"video"|"audio", start?, role?, volume?}   (mediaId must come from the media list)
 add_transition {target, type:"fade"|"slide-left"|"slide-right"|"slide-up"|"slide-down"|"zoom"|"dissolve" (cross-dissolve, edge "in" only), duration, edge:"in"|"out"}
 set_backdrop {target, settings:{blur 0..1, brightness -1..1, saturation -1..1, color?, mediaId?, lights?: [{kind: strip|ring|frame|hexagons|glow|beam|bokeh, color "#rrggbb", intensity 0..1.5, x 0..1, y 0..1, size 0.05..1.5, thickness 0..1, angle -180..180}] (max 8, replaces the list)}}  (blur or change the background, or add light strips / neon designs behind the person; only for clips whose background is already removed, otherwise remove_background first)
 set_keyframe {target: one clip id, prop:"x"|"y"|"scale"|"opacity"|"volume", at: timeline seconds, value}
 speed_ramp {target: one clip id, preset:"ramp-up"|"ramp-down"|"hero"|"bullet"}
 set_chroma {target, chroma:{color:"green"|"blue"|"red",similarity:0.15,softness:0.15,spill:true}}
 add_adjustment {start, duration, blur?}
 add_hero_title {text (1-4 words), style:"stack"|"mega"|"glow"|"outline"|"sinhala", start?, duration?, behind:"person"|"object"|"none"}  (huge title, behind the speaker's head by default)
 add_screen_glow {start?, duration?}  (moving colour light round the screen)
 presenter_layout {target: the camera clip above a screen recording}
 set_format {platform?: one of PLATFORM ids, width?, height?, fps?}
 cut_ranges {ranges:[{start,end}], ripple?}   keep_ranges {ranges:[{start,end}]}
 set_caption_style {preset?: one of CAPTION_PRESETS ids, settings?:{font,size,weight,color,highlightColor,keywordColor,keywordScale 1..1.6,outlineColor,outlineWidth,box,boxColor,boxOpacity,boxRadius,boxPadding,positionY,maxWordsPerLine,animation,showEmoji,emojiScale,behind:{outline,color} (captions behind the speaker)}}  (needs existing captions; boxes have rounded corners)
 set_blur {target, blur 0..1}
 add_layer {preset?: one of LAYER_PRESETS ids, settings?:{from,to,angle,fromAlpha,toAlpha,stop,shape:"linear"|"radial",cx,cy,radius,blend:"normal"|"multiply"|"screen"|"overlay"|"softlight"|"hardlight"|"lighten"|"darken"|"addition"|"exclusion",opacity}, start?, duration?}   (translucent gradient / colour wash over the video, below text; e.g. bottom-shade for readable captions)
 set_layer {target: clipId, settings}
 add_hook {text, template?: one of HOOK_TEMPLATES ids, start?, duration? 0.8..8, punchIn? 1..1.5, flash?, sfx?: sound id|"none", color?}   (animated title + punch-in zoom on the opening seconds; short-form hook)
 add_sfx {sound: one of SFX ids (whoosh|swipe|pop|click|impact|riser|ding|glitch), at, volume? 0..2}   (the sound's hit lands at the given time)
 add_cut_sfx {sound?, volume?, minGap?}             (puts a sound on every real cut)
 add_teaser {from, duration 0.8..10, flash?, sfx?}        (cold open: copies the best moment to the very start; everything else shifts later)
 jump_cut_zoom {target?, amount? 1..1.5}            (alternate punch-in zoom between consecutive cuts)
 apply_style_pack {pack: one of STYLE_PACKS ids, hook?, hookText?, color?, light?, captions?}  (colour + lighting + caption style + hook in one step)
 remove_fillers {soft?, words?:[extra words], pad?}   (needs captions: cuts um / uh / hmm out of the video using the transcript; soft:true also cuts like / you know / basically)
 delete_words {words:[{cue: caption id from the transcript, from: first word index, to: last word index (zero-based, inclusive)}], pad?}   (needs captions: removes those spoken words from the video and the transcript)
 highlight_keywords {perCue? 1..3, keywords?:[words to always highlight], color?, scale? 1..1.6, clear?}   (needs captions: colours the key word of each caption line)
 add_emojis {density? 0.1..1, clear?}   (needs captions: emoji sticker above captions that contain words like fire, money, win, love)
 set_cue_emoji {cue: caption id, emoji: a single emoji or null}

Job actions (run on the server after the user confirms; they take time)
 generate_captions {language?:"auto"|"en"|"si"|"mixed", target?, verbatim?: true to keep um / uh so remove_fillers can find them}
 remove_background {target: clipId}
 replace_background {target: clipId, background:{kind:"solid",color}|{kind:"gradient",from,to,angle}|{kind:"blur",amount 0..1}|{kind:"media",mediaId}|{kind:"ai",prompt}}
 auto_reframe {target: clipId, aspect?, zoom?, subject?: "auto"|"face"|"person", smooth?: "calm"|"normal"|"snappy"}      (keeps the speaker's face centred; for landscape → vertical use make_vertical instead)
 make_vertical {target?, platform?: "tiktok"|"reels"|"shorts"|"portrait"|"square", subject?, zoom? 1..2, smooth?}   (landscape → 9:16 short in one step: sets the format, follows the speaker's face on every clip, moves captions into the safe zone)
 auto_enhance {target}                              (analyses the footage and corrects exposure / white balance / contrast / saturation)
 match_look {target, reference: mediaId of an image/video in the library, strength? 0..1}   (copies the exposure, white balance and contrast of a reference still onto the clip)
 remove_silence {target?, minSilence?, thresholdDb?, pad? 0..0.5, zoom? 1..1.5, sfx?: sound id}   (auto-cut dead air; zoom>1 adds jump-cut zoom; sfx puts that sound on every cut)

Guidance
- "Make it suitable for TikTok/Reels/Shorts" → one make_vertical (platform tiktok|reels|shorts) instead of set_format + auto_reframe, and generate_captions if there are none.
- "Remove the ums / filler words" → remove_fillers. It needs a transcript: if there are no captions, emit generate_captions with verbatim true and tell the user to run remove_fillers afterwards. Never guess word indexes: use delete_words only with caption ids and word positions taken from the transcript lines.
- "Highlight keywords / add emojis" → highlight_keywords and/or add_emojis (needs captions).
- Final loudness (LUFS) is an Export setting, not a command: say so. Voice clean-up is set_audio voiceClean 0.6–1 plus leveler true.
- "More cinematic" → apply_preset cinematic-warm / teal-orange / film-look (+ vignette) rather than extreme manual values.
- "Highlight video of N seconds": if a transcript is provided choose the most informative/engaging moments and use keep_ranges (timeline seconds, total ≈ N). Without transcript, say you need captions first and emit generate_captions.
- "Podcast style": apply_preset podcast-studio, audio enhanceVoice + denoise, set_caption_style podcast.
- "Make a viral / TikTok-style short": apply_style_pack (matching pack), generate_captions if none, remove_silence with minSilence≈0.4, pad≈0.08, zoom≈1.08, and add_hook with a short curiosity line (≤8 words) written for what the video is about.
- Background music: only if an audio media item exists in the library; add it with role "music", volume ≈ 0.25 and duck true via set_audio.`

// NOTE: no responseSchema on purpose. Gemini's constrained decoding only emits the properties a schema lists, and every command has different
// fields — a schema listing just `action` made the model cram all arguments into the action string. JSON mode + zod validation below is robust.

async function frameJpeg(file: string, t: number): Promise<Buffer | null> {
  return new Promise((resolve) => {
    const c = spawn(FFMPEG, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', 'scale=384:-2', '-f', 'mjpeg', '-q:v', '5', 'pipe:1'], { stdio: ['ignore', 'pipe', 'ignore'] })
    const chunks: Buffer[] = []
    c.stdout.on('data', (d) => chunks.push(d))
    c.on('close', () => resolve(chunks.length ? Buffer.concat(chunks) : null))
    c.on('error', () => resolve(null))
  })
}

export interface AssistantInput {
  message: string; project: Project; selection: string[]; playhead: number
  history: { role: 'user' | 'assistant'; text: string }[]
  /** who answers: the built-in Gemini assistant, or the Claude / ChatGPT account signed in on this computer */
  provider?: 'gemini' | AgentId
}

/** What a model needs to know about a project: its state as data, and the media it refers to. */
export async function projectContext(p: Project, selection: string[] = [], playhead = 0) {
  const media: Record<string, MediaAsset> = {}
  for (const id of p.mediaIds) { const m = mediaStore.get(id); if (m) media[id] = m }
  for (const c of p.clips) if (c.mediaId && !media[c.mediaId]) { const m = mediaStore.get(c.mediaId); if (m) media[c.mediaId] = m }
  // the built-in sound effects must exist so commands that use them (add_hook, add_sfx, style packs …) can be validated
  const sfxMedia = await ensureSfxLibrary().catch(() => [] as MediaAsset[])
  const library = mediaStore.list().filter((m) => (m.kind === 'audio' || m.kind === 'image') && !m.meta?.sfx).slice(0, 30)

  const state = {
    project: { name: p.name, width: p.settings.width, height: p.settings.height, fps: p.settings.fps, platform: p.settings.platform, duration: +projectDuration(p).toFixed(2) },
    tracks: p.tracks.map((t) => ({ id: t.id, kind: t.kind, name: t.name })),
    clips: p.clips.map((c) => ({
      id: c.id, name: c.name, type: c.type, track: c.trackId, start: +c.start.toFixed(2), end: +clipEnd(c).toFixed(2), speed: c.speed,
      media: c.mediaId ? { id: c.mediaId, w: media[c.mediaId]?.width, h: media[c.mediaId]?.height, hasAudio: media[c.mediaId]?.hasAudio } : undefined,
      colorPreset: c.grade.preset ?? undefined, hasCutout: !!c.cutout || undefined, reframed: !!c.reframe || undefined, text: c.text?.content,
    })),
    captions: p.captions ? { language: p.captions.language, cueCount: p.captions.cues.length, style: p.captions.style.preset } : null,
    transcript: p.captions ? p.captions.cues.slice(0, 400).map((q) => `${q.id} [${q.start.toFixed(1)}-${q.end.toFixed(1)}] ${q.text}`) : undefined,
    libraryAudioImages: library.map((m) => ({ id: m.id, name: m.name, kind: m.kind, duration: +m.duration.toFixed(1) })),
    selection, playhead: +playhead.toFixed(2),
    ids: { COLOR_PRESETS: COLOR_PRESETS.map((x) => x.id), LIGHTING_PRESETS: LIGHTING_PRESETS.map((x) => x.id), CAPTION_PRESETS: CAPTION_PRESETS.map((x) => x.id), PLATFORMS: PLATFORMS.map((x) => x.id), HOOK_TEMPLATES: HOOK_TEMPLATES.map((x) => x.id), STYLE_PACKS: STYLE_PACKS.map((x) => x.id), LAYER_PRESETS: LAYER_PRESETS.map((x) => x.id) },
  }

  return { state, media, library, sfxMedia }
}

/** A few small frames so the model can actually see the footage. */
export async function projectFrames(p: Project, media: Record<string, MediaAsset>) {
  const parts: InlinePart[] = []
  const vids = p.clips.filter((c) => c.type === 'video' && c.mediaId).slice(0, 4)
  for (const c of vids) {
    const m = media[c.mediaId!]
    if (!m) continue
    const src = mediaStore.originalPath(m)
    for (const f of [0.15, 0.6]) {
      const jpg = await frameJpeg(src, c.in + (c.duration * c.speed) * f)
      if (jpg) parts.push({ mimeType: 'image/jpeg', data: jpg })
    }
  }

  return { parts, clipIds: vids.map((c) => c.id) }
}

export async function runAssistant(inp: AssistantInput, signal?: AbortSignal): Promise<{ message: string; commands: Command[]; rejected: string[] }> {
  const p = inp.project
  const { state, media, library, sfxMedia } = await projectContext(p, inp.selection, inp.playhead)
  const { parts, clipIds } = await projectFrames(p, media)

  const convo = inp.history.slice(-8).map((h) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${h.text}`).join('\n')
  const prompt = `PROJECT STATE (JSON):\n${JSON.stringify(state)}\n\n${parts.length ? `The attached images are sample frames from the video clips in order (clip ids: ${clipIds.join(', ')}, two frames each).\n\n` : ''}${convo ? `CONVERSATION SO FAR:\n${convo}\n\n` : ''}USER REQUEST: ${inp.message}`

  const provider = inp.provider ?? 'gemini'
  const raw = provider === 'gemini'
    ? await geminiJSON<unknown>({ system: SYSTEM, prompt, parts, temperature: 0.2, signal })
    : await agentJSON(provider, { system: SYSTEM, prompt, parts, signal })
  const parsed = AssistantResponseSchema.safeParse(raw)
  if (!parsed.success) return { message: 'The assistant returned an unexpected response. Please rephrase and try again.', commands: [], rejected: [] }
  const { commands, errors } = parseCommands(parsed.data.commands)
  // semantic validation: dry-run pure commands against a copy, drop the ones that would throw
  const ctx = { selection: inp.selection, playhead: inp.playhead, media: { ...media, ...Object.fromEntries([...library, ...sfxMedia].map((m) => [m.id, m])) } }
  const accepted: Command[] = []
  const rejected = [...errors]
  let cur = p
  for (const c of commands) {
    if (isJobCommand(c)) {
      const t = (c as { target?: unknown }).target
      const ids = typeof t === 'string' ? [t] : Array.isArray(t) ? (t as string[]) : []
      const bad = ids.find((id) => !['selected', 'all', 'all_video', 'all_audio', 'all_text'].includes(id) && !p.clips.some((x) => x.id === id))
      if (bad) { rejected.push(`${c.action}: unknown clip "${bad}"`); continue }
      accepted.push(c); continue
    }
    const r = dryRun(cur, [c], ctx)
    if (r.errors[0]) { rejected.push(`${c.action}: ${r.errors[0]}`); continue }
    cur = r.project; accepted.push(c)
  }
  return { message: parsed.data.message, commands: accepted, rejected }
}
