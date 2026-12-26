// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { clipEnd } from '@shared/timeline'
import type { MediaAsset } from '@shared/types'
import { api } from '../api'
import { useEditor } from '../store/editor'
import { MEDIA_DRAG_TYPE } from './Timeline'
import { InfoTip, Modal, Progress, fmtBytes, fmtDur } from './ui'
import * as Ic from './icons'
import { useScreenRecorder } from '../lib/screenRecorder'

const KINDS = [['all', 'All'], ['video', 'Video'], ['audio', 'Audio'], ['image', 'Images'], ['lut', 'LUTs']] as const

type Sort = 'new' | 'name' | 'duration' | 'size'
const SORTS: [Sort, string][] = [['new', 'Newest'], ['name', 'Name'], ['duration', 'Longest'], ['size', 'Largest']]
const compare: Record<Sort, (a: MediaAsset, b: MediaAsset) => number> = {
  new: (a, b) => b.createdAt.localeCompare(a.createdAt),
  name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }),
  duration: (a, b) => b.duration - a.duration,
  size: (a, b) => b.size - a.size,
}
type View = 'grid' | 'list'
const pref = <T extends string>(key: string, allowed: readonly T[]): T => { try { const v = localStorage.getItem(key) as T; return allowed.includes(v) ? v : allowed[0] } catch { return allowed[0] } }
const remember = (key: string, v: string) => { try { localStorage.setItem(key, v) } catch { /* private mode */ } }
const KindIcon: React.FC<{ kind: MediaAsset['kind']; size: number }> = ({ kind, size }) => (kind === 'audio' ? <Ic.Music size={size} /> : kind === 'lut' ? <Ic.Palette size={size} /> : kind === 'image' ? <Ic.Image size={size} /> : <Ic.Film size={size} />)
const details = (m: MediaAsset) => [m.width ? `${m.width}×${m.height}` : m.kind, m.fps ? `${Math.round(m.fps)}fps` : '', fmtBytes(m.size)].filter(Boolean).join(' · ')

async function removeMedia(m: MediaAsset) {
  await api.deleteMedia(m.id)
  const media = { ...useEditor.getState().media }
  delete media[m.id]
  useEditor.setState({ media })
}
/** Places several items one after another from the playhead. */
function addInOrder(items: MediaAsset[]) {
  for (const m of items.filter((x) => x.kind !== 'lut')) {
    const s = useEditor.getState()
    s.addAtPlayhead(m.id)
    const id = useEditor.getState().selection[0]
    const added = useEditor.getState().project!.clips.find((c) => c.id === id)
    if (added) useEditor.getState().seek(clipEnd(added))
  }
}

