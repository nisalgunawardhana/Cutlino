// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { create } from 'zustand'
import { api } from '../api'
import { useEditor } from '../store/editor'

/** Screen capture → media library → placed on the timeline at the playhead. Lives outside the panel so switching tabs keeps recording. */
export const useScreenRecorder = create<{ recording: boolean; start(): Promise<void>; stop(): void }>((set) => {
  let recorder: MediaRecorder | null = null
  return {
    recording: false,
    async start() {
      const { toast } = useEditor.getState()
      try {
        // some systems can't capture sound with the screen — record the picture alone then
        const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true }).catch((e: Error) => {
          if (e.name !== 'NotReadableError') throw e
          return navigator.mediaDevices.getDisplayMedia({ video: true })
        })
        const mr = new MediaRecorder(stream)
        const chunks: BlobPart[] = []
        const at = useEditor.getState().playhead
        mr.ondataavailable = (e) => e.data.size && chunks.push(e.data)
        mr.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop())
          set({ recording: false })
          const file = new File(chunks, `Screen ${new Date().toLocaleTimeString().replace(/:/g, '-')}.webm`, { type: 'video/webm' })
          try {
            toast('info', 'Saving the screen recording…')
            const res = await api.uploadMedia([file])
            if (res.errors.length) throw new Error(res.errors[0].error)
            useEditor.getState().upsertMedia(res.media)
            useEditor.getState().addAtPlayhead(res.media[0].id, at)
          } catch (e) { toast('error', `Screen recording failed: ${(e as Error).message}`) }
        }
        // the browser's own "Stop sharing" button ends the track
        stream.getVideoTracks()[0].addEventListener('ended', () => mr.state !== 'inactive' && mr.stop())
        recorder = mr
        mr.start(1000)
        set({ recording: true })
      } catch (e) {
        if ((e as Error).name !== 'NotAllowedError') toast('error', `Screen recording unavailable: ${(e as Error).message}`)
      }
    },
    stop() { if (recorder?.state !== 'inactive') recorder?.stop() },
  }
})
