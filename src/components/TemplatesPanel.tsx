import React, { useEffect, useRef, useState } from 'react'
import { ALL_PARTS, TemplateSchema, applyTemplate, captureTemplate, describeCapture, type Template, type TemplateParts } from '@shared/templates'
import { platformById } from '@shared/formats'
import { api } from '../api'
import { useEditor } from '../store/editor'
import { ensureSfx } from '../lib/aiJobs'
import { Section, Toggle } from './ui'

const PART_LABELS: [keyof TemplateParts, string][] = [['captions', 'Caption style'], ['grade', 'Colour & light'], ['titles', 'Titles / hooks'], ['layers', 'Colour layers & flash'], ['sfx', 'Sound effects'], ['format', 'Video format']]

const summary = (t: Template) => {
  const n = (k: string) => t.clips.filter((c) => c.kind === k).length
  return [t.captions && 'captions', t.grade && 'colour', n('title') && `${n('title')} title`, n('layer') + n('fx') && `${n('layer') + n('fx')} layer`, n('sfx') && `${n('sfx')} sound`, t.format && (platformById(t.format)?.label ?? t.format)].filter(Boolean) as string[]
}

export const TemplatesPanel: React.FC = () => {
  const project = useEditor((s) => s.project)!
  const media = useEditor((s) => s.media)
  const selection = useEditor((s) => s.selection)
  const [list, setList] = useState<Template[]>([])
  const [name, setName] = useState('')
  const [parts, setParts] = useState<TemplateParts>(ALL_PARTS)
  const [applyParts, setApplyParts] = useState<TemplateParts>(ALL_PARTS)
  const [titleText, setTitleText] = useState('')
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const toast = useEditor.getState().toast
  const refresh = () => api.templates.list().then(setList).catch((e) => toast('error', e.message))
  useEffect(() => { void refresh() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const have = describeCapture(project, media)

  const save = async () => {
    const nm = name.trim()
    if (!nm) return toast('error', 'Give the template a name')
    const t = captureTemplate(project, media, nm, parts, selection.find((id) => project.clips.find((c) => c.id === id)?.type === 'video'))
    if (!t.captions && !t.grade && !t.clips.length && !t.format) return toast('error', 'Nothing to save — tick at least one thing this project has')
    setBusy(true)
    try { await api.templates.save(t); setName(''); await refresh(); toast('success', `Saved template “${nm}”`) } catch (e) { toast('error', (e as Error).message) }
    setBusy(false)
  }
  const apply = async (t: Template) => {
    if (applyParts.sfx && t.clips.some((c) => c.kind === 'sfx')) await ensureSfx().catch(() => {})
    const s = useEditor.getState()
    const r = applyTemplate(s.project!, t, s.media, { parts: applyParts, titleText: titleText.trim() || undefined })
    if (!r.applied.length) return toast('error', r.skipped[0] ? `Nothing applied: ${r.skipped[0]}` : 'Nothing to apply with these options')
    s.mutate(() => r.project) // one undo step
    toast('success', `Applied “${t.name}”: ${r.applied.join(', ')}${r.skipped.length ? ` · skipped ${r.skipped.length}` : ''}`)
    r.skipped.forEach((x) => toast('info', `Skipped: ${x}`))
  }
  const download = (t: Template) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(t, null, 2)], { type: 'application/json' })); a.download = `${t.name.replace(/[^\w-]+/g, '_')}.virello-template.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000) }
  const importFile = async (f: File) => {
    try {
      const parsed = TemplateSchema.parse({ ...JSON.parse(await f.text()), id: `tpl_${Math.random().toString(36).slice(2, 10)}` })
      await api.templates.save(parsed); await refresh(); toast('success', `Imported “${parsed.name}”`)
    } catch { toast('error', 'That file is not a Virello template') }
  }
  const tick = (cur: TemplateParts, set: (p: TemplateParts) => void, k: keyof TemplateParts) => set({ ...cur, [k]: !cur[k] })

  return (
    <>
      <div className="panel-head"><h2>Templates</h2></div>
      <div className="panel-body">
        <div className="note">Save the look of this video — caption style, colour &amp; light, hook title, colour layers and sound effects — and apply it to any other video in one click (one undo step).</div>
        <Section title="Save this look">
          <input className="input" placeholder="Template name, e.g. Pink promo" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
          <div className="col" style={{ gap: 2 }}>
            {PART_LABELS.map(([k, label]) => {
              const count = k === 'captions' ? (have.captions ? 1 : 0) : k === 'grade' ? (have.grade ? 1 : 0) : k === 'format' ? (have.format ? 1 : 0) : (have as Record<string, unknown>)[k === 'titles' ? 'titles' : k] as number
              return <label key={k} className="row" style={{ gap: 8, opacity: count ? 1 : 0.5 }}><input type="checkbox" checked={parts[k] && !!count} disabled={!count} onChange={() => tick(parts, setParts, k)} /><span style={{ flex: 1 }}>{label}</span><span className="faint" style={{ fontSize: 11 }}>{k === 'format' ? (have.format ? platformById(have.format)?.label ?? have.format : 'not set') : count > 1 ? `${count} found` : count ? 'found' : 'none in this project'}</span></label>
            })}
          </div>
          <button className="btn primary" disabled={busy || !name.trim()} onClick={save}>Save template</button>
        </Section>
        <Section title="My templates" actions={<><button className="btn sm ghost" onClick={() => file.current?.click()}>Import</button><input ref={file} type="file" hidden accept=".json,application/json" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importFile(f) }} /></>}>
          {list.length === 0 && <div className="empty">No templates yet.</div>}
          <details style={{ marginBottom: 4 }}>
            <summary className="faint" style={{ cursor: 'pointer', fontSize: 12 }}>Apply options</summary>
            <div className="col" style={{ gap: 2, marginTop: 6 }}>
              {PART_LABELS.map(([k, label]) => <Toggle key={k} label={label} on={applyParts[k]} onChange={() => tick(applyParts, setApplyParts, k)} />)}
              <input className="input" placeholder="Replace the first title’s text with… (optional)" value={titleText} onChange={(e) => setTitleText(e.target.value)} />
            </div>
          </details>
          {list.map((t) => (
            <div key={t.id} className="note" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div className="row" style={{ justifyContent: 'space-between' }}><b>{t.name}</b><span className="faint" style={{ fontSize: 10.5 }}>{new Date(t.createdAt).toLocaleDateString()}</span></div>
              <div className="chips">{summary(t).map((x) => <span key={x} className="chip" style={{ cursor: 'default' }}>{x}</span>)}</div>
              <div className="row"><button className="btn sm primary" onClick={() => apply(t)}>Apply to this video</button><div className="grow" />
                <button className="btn sm ghost" onClick={() => { const n = prompt('Rename template', t.name)?.trim(); if (n) api.templates.rename(t.id, n).then(refresh).catch((e) => toast('error', e.message)) }}>Rename</button>
                <button className="btn sm ghost" onClick={() => download(t)}>Export</button>
                <button className="btn sm ghost danger" onClick={() => { if (confirm(`Delete template “${t.name}”?`)) api.templates.remove(t.id).then(refresh) }}>Delete</button></div>
            </div>
          ))}
        </Section>
      </div>
    </>
  )
}
