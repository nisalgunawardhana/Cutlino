// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { nanoid } from 'nanoid'
import { LIMITS } from './config'

export type JobStatus = 'queued' | 'running' | 'done' | 'error' | 'cancelled'
export interface JobInfo {
  id: string
  kind: string
  label: string
  status: JobStatus
  progress: number
  message: string
  result?: unknown
  error?: string
  createdAt: string
  finishedAt?: string
}
type Lane = 'default' | 'export'
interface JobInternal extends JobInfo { controller: AbortController; run: (c: JobCtx) => Promise<unknown>; lane: Lane }
export interface JobCtx { signal: AbortSignal; progress: (p: number, msg?: string) => void; message: (m: string) => void }

const jobs = new Map<string, JobInternal>()
// Renders get their own lane so a long export never blocks (or is blocked by) AI jobs such as transcription — and two
// renders never fight over the CPU: they run one after another, in the order they were queued.
const queues: Record<Lane, string[]> = { default: [], export: [] }
const running: Record<Lane, number> = { default: 0, export: 0 }
const limitOf = (l: Lane) => (l === 'export' ? LIMITS.maxConcurrentExports : LIMITS.maxConcurrentJobs)

export function submitJob(kind: string, label: string, run: (c: JobCtx) => Promise<unknown>, opts: { id?: string; lane?: Lane; onFinish?: (j: JobInfo) => void } = {}): JobInfo {
  const job: JobInternal = { id: opts.id ?? nanoid(10), kind, label, status: 'queued', progress: 0, message: 'Queued', createdAt: new Date().toISOString(), controller: new AbortController(), run, lane: opts.lane ?? 'default' }
  jobs.set(job.id, job)
  queues[job.lane].push(job.id)
  ;(job as any).onFinish = opts.onFinish
  pump()
  return pub(job)
}

function pump() {
  for (const lane of ['default', 'export'] as Lane[]) {
    const queue = queues[lane]
    while (running[lane] < limitOf(lane) && queue.length) {
      const id = queue.shift()!
      const job = jobs.get(id)
      if (!job || job.status !== 'queued') continue
      running[lane]++
      job.status = 'running'; job.message = 'Starting…'
      job.run({
        signal: job.controller.signal,
        progress: (p, msg) => { job.progress = Math.max(0, Math.min(1, p)); if (msg) job.message = msg },
        message: (m) => { job.message = m },
      }).then((res) => {
        if (job.controller.signal.aborted) { job.status = 'cancelled'; job.message = 'Cancelled' } else { job.status = 'done'; job.progress = 1; job.result = res; job.message = 'Done' }
      }).catch((e) => {
        if (job.controller.signal.aborted) { job.status = 'cancelled'; job.message = 'Cancelled' }
        else { job.status = 'error'; job.error = e instanceof Error ? e.message : String(e); job.message = 'Failed' }
      }).finally(() => {
        job.finishedAt = new Date().toISOString(); running[lane]--
        try { (job as any).onFinish?.(pub(job)) } catch { /* ignore */ }
        pump()
        // keep finished jobs for 30 min
        setTimeout(() => jobs.delete(job.id), 30 * 60_000).unref()
      })
    }
  }
}

/** 1-based place in the waiting line of its lane (0 = running or finished). */
export function queuePosition(id: string): number {
  const j = jobs.get(id)
  if (!j || j.status !== 'queued') return 0
  return queues[j.lane].filter((x) => jobs.get(x)?.status === 'queued').indexOf(id) + 1
}

const pub = (j: JobInternal): JobInfo => { const { controller: _c, run: _r, lane: _l, ...rest } = j; void _c; void _r; void _l; return { ...rest } }
export const getJob = (id: string) => { const j = jobs.get(id); return j ? pub(j) : null }
export const listJobs = () => [...jobs.values()].map(pub).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
export function cancelJob(id: string): boolean {
  const j = jobs.get(id)
  if (!j) return false
  j.controller.abort()
  if (j.status === 'running') j.message = 'Cancelling…'
  if (j.status === 'queued') { j.status = 'cancelled'; j.message = 'Cancelled'; j.finishedAt = new Date().toISOString() }
  return true
}
