// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { create } from 'zustand'
import type { Command } from '@shared/commands'
import { api, type ChatProvider } from '../api'
import { useEditor } from './editor'

export interface ChatMsg { role: 'user' | 'ai'; text: string; by?: ChatProvider; commands?: Command[]; rejected?: string[]; status?: 'pending' | 'applied' | 'dismissed' | 'running'; results?: string[] }

const saved = (): ChatProvider => { try { const v = localStorage.getItem('virello.chatProvider'); return v === 'claude' || v === 'codex' ? v : 'gemini' } catch { return 'gemini' } }

interface ChatState {
  open: boolean; busy: boolean; provider: ChatProvider; msgs: ChatMsg[]; projectId: string | null
  setOpen(open: boolean): void
  setProvider(p: ChatProvider): void
  /** the conversation belongs to one project */
  forProject(id: string): void
  clear(): void
  patch(i: number, patch: Partial<ChatMsg>): void
  send(text: string): Promise<void>
}

/** Kept outside the panel, so closing it loses neither the conversation nor an answer that is on its way. */
export const useChat = create<ChatState>((set, get) => ({
  open: false, busy: false, provider: saved(), msgs: [], projectId: null,
  setOpen(open) { set({ open }) },
  setProvider(provider) { set({ provider }); try { localStorage.setItem('virello.chatProvider', provider) } catch { /* private window */ } },
  forProject(id) { if (get().projectId !== id) set({ projectId: id, msgs: [], busy: false }) },
  clear() { useEditor.setState({ ghost: null }); set({ msgs: [], busy: false }) },
  patch(i, patch) { set({ msgs: get().msgs.map((m, k) => (k === i ? { ...m, ...patch } : m)) }) },
  async send(text) {
    const s = useEditor.getState()
    const { msgs, provider, projectId } = get()
    const mine: ChatMsg = { role: 'user', text }
    set({ msgs: [...msgs, mine], busy: true })
    let answer: ChatMsg
    try {
      const history = msgs.slice(-8).map((m) => ({ role: m.role === 'user' ? ('user' as const) : ('assistant' as const), text: m.text.slice(0, 2000) }))
      const r = await api.ai.assistant({ message: text.slice(0, 2000), project: s.project!, selection: s.selection, playhead: s.playhead, history, provider })
      answer = { role: 'ai', by: provider, text: r.message, commands: r.commands, rejected: r.rejected, status: r.commands.length ? 'pending' : undefined }
    } catch (e) { answer = { role: 'ai', by: provider, text: `⚠️ ${(e as Error).message}` } }
    // another project, or a new chat, was opened while waiting
    if (get().projectId !== projectId || !get().msgs.includes(mine)) return
    set({ msgs: [...get().msgs, answer], busy: false })
  },
}))
