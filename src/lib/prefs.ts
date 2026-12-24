import { useCallback, useState } from 'react'

/** Small per-browser preference (localStorage, always safe to fail). */
export function usePref<T>(key: string, initial: T): [T, (v: T) => void] {
  const [val, setVal] = useState<T>(() => { try { const raw = localStorage.getItem(`virello.${key}`); return raw === null ? initial : (JSON.parse(raw) as T) } catch { return initial } })
  const set = useCallback((v: T) => { setVal(v); try { localStorage.setItem(`virello.${key}`, JSON.stringify(v)) } catch { /* private mode */ } }, [key])
  return [val, set]
}