export const MediaPanel: React.FC = () => {
  const media = useEditor((s) => s.media)
  const toast = useEditor((s) => s.toast)
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>('all')
  const [folder, setFolder] = useState('All media')
  const [uploading, setUploading] = useState<number | null>(null)
  const [over, setOver] = useState(false)
  const [errors, setErrors] = useState<{ name: string; error: string }[]>([])
  const [editing, setEditing] = useState<MediaAsset | null>(null)
  const [find, setFind] = useState('')
  const [sort, setSort] = useState<Sort>(() => pref('virello.mediaSort', ['new', 'name', 'duration', 'size']))
  const [view, setView] = useState<View>(() => pref('virello.mediaView', ['grid', 'list']))
  const [unused, setUnused] = useState(false)
  const [picked, setPicked] = useState<Set<string> | null>(null) // null = not selecting
  const [preview, setPreview] = useState<MediaAsset | null>(null)
  const clips = useEditor((s) => s.project!.clips)
  const input = useRef<HTMLInputElement>(null)
  const screen = useScreenRecorder()

  const all = Object.values(media).filter((m): m is MediaAsset => !!m && m.kind !== 'matte' && !m.parentId).sort(compare[sort])
  const folders = ['All media', ...new Set(all.map((m) => m.folder).filter((f) => f !== 'All media'))]
  const uses = new Map<string, number>()
  for (const c of clips) for (const id of [c.mediaId, c.grade.lut?.mediaId, c.backdrop?.mediaId, c.reversed?.mediaId]) if (id) uses.set(id, (uses.get(id) ?? 0) + 1)
  const q = find.trim().toLowerCase()
  const list = all.filter((m) => (kind === 'all' || m.kind === kind) && (folder === 'All media' || m.folder === folder) && (!unused || !uses.has(m.id)) && (!q || m.name.toLowerCase().includes(q)))
  const chosen = picked ? all.filter((m) => picked.has(m.id)) : []
  const toggle = (id: string) => setPicked((cur) => { const n = new Set(cur); if (!n.delete(id)) n.add(id); return n })

  // poll media whose proxy is still being built
  useEffect(() => {
    const pending = all.filter((m) => m.kind === 'video' && (m.meta?.proxyStatus === 'pending' || m.meta?.proxyStatus === 'building'))
    if (!pending.length) return
    const t = setInterval(async () => { for (const m of pending) { try { useEditor.getState().upsertMedia(await api.getMedia(m.id)) } catch { /* ignore */ } } }, 2000)
    return () => clearInterval(t)
  }, [all.map((m) => `${m.id}:${m.meta?.proxyStatus}`).join(',')]) // eslint-disable-line

  const upload = useCallback(async (files: File[]) => {
    if (!files.length) return
    setErrors([]); setUploading(0)
    try {
      const res = await api.uploadMedia(files, setUploading)
      useEditor.getState().upsertMedia(res.media)
      if (res.errors.length) setErrors(res.errors)
      if (res.media.length) toast('success', `Imported ${res.media.length} file${res.media.length > 1 ? 's' : ''}`)
    } catch (e) { toast('error', (e as Error).message) }
    setUploading(null)
  }, [toast])

  const addToTimeline = (m: MediaAsset) => useEditor.getState().addAtPlayhead(m.id)

  const remove = async (items: MediaAsset[]) => {
    if (!confirm(items.length === 1 ? `Delete “${items[0].name}” from the library?` : `Delete ${items.length} files from the library?`)) return
    const failed: { name: string; error: string }[] = []
    for (const m of items) { try { await removeMedia(m) } catch (err) { failed.push({ name: m.name, error: (err as Error).message }) } }
    setErrors(failed)
    setPicked((cur) => cur && new Set())
  }
  const move = async () => {
    const to = prompt(`Move ${chosen.length} file${chosen.length > 1 ? 's' : ''} to folder:`, folder === 'All media' ? '' : folder)?.trim()
    if (to === undefined) return
    try { for (const m of chosen) useEditor.getState().upsertMedia(await api.patchMedia(m.id, { folder: to || 'All media' })) } catch (err) { toast('error', (err as Error).message) }
    setPicked(null)
  }

  return (
    <>
      <div className="panel-head"><h2>Media library</h2>
        <div className="row" style={{ gap: 4 }}>
          <InfoTip label="Media library">Drop video, audio, images or .cube LUTs anywhere on this panel (MP4, MOV, WebM, MKV, MP3, WAV, PNG, JPG). Drag a file onto the timeline or preview, or double-click to add it at the playhead.</InfoTip>
          <button className="btn sm primary" onClick={() => input.current?.click()}><Ic.Upload size={14} />Import</button>
        </div>
        <input ref={input} type="file" hidden multiple accept="video/*,audio/*,image/*,.cube,.mkv,.mov" onChange={(e) => { upload([...(e.target.files ?? [])]); e.target.value = '' }} />
      </div>
      <div className="panel-body" onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }}
        onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); setOver(false); upload([...e.dataTransfer.files]) } }}>
        <div className="tool-actions" style={{ marginBottom: 8 }}>
          <button className={`drop media-drop ${over ? 'over' : ''} ${all.length ? '' : 'big'}`} onClick={() => input.current?.click()}>
            {uploading !== null ? <span className="col grow" style={{ gap: 4 }}><span>Uploading… {Math.round(uploading * 100)}%</span><Progress value={uploading} /></span>
              : <><Ic.Upload size={all.length ? 14 : 20} /><span>{over ? 'Release to import' : 'Drop files here'}</span></>}
          </button>
          <button className={`btn media-record ${screen.recording ? 'danger' : ''}`} style={screen.recording ? { borderColor: 'var(--err)', color: 'var(--err)' } : undefined}
            onClick={() => (screen.recording ? screen.stop() : screen.start())}>{screen.recording ? '■ Stop recording' : '● Record screen'}</button>
        </div>
        {errors.map((e) => <div className="note err" key={e.name} style={{ marginBottom: 6 }}><b>{e.name}</b>: {e.error}</div>)}
        <input className="input" type="search" placeholder="Search media" aria-label="Search media" value={find} onChange={(e) => setFind(e.target.value)} />
        <div className="chips media-kinds">{KINDS.map(([k, l]) => <button key={k} className={`chip ${kind === k ? 'active' : ''}`} onClick={() => setKind(k)}>{l} <small>{k === 'all' ? all.length : all.filter((m) => m.kind === k).length}</small></button>)}</div>
        {folders.length > 1 && <div className="chips" style={{ marginBottom: 8 }}>{folders.map((f) => <button key={f} className={`chip ${folder === f ? 'active' : ''}`} onClick={() => setFolder(f)}>📁 {f}</button>)}</div>}
        <div className="row media-bar">
          <select className="select" aria-label="Sort by" value={sort} onChange={(e) => { setSort(e.target.value as Sort); remember('virello.mediaSort', e.target.value) }}>{SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <button className={`chip ${unused ? 'active' : ''}`} title="Only files that are not on the timeline" onClick={() => setUnused(!unused)}>Unused</button>
          <span className="grow" />
          <button className="btn ghost sm" onClick={() => { const v = view === 'grid' ? 'list' : 'grid'; setView(v); remember('virello.mediaView', v) }}>{view === 'grid' ? 'List' : 'Grid'}</button>
          <button className={`btn ghost sm ${picked ? 'active' : ''}`} disabled={!all.length} onClick={() => setPicked(picked ? null : new Set())}>{picked ? 'Done' : 'Select'}</button>
        </div>
        {picked && <div className="media-selection">
          <div className="row"><b className="grow">{chosen.length} selected</b><button className="btn ghost sm" onClick={() => setPicked(new Set(list.map((m) => m.id)))}>Select all shown</button></div>
          <div className="tool-actions">
            <button className="btn sm" disabled={!chosen.length} onClick={() => { addInOrder(chosen); setPicked(null) }}>Add</button>
            <button className="btn sm" disabled={!chosen.length} onClick={move}>Move</button>
            <button className="btn sm danger" disabled={!chosen.length} onClick={() => remove(chosen)}>Delete</button>
          </div>
        </div>}
        {list.length === 0 && <div className="empty">{all.length ? 'Nothing matches this filter.' : 'Your library is empty. Import clips to begin.'}</div>}
        <div className={view === 'grid' ? 'media-grid' : 'media-list'}>
          {list.map((m) => <MediaCard key={m.id} m={m} uses={uses.get(m.id) ?? 0} selecting={!!picked} picked={!!picked?.has(m.id)} onPick={() => toggle(m.id)} onAdd={() => addToTimeline(m)} onPreview={() => setPreview(m)} onEdit={() => setEditing(m)} onDelete={() => remove([m])} />)}
        </div>
      </div>
      {preview && <PreviewMedia m={preview} onClose={() => setPreview(null)} />}
      {editing && <EditMedia m={editing} onClose={() => setEditing(null)} />}
    </>
  )
}

