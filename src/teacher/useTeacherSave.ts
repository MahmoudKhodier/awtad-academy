import { useLayoutEffect, useRef, useState } from 'react'
import type { Mutation } from '../core/types'
import { useTeacher } from './shared'

/** The shell owns persistence and shows the specific error. Keep the form and
 * its actions tied to this visit, including before the busy prop updates. */
export function useTeacherSave() {
  const { busy, save: persist, t } = useTeacher()
  const [status, setStatus] = useState<'ready' | 'saving' | 'failed'>('ready')
  const pending = useRef(false)
  const current = useRef<symbol | null>(null)
  const render = Symbol()
  useLayoutEffect(() => {
    current.current = render
    return () => { current.current = null }
  })

  async function save(changes: Mutation[]) {
    if (busy || pending.current || current.current !== render) return false
    pending.current = true
    setStatus('saving')
    let saved = false
    try {
      saved = await persist(changes)
    } catch {
      // Leave the form intact even if a transport rejects instead of returning false.
    } finally {
      pending.current = false
      if (current.current) setStatus(saved ? 'ready' : 'failed')
    }
    // Successful writes can replace the snapshot. Only leaving this form
    // invalidates its success message and navigation.
    return saved && current.current !== null
  }

  const failure = status === 'failed' && t('تعذّر تأكيد الحفظ. راجع البيانات ثم حاول مرة أخرى.',
    'Could not confirm the save. Check your entries and try again.')
  return { busy: busy || status === 'saving', failure, save, clearFailure: () => setStatus('ready') }
}
