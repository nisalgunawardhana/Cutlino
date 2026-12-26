import { existsSync, readFileSync, writeFileSync, renameSync, readdirSync, rmSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { DATA_DIR } from './config'
import { ProjectSchema, type ExportRecord, type MediaAsset, type Project } from '../shared/types'
import { TemplateSchema, type Template } from '../shared/templates'

const safeId = (id: string) => {
  if (!/^[A-Za-z0-9_-]{3,64}$/.test(id)) throw new HttpError(400, 'Invalid id')
  return id
}
export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

function writeJsonAtomic(file: string, data: unknown) {
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(data))
  renameSync(tmp, file)
}
function readJson<T>(file: string): T | null {
  try { return JSON.parse(readFileSync(file, 'utf8')) as T } catch { return null }
}

// ───────── projects ─────────
const projectFile = (id: string) => resolve(DATA_DIR, 'projects', `${safeId(id)}.json`)
export const projects = {
  list(): Pick<Project, 'id' | 'name' | 'createdAt' | 'updatedAt' | 'settings'> & { clipCount: number; thumb: string | null }[] | any[] {
    const dir = resolve(DATA_DIR, 'projects')
    return readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => readJson<Project>(resolve(dir, f))).filter((p): p is Project => !!p)
      .map((p) => {
        const firstVideo = p.clips.find((c) => c.type === 'video' || c.type === 'image')
        return { id: p.id, name: p.name, createdAt: p.createdAt, updatedAt: p.updatedAt, settings: p.settings, clipCount: p.clips.length,
          duration: p.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0), thumb: firstVideo?.mediaId ? media.get(firstVideo.mediaId)?.thumbUrl ?? null : null }
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  },
  get(id: string): Project | null { return existsSync(projectFile(id)) ? readJson<Project>(projectFile(id)) : null },
  /** `base` = the `updatedAt` the caller last saw; a mismatch means someone else saved in between. */
  save(p: Project, base?: string): Project {
    const current = projects.get(p.id)
    if (base && current && current.updatedAt !== base) throw new HttpError(409, 'This project was changed somewhere else (another tab or window).')
    // without a base the caller is overwriting on purpose, so what was there is always kept
    if (current) keepVersion(current, !base)
    const parsed = ProjectSchema.parse(p)
    const next = { ...parsed, updatedAt: new Date().toISOString() }
    writeJsonAtomic(projectFile(next.id), next)
    return next
  },
  delete(id: string) {
    const current = projects.get(id)
    if (current) keepVersion(current, true)
    rmSync(projectFile(id), { force: true })
  },
}

// ───────── earlier versions ─────────
const VERSION_GAP_MS = 5 * 60_000
const VERSIONS_KEPT = 30
const versionDir = (id: string) => resolve(DATA_DIR, 'backups', safeId(id))
const versionIds = (id: string): string[] => {
  try { return readdirSync(versionDir(id)).filter((f) => /^\d+\.json$/.test(f)).map((f) => f.slice(0, -5)).sort((a, b) => Number(b) - Number(a)) } catch { return [] }
}
/** Copies the saved project aside before it is replaced, at most once every few minutes unless forced. */
function keepVersion(p: Project, force: boolean) {
  const have = versionIds(p.id)
  if (!force && have.length && Date.now() - Number(have[0]) < VERSION_GAP_MS) return
  mkdirSync(versionDir(p.id), { recursive: true })
  const stamp = Math.max(Date.now(), Number(have[0] ?? 0) + 1)
  writeJsonAtomic(resolve(versionDir(p.id), `${stamp}.json`), p)
  for (const old of versionIds(p.id).slice(VERSIONS_KEPT)) rmSync(resolve(versionDir(p.id), `${old}.json`), { force: true })
}
export const versions = {
  list: (id: string) => versionIds(id).map((v) => {
    const p = readJson<Project>(resolve(versionDir(id), `${v}.json`))
    return p && { id: v, savedAt: p.updatedAt, name: p.name, clipCount: p.clips.length, duration: p.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0) }
  }).filter((v) => !!v),
  get(id: string, v: string): Project | null { return versionIds(id).includes(v) ? readJson<Project>(resolve(versionDir(id), `${v}.json`)) : null },
}

// ───────── media ─────────
export const mediaDir = (id: string) => resolve(DATA_DIR, 'media', safeId(id))
export const media = {
  get(id: string): MediaAsset | null { return readJson<MediaAsset>(resolve(mediaDir(id), 'meta.json')) },
  list(): MediaAsset[] {
    const dir = resolve(DATA_DIR, 'media')
    return readdirSync(dir).map((d) => readJson<MediaAsset>(resolve(dir, d, 'meta.json'))).filter((m): m is MediaAsset => !!m)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  },
  save(m: MediaAsset) { mkdirSync(mediaDir(m.id), { recursive: true }); writeJsonAtomic(resolve(mediaDir(m.id), 'meta.json'), m) },
  delete(id: string) { rmSync(mediaDir(id), { recursive: true, force: true }) },
  update(id: string, patch: Partial<MediaAsset>) { const m = media.get(id); if (!m) return null; const n = { ...m, ...patch }; media.save(n); return n },
  /** Absolute path of the original file. */
  originalPath(m: MediaAsset): string { return resolve(mediaDir(m.id), `original${extOf(m.name, m.mime)}`) },
}
export function extOf(name: string, _mime?: string): string {
  const m = name.toLowerCase().match(/\.[a-z0-9]{2,5}$/)
  return m ? m[0] : ''
}

// ───────── exports ─────────
const exportsFile = resolve(DATA_DIR, 'exports.json')
export const exportsStore = {
  list(): ExportRecord[] { return readJson<ExportRecord[]>(exportsFile) ?? [] },
  upsert(r: ExportRecord) {
    const all = exportsStore.list()
    const i = all.findIndex((x) => x.id === r.id)
    if (i >= 0) all[i] = r; else all.unshift(r)
    writeJsonAtomic(exportsFile, all.slice(0, 200))
  },
  get(id: string) { return exportsStore.list().find((x) => x.id === id) ?? null },
  remove(id: string) { writeJsonAtomic(exportsFile, exportsStore.list().filter((x) => x.id !== id)) },
}
export const exportDir = (id: string) => resolve(DATA_DIR, 'exports', safeId(id))

// ───────── templates ─────────
const templatesFile = resolve(DATA_DIR, 'templates.json')
export const templates = {
  list(): Template[] { return (readJson<unknown[]>(templatesFile) ?? []).map((t) => TemplateSchema.safeParse(t)).filter((r) => r.success).map((r) => r.data!) },
  save(t: Template): Template {
    const parsed = TemplateSchema.parse(t)
    const all = templates.list()
    const i = all.findIndex((x) => x.id === parsed.id)
    if (i >= 0) all[i] = parsed; else all.unshift(parsed)
    writeJsonAtomic(templatesFile, all.slice(0, 100))
    return parsed
  },
  remove(id: string) { writeJsonAtomic(templatesFile, templates.list().filter((x) => x.id !== id)) },
}
