import type { ExportOptions, ExportRecord, MediaAsset, Project, ProjectSettings } from '@shared/types'
import type { Command } from '@shared/commands'
import type { Template } from '@shared/templates'

export interface JobInfo {
  id: string; kind: string; label: string; status: 'queued' | 'running' | 'done' | 'error' | 'cancelled'
  progress: number; message: string; result?: any; error?: string; createdAt: string
}
export interface ProjectSummary { id: string; name: string; createdAt: string; updatedAt: string; settings: ProjectSettings; clipCount: number; duration: number; thumb: string | null }
export interface ProjectVersion { id: string; savedAt: string; name: string; clipCount: number; duration: number }
export interface Health {
  ok: boolean
  features: { gemini: boolean; openaiWhisper: boolean; whisperCpp: boolean; segmentationModel: boolean; detectionModel: boolean; faceModel: boolean; hardwareEncoder: string | null; rnnoiseModel: boolean; fonts: { family: string; present: boolean }[] }
  limits: Record<string, number>
}

export class ApiError extends Error { constructor(public status: number, message: string, public issues?: string[]) { super(message) } }

/** project id → the saved state this window is editing, so it cannot silently overwrite another window's work */
const revisions = new Map<string, string>()

async function req<T>(method: string, url: string, body?: unknown, extra?: Record<string, string>): Promise<T> {
  const res = await fetch(url, { method, headers: body !== undefined ? { 'Content-Type': 'application/json', ...extra } : extra, body: body !== undefined ? JSON.stringify(body) : undefined })
  const text = await res.text()
  let data: any = null
  try { data = text ? JSON.parse(text) : null } catch { /* not json */ }
  if (!res.ok) throw new ApiError(res.status, data?.error ?? (text.slice(0, 200) || res.statusText), data?.issues)
  return data as T
}

export const api = {
  health: () => req<Health>('GET', '/api/health'),
  listProjects: () => req<ProjectSummary[]>('GET', '/api/projects'),
  createProject: (name: string, settings?: Partial<ProjectSettings>) => req<Project>('POST', '/api/projects', { name, settings }),
  async getProject(id: string) {
    const out = await req<{ project: Project; media: Record<string, MediaAsset> }>('GET', `/api/projects/${id}`)
    revisions.set(id, out.project.updatedAt)
    return out
  },
  async saveProject(p: Project) {
    const base = revisions.get(p.id)
    const out = await req<{ updatedAt: string }>('PUT', `/api/projects/${p.id}`, p, base ? { 'X-Base-Revision': base } : undefined)
    revisions.set(p.id, out.updatedAt)
    return out
  },
  /** the next save replaces whatever is stored (the server keeps a copy of it) */
  overwriteNext: (id: string) => { revisions.delete(id) },
  versions: (id: string) => req<ProjectVersion[]>('GET', `/api/projects/${id}/versions`),
  version: (id: string, v: string) => req<Project>('GET', `/api/projects/${id}/versions/${v}`),
  deleteProject: (id: string) => req('DELETE', `/api/projects/${id}`),
  duplicateProject: (id: string) => req<Project>('POST', `/api/projects/${id}/duplicate`),

  listMedia: () => req<MediaAsset[]>('GET', '/api/media'),
  ensureSfx: () => req<MediaAsset[]>('POST', '/api/sfx/ensure'),
  getMedia: (id: string) => req<MediaAsset>('GET', `/api/media/${id}`),
  deleteMedia: (id: string) => req('DELETE', `/api/media/${id}`),
  patchMedia: (id: string, patch: { name?: string; folder?: string }) => req<MediaAsset>('PATCH', `/api/media/${id}`, patch),
  uploadMedia(files: File[], onProgress?: (p: number) => void): Promise<{ media: MediaAsset[]; errors: { name: string; error: string }[] }> {
    return new Promise((resolve, reject) => {
      const fd = new FormData()
      files.forEach((f) => fd.append('file', f))
      const xhr = new XMLHttpRequest()
      xhr.open('POST', '/api/media')
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total)
      xhr.onload = () => {
        let data: any = {}
        try { data = JSON.parse(xhr.responseText) } catch { /* ignore */ }
        if (xhr.status >= 200 && xhr.status < 300) resolve(data)
        else if (data?.errors) resolve({ media: [], errors: data.errors })
        else reject(new ApiError(xhr.status, data?.error ?? 'Upload failed'))
      }
      xhr.onerror = () => reject(new ApiError(0, 'Network error during upload'))
      xhr.send(fd)
    })
  },

  templates: {
    list: () => req<Template[]>('GET', '/api/templates'),
    save: (t: Template) => req<Template>('POST', '/api/templates', t),
    rename: (id: string, name: string) => req<Template>('PATCH', `/api/templates/${id}`, { name }),
    remove: (id: string) => req('DELETE', `/api/templates/${id}`),
  },

  job: (id: string) => req<JobInfo>('GET', `/api/jobs/${id}`),
  cancelJob: (id: string) => req('POST', `/api/jobs/${id}/cancel`),
  startExport: (projectId: string, options: ExportOptions, project: Project) => req<ExportRecord>('POST', `/api/projects/${projectId}/export`, { options, project }),
  exports: () => req<ExportRecord[]>('GET', '/api/exports'),
  deleteExport: (id: string) => req('DELETE', `/api/exports/${id}`),

  audio: {
    preview: (b: { project: Project; start: number; duration?: number; loudness?: number | null }) => req<{ job: JobInfo }>('POST', '/api/audio/preview', b),
  },
  ai: {
    transcribe: (b: { project: Project; clipIds?: string[]; language: string; provider: string; range?: { start: number; end: number }; verbatim?: boolean }) => req<{ job: JobInfo }>('POST', '/api/ai/transcribe', b),
    providers: () => req<{ id: string; label: string; available: boolean; note: string }[]>('GET', '/api/ai/providers'),
    removeBackground: (b: { project: Project; clipId: string; range?: { from: number; to: number } }) => req<{ job: JobInfo }>('POST', '/api/ai/remove-background', b),
    detect: (b: { project: Project; clipId: string }) => req<{ job: JobInfo }>('POST', '/api/ai/detect', b),
    reframe: (b: { project: Project; clipId: string; zoom?: number; subject?: 'auto' | 'face' | 'person'; smooth?: 'calm' | 'normal' | 'snappy' }) => req<{ job: JobInfo }>('POST', '/api/ai/reframe', b),
    enhance: (b: { project: Project; clipId: string }) => req<{ job: JobInfo }>('POST', '/api/ai/enhance', b),
    matchLook: (b: { project: Project; clipId: string; referenceMediaId: string; strength: number }) => req<{ job: JobInfo }>('POST', '/api/ai/match-look', b),
    silence: (b: { project: Project; clipIds?: string[]; minSilence?: number; thresholdDb?: number; pad?: number }) => req<{ job: JobInfo }>('POST', '/api/ai/silence', b),
    background: (b: { prompt: string; width: number; height: number }) => req<{ job: JobInfo }>('POST', '/api/ai/background-image', b),
    assistant: (b: { message: string; project: Project; selection: string[]; playhead: number; history: { role: 'user' | 'assistant'; text: string }[] }) =>
      req<{ message: string; commands: Command[]; rejected: string[] }>('POST', '/api/ai/assistant', b),
  },
}
