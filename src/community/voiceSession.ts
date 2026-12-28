import { recordingSeconds, voiceInfo, type Clip } from './voiceFormat'

export type Finish = (keep: boolean) => Promise<Clip | undefined>
export type Begin = (cancelled: () => boolean, interrupt: () => void) => Promise<Finish>
export type Phase = 'idle' | 'preparing' | 'recording' | 'stopping'
export type RecordingState = { phase: Phase; clip?: Clip; error?: 'permission' | 'interrupted' | 'record' }

/** A session owns one permission request and one recorder, including late async completions. */
export class VoiceSession {
  private phase: Phase = 'idle'
  private cancelled = false
  private timer?: ReturnType<typeof setTimeout>
  private finish?: Finish
  private readonly notify: (state: RecordingState) => void

  constructor(notify: (state: RecordingState) => void) {
    this.notify = notify
  }

  async start(begin: Begin) {
    if (this.cancelled || this.phase !== 'idle') return
    this.phase = 'preparing'
    this.notify({ phase: this.phase })
    try {
      const finish = await begin(() => this.cancelled, () => this.interrupt())
      if (this.cancelled) {
        await finish(false)
        return
      }
      this.finish = finish
      this.phase = 'recording'
      this.timer = setTimeout(() => { void this.stop() }, recordingSeconds * 1000)
      this.notify({ phase: this.phase })
    } catch (error) {
      if (!this.cancelled) {
        this.cancelled = true
        this.notify({ phase: 'idle', error: error instanceof Error && error.message === 'permission' ? 'permission' : 'record' })
      }
    }
  }

  async stop() {
    if (!this.finish || this.cancelled) return
    clearTimeout(this.timer)
    const finish = this.finish
    this.finish = undefined
    this.phase = 'stopping'
    this.notify({ phase: this.phase })
    try {
      const clip = await finish(true)
      if (!clip || !voiceInfo(clip.voice)) throw new Error('record')
      if (!this.cancelled) this.notify({ phase: 'idle', clip })
    } catch {
      if (!this.cancelled) this.notify({ phase: 'idle', error: 'record' })
    } finally {
      this.cancelled = true
    }
  }

  interrupt(silent = false) {
    if (this.cancelled) return
    this.cancelled = true
    clearTimeout(this.timer)
    const finish = this.finish
    this.finish = undefined
    if (finish) void finish(false).catch(() => {})
    if (!silent) this.notify({ phase: 'idle', error: 'interrupted' })
  }
}
