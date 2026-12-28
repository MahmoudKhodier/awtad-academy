import { useEffect, useState } from 'react'
import type { Release } from './state'

// package.mjs installs the small recovery script outside the Metro bundle so
// the previous web release remains reachable even if this bundle can't start.
declare global {
  interface Window {
    awtadUpdates?: Release & { mounted: () => void }
  }
}

export function useAppUpdates() {
  useEffect(() => { window.awtadUpdates?.mounted() }, [])
}

function snapshot(): Release {
  // The packager supplies the public version without bundling app.json and its native-only asset paths.
  const version=typeof document!=='undefined' && document.querySelector<HTMLMetaElement>('meta[name="awtad-version"]')?.content || '—'
  if (typeof window === 'undefined') return {version, phase:'unsupported'}
  const client = window.awtadUpdates
  if (!client) return {version, phase:location.protocol === 'file:' ? 'portable' : 'unsupported'}
  return {...client, version:version + ' · ' + client.version.slice(0, 8)}
}

export function useRelease() {
  const [release, setRelease] = useState(snapshot)
  useEffect(() => {
    const read = () => setRelease(snapshot())
    window.addEventListener('awtad-update', read)
    read()
    return () => window.removeEventListener('awtad-update', read)
  }, [])
  return release
}