const MediaCard: React.FC<{ m: MediaAsset; uses: number; selecting: boolean; picked: boolean; onPick: () => void; onAdd: () => void; onPreview: () => void; onEdit: () => void; onDelete: () => void }> = ({ m, uses, selecting, picked, onPick, onAdd, onPreview, onEdit, onDelete }) => {
  const [hover, setHover] = useState(false)
  const status = m.meta?.proxyStatus
  const act = (fn: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); fn() }
  return (
    <div className={`media-card ${picked ? 'sel' : ''}`} draggable={m.kind !== 'lut' && !selecting} onDragStart={(e) => { e.dataTransfer.setData(MEDIA_DRAG_TYPE, m.id); e.dataTransfer.effectAllowed = 'copy' }}
      onClick={selecting ? onPick : undefined} onDoubleClick={selecting ? undefined : onAdd} onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)} title={`${m.name}\n${details(m)}`}>
      <div className="thumb">
        {m.thumbUrl ? <img src={m.thumbUrl} alt="" loading="lazy" decoding="async" draggable={false} /> : <KindIcon kind={m.kind} size={22} />}
        {hover && !selecting && m.kind === 'video' && status !== 'pending' && status !== 'building' && <video src={m.proxyUrl ?? m.url} muted autoPlay loop playsInline />}
        {m.duration > 0 && <span className="dur">{fmtDur(m.duration)}</span>}
        {uses > 0 && <span className="used" title={`On the timeline ${uses} time${uses > 1 ? 's' : ''}`}><Ic.Check size={10} />{uses}</span>}
        {m.kind === 'video' && status !== 'ready' && status !== 'none' && <span className="badge warn" style={{ position: 'absolute', left: 5, top: 5 }}>{status === 'failed' ? 'no proxy' : 'preparing…'}</span>}
        {selecting && <input type="checkbox" className="pick" checked={picked} readOnly aria-label={`Select ${m.name}`} />}
      </div>
      <div className="meta"><div className="name">{m.name}</div><div className="faint">{details(m)}</div></div>
      {!selecting && <div className="acts">
        <button className="btn sm icon" title="Add to timeline" aria-label="Add to timeline" onClick={act(onAdd)}><Ic.Plus size={13} /></button>
        {m.kind !== 'lut' && <button className="btn sm icon" title="Preview" aria-label="Preview" onClick={act(onPreview)}><Ic.Eye size={13} /></button>}
        <button className="btn sm icon" title="Rename / folder" aria-label="Rename or move" onClick={act(onEdit)}>✎</button>
        <button className="btn sm icon danger" title="Delete" aria-label="Delete" onClick={act(onDelete)}><Ic.Trash size={13} /></button>
      </div>}
    </div>
  )
}

