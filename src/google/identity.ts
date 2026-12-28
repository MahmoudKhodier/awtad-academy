import type { Lang } from '../core/types'

export type GoogleChallenge = {clientId: string, nonce: string, challenge: string}
export type GoogleActions = {
  begin: (code: string) => Promise<GoogleChallenge>
  verify: (challenge: string, credential: string) => Promise<boolean>
}

export type Identity = {
  initialize: (options: {
    client_id: string, nonce: string, ux_mode: 'popup', auto_select: false,
    callback: (response: {credential?: string}) => void
  }) => void
  renderButton: (host: HTMLElement, options: {
    type: 'standard', size: 'large', text: 'signin_with', theme: 'outline', locale: Lang, width: number
  }) => void
}

let loading: Promise<Identity> | undefined

// Only the explicit web opt-in reaches this loader. No One Tap, silent login or redirect.
function loadIdentity() {
  if (!loading) {
    loading = new Promise<Identity>((resolve, reject) => {
      const script = document.createElement('script')
      const fail = () => {
        clearTimeout(timer)
        script.remove()
        reject(new Error('GOOGLE_UNAVAILABLE'))
      }
      const timer = setTimeout(fail, 15000)
      script.async = true
      script.src = 'https://accounts.google.com/gsi/client'
      script.referrerPolicy = 'strict-origin'
      script.onerror = fail
      script.onload = () => {
        clearTimeout(timer)
        const id = (window as Window & {google?: {accounts?: {id?: Identity}}}).google?.accounts?.id
        if (id) resolve(id)
        else fail()
      }
      document.head.appendChild(script)
    }).catch(error => {
      loading = undefined
      throw error
    })
  }
  return loading
}

export async function showGoogleButton(
  host: HTMLElement, lang: Lang, code: string, actions: GoogleActions,
  signal: AbortSignal, finish: (failed: boolean) => void, load = loadIdentity,
) {
  if (signal.aborted || !host.isConnected) return
  const {clientId, nonce, challenge} = await actions.begin(code)
  if (signal.aborted || !host.isConnected) return
  if (!clientId || !nonce || !challenge) throw new Error('INVALID')
  const id = await load()
  if (signal.aborted || !host.isConnected) return

  // GIS retains its last callback. Drop the page's handler on cancellation,
  // unmount or first use, including when the code changes with a popup open.
  let receive: ((credential?: string) => void) | undefined = credential => {
    if (signal.aborted || !host.isConnected) return
    receive = undefined
    if (!credential) return finish(true)
    host.replaceChildren()
    // The session guard surfaces any rejection returned as false.
    void actions.verify(challenge, credential).then(() => finish(false), () => finish(true))
  }
  signal.addEventListener('abort', () => {
    receive = undefined
    host.replaceChildren()
  }, {once: true})
  id.initialize({
    client_id: clientId, nonce, ux_mode: 'popup', auto_select: false,
    callback: response => receive?.(response.credential),
  })
  id.renderButton(host, {
    type: 'standard', size: 'large', text: 'signin_with', theme: 'outline', locale: lang,
    width: Math.min(400, Math.floor(host.getBoundingClientRect().width)),
  })
}
