import React, { useCallback, useEffect, useRef, useState } from 'react'
import type { MediaAsset } from '@shared/types'
import { api } from '../api'
import { useEditor } from '../store/editor'
import { MEDIA_DRAG_TYPE } from './Timeline'
import { Modal, Progress, fmtBytes, fmtDur } from './ui'
import * as Ic from './icons'
import { useScreenRecorder } from '../lib/screenRecorder'

const KINDS = [['all', 'All'], ['video', 'Video'], ['audio', 'Audio'], ['image', 'Images'], ['lut', 'LUTs']] as const

export const MediaPanel: React.FC = () => {
  const media = useEditor((s) => s.media)
  const toast = useEditor((s) => s.toast)
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>('all')
  const [folder, setFolder] = useState('All media')
  const [uploading, setUploading] = useState<number | null>(null)
  const [over, setOver] = useState(false)
  const [errors, setErrors] = useState<{ name: string; error: string }[]>([])
  const [editing, setEditing] = useState<MediaAsset | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const screen = useScreenRecorder()

  const all = Object.values(media).filter((m): m is MediaAsset => !!m && m.kind !== 'matte' && !m.parentId).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const folders = ['All media', ...new Set(all.map((m) => m.folder).filter((f) => f !== 'All media'))]
  const list = all.filter((m) => (kind === 'all' || m.kind === kind) && (folder === 'All media' || m.folder === folder))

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

  return (
    <>
      <div className="panel-head"><h2>Media library</h2>
        <button className="btn sm primary" onClick={() => input.current?.click()}><Ic.Upload size={14} />Import</button>
        <input ref={input} type="file" hidden multiple accept="video/*,audio/*,image/*,.cube,.mkv,.mov" onChange={(e) => { upload([...(e.target.files ?? [])]); e.target.value = '' }} />
      </div>
      <div className="panel-body" onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); setOver(false); upload([...e.dataTransfer.files]) } }}>
        <div className={`drop ${over ? 'over' : ''}`} onClick={() => input.current?.click()} style={{ cursor: 'pointer', marginBottom: 12 }}>
          {uploading !== null ? <div className="col"><span>Uploading… {Math.round(uploading * 100)}%</span><Progress value={uploading} /></div>
            : <><Ic.Upload size={20} /><div style={{ marginTop: 4 }}>Drop video, audio, images or .cube LUTs</div><div className="faint" style={{ fontSize: 11 }}>MP4 · MOV · WebM · MKV · MP3 · WAV · PNG · JPG</div></>}
        </div>
        {errors.map((e) => <div className="note err" key={e.name} style={{ marginBottom: 6 }}><b>{e.name}</b>: {e.error}</div>)}
        <button className={`btn ${screen.recording ? 'danger' : ''}`} style={{ width: '100%', justifyContent: 'center', marginBottom: 12, ...(screen.recording ? { borderColor: 'var(--err)', color: 'var(--err)' } : {}) }}
          onClick={() => (screen.recording ? screen.stop() : screen.start())}>{screen.recording ? '■ Stop recording' : '● Record screen'}</button>
        <div className="chips" style={{ marginBottom: 8 }}>{KINDS.map(([k, l]) => <button key={k} className={`chip ${kind === k ? 'active' : ''}`} onClick={() => setKind(k)}>{l}</button>)}</div>
        {folders.length > 1 && <div className="chips" style={{ marginBottom: 10 }}>{folders.map((f) => <button key={f} className={`chip ${folder === f ? 'active' : ''}`} onClick={() => setFolder(f)}>📁 {f}</button>)}</div>}
        {list.length === 0 && <div className="empty">{all.length ? 'Nothing matches this filter.' : 'Your library is empty. Import clips to begin.'}</div>}
        <div className="media-grid">
          {list.map((m) => (
            <div key={m.id} className="media-card" draggable={m.kind !== 'lut'} onDragStart={(e) => { e.dataTransfer.setData(MEDIA_DRAG_TYPE, m.id); e.dataTransfer.effectAllowed = 'copy' }}
              onDoubleClick={() => addToTimeline(m)} title={`${m.name}\n${m.width ? `${m.width}×${m.height} · ` : ''}${fmtBytes(m.size)}`}>
              <div className="thumb" style={m.thumbUrl ? { backgroundImage: `url(${m.thumbUrl})` } : undefined}>
                {!m.thumbUrl && (m.kind === 'audio' ? <Ic.Music size={26} /> : m.kind === 'lut' ? <Ic.Palette size={26} /> : <Ic.Film size={26} />)}
                {m.duration > 0 && <span className="dur">{fmtDur(m.duration)}</span>}
                {m.kind === 'video' && m.meta?.proxyStatus !== 'ready' && m.meta?.proxyStatus !== 'none' && <span className="badge warn" style={{ position: 'absolute', left: 5, top: 5 }}>{m.meta?.proxyStatus === 'failed' ? 'no proxy' : 'preparing…'}</span>}
                <div className="acts">
                  <button className="btn sm icon" title="Add to timeline" onClick={(e) => { e.stopPropagation(); addToTimeline(m) }}><Ic.Plus size={13} /></button>
                  <button className="btn sm icon" title="Rename / folder" onClick={(e) => { e.stopPropagation(); setEditing(m) }}>✎</button>
                  <button className="btn sm icon danger" title="Delete" onClick={async (e) => { e.stopPropagation(); if (!confirm(`Delete “${m.name}” from the library?`)) return; try { await api.deleteMedia(m.id); const mm = { ...useEditor.getState().media }; delete mm[m.id]; useEditor.setState({ media: mm }) } catch (err) { toast('error', (err as Error).message) } }}><Ic.Trash size={13} /></button>
                </div>
              </div>
              <div className="meta"><div className="name">{m.name}</div><div className="faint" style={{ fontSize: 10.5 }}>{m.kind}{m.width ? ` · ${m.width}×${m.height}` : ''}{m.fps ? ` · ${Math.round(m.fps)}fps` : ''}</div></div>
            </div>
          ))}
        </div>
      </div>
      {editing && <EditMedia m={editing} onClose={() => setEditing(null)} />}
    </>
  )
}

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
