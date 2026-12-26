// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React, { useEffect, useState } from 'react'
import { api, type KeyStatus } from '../api'
import { useEditor } from '../store/editor'
import { Modal } from './ui'

const KEYS: { name: KeyStatus['name']; label: string; url: string }[] = [
  { name: 'GEMINI_API_KEY', label: 'Gemini', url: 'https://aistudio.google.com/apikey' },
  { name: 'OPENAI_API_KEY', label: 'OpenAI', url: 'https://platform.openai.com/api-keys' },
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
  const changed = Object.values(typed).some((v) => v?.trim())
  return (
    <Modal title="Settings" onClose={onClose} width={440}>
      <form className="settings" onSubmit={(e) => { e.preventDefault(); if (changed) void save(Object.fromEntries(Object.entries(typed).filter(([, v]) => v?.trim())), 'Saved') }}>
        <h3>API keys</h3>
        {KEYS.map((k) => {
          const s = status.find((x) => x.name === k.name)
          return (
            <div key={k.name} className="key-field">
              <div className="key-head">
                <label htmlFor={k.name}>{k.label}</label>
                {s?.set && <span className="key-on">Added</span>}
                <span className="grow" />
                {s?.source === 'app' && <button type="button" className="link" onClick={() => save({ [k.name]: '' }, 'Key removed')}>Remove</button>}
                <a href={k.url} target="_blank" rel="noreferrer">Get key ↗</a>
              </div>
              <input id={k.name} className="input" type="password" autoComplete="off" spellCheck={false} placeholder={s?.set ? `••••••••••••${s.ends}` : 'Enter API key'} value={typed[k.name] ?? ''} onChange={(e) => setTyped({ ...typed, [k.name]: e.target.value })} />
            </div>
          )
        })}
        <div className="settings-foot">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn primary" disabled={!changed}>Save</button>
        </div>
      </form>
    </Modal>
  )
}
