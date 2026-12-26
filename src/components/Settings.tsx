import React, { useEffect, useState } from 'react'
import { api, type KeyStatus } from '../api'
import { useEditor } from '../store/editor'
import { Modal } from './ui'

const KEYS: { name: KeyStatus['name']; label: string; for: string; url: string }[] = [
  { name: 'GEMINI_API_KEY', label: 'Gemini API key', for: 'Virello assistant, Sinhala captions, AI backgrounds', url: 'https://aistudio.google.com/apikey' },
  { name: 'OPENAI_API_KEY', label: 'OpenAI API key', for: 'Whisper captions (best for English)', url: 'https://platform.openai.com/api-keys' },
]

/** Where API keys are typed in, so nobody has to edit a file. */
export const SettingsDialog: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [status, setStatus] = useState<KeyStatus[]>([])
  const [typed, setTyped] = useState<Partial<Record<KeyStatus['name'], string>>>({})
  useEffect(() => { api.keys().then(setStatus).catch((e) => useEditor.getState().toast('error', e.message)) }, [])
  const save = async (patch: typeof typed, done: string) => {
    try { setStatus(await api.saveKeys(patch)); setTyped({}); useEditor.getState().toast('success', done) }
    catch (e) { useEditor.getState().toast('error', (e as Error).message) }
  }
  return (
    <Modal title="Settings" onClose={onClose}>
      <div className="col" style={{ gap: 14 }}>
        <div className="faint" style={{ fontSize: 12 }}>You do not need a key to edit and export. Add one only for the features listed. Claude and ChatGPT chat use your own sign-in instead.</div>
        {KEYS.map((k) => {
          const s = status.find((x) => x.name === k.name)
          return (
            <label key={k.name} className="col" style={{ gap: 5 }}>
              <span className="row" style={{ justifyContent: 'space-between' }}><b>{k.label}</b>{s?.set ? <span className="badge ok">Saved ····{s.ends}{s.source === 'env' ? ' (.env)' : ''}</span> : <span className="badge">Not set</span>}</span>
              <span className="faint" style={{ fontSize: 11.5 }}>{k.for}. <a href={k.url} target="_blank" rel="noreferrer">Get a key</a></span>
              <span className="row" style={{ gap: 6 }}>
                <input className="input" type="password" autoComplete="off" spellCheck={false} placeholder={s?.set ? 'Paste a new key to replace it' : 'Paste your key'} value={typed[k.name] ?? ''} onChange={(e) => setTyped({ ...typed, [k.name]: e.target.value })} />
                {s?.source === 'app' && <button type="button" className="btn sm ghost" onClick={() => save({ [k.name]: '' }, 'Key removed')}>Remove</button>}
              </span>
            </label>
          )
        })}
        <div className="faint" style={{ fontSize: 11 }}>Keys are stored as plain text in your data folder on this computer and sent only to their own service.</div>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" onClick={onClose}>Close</button>
          <button className="btn primary" disabled={!Object.values(typed).some((v) => v?.trim())} onClick={() => save(Object.fromEntries(Object.entries(typed).filter(([, v]) => v?.trim())), 'Saved')}>Save</button>
        </div>
      </div>
    </Modal>
  )
}