const PreviewMedia: React.FC<{ m: MediaAsset; onClose: () => void }> = ({ m, onClose }) => (
  <Modal title={m.name} onClose={onClose} width={640}>
    {m.kind === 'video' ? <video className="media-preview" src={m.proxyUrl ?? m.url} controls autoPlay />
      : m.kind === 'audio' ? <audio style={{ width: '100%' }} src={m.url} controls autoPlay />
      : <img className="media-preview" src={m.url} alt={m.name} />}
    <div className="faint" style={{ fontSize: 11.5, marginTop: 8 }}>{details(m)}{m.duration ? ` · ${fmtDur(m.duration)}` : ''}</div>
  </Modal>
)

const EditMedia: React.FC<{ m: MediaAsset; onClose: () => void }> = ({ m, onClose }) => {
  const [name, setName] = useState(m.name)
  const [folder, setFolder] = useState(m.folder)
  return (
    <Modal title="Media details" onClose={onClose}>
      <div className="col" style={{ gap: 12 }}>
        <div><div className="label">Name</div><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div><div className="label">Folder</div><input className="input" value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="e.g. B-roll, Interviews" /></div>
        <div className="faint" style={{ fontSize: 11.5 }}>{m.kind} · {m.width ? `${m.width}×${m.height} · ` : ''}{m.duration ? `${m.duration.toFixed(2)}s · ` : ''}{fmtBytes(m.size)}{m.hasAudio ? ' · has audio' : ''}</div>
        <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" onClick={async () => { const u = await api.patchMedia(m.id, { name: name.trim() || m.name, folder: folder.trim() || 'All media' }); useEditor.getState().upsertMedia(u); onClose() }}>Save</button></div>
      </div>
    </Modal>
  )
}
