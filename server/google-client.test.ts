import assert from 'node:assert/strict'
import { test } from 'node:test'
import { showGoogleButton, type GoogleActions, type Identity } from '../src/google/identity.ts'

// Synthetic widget and element. No browser, DOM, Google script or network.
function widget() {
  let initialized: Parameters<Identity['initialize']>[0] | undefined
  let rendered: Parameters<Identity['renderButton']>[1] | undefined
  const host = {
    isConnected:true, replaceChildren() { rendered = undefined }, getBoundingClientRect:() => ({width:224}),
  } as unknown as HTMLElement
  const id: Identity = {
    initialize(options) { initialized = options },
    renderButton(_, options) { rendered = options },
  }
  const config = {clientId:'synthetic', nonce:'nonce', challenge:'handle'}
  let loads = 0
  let attempts = 0
  let proofs = 0
  let finished = 0
  const actions: GoogleActions = {
    async begin(code) {
      ++attempts
      assert.equal(code,'student')
      return config
    },
    async verify(challenge, credential) {
      ++proofs
      return challenge === config.challenge && credential === 'synthetic'
    },
  }
  const controller = new AbortController()
  const show = () => showGoogleButton(host,'ar','student',actions,controller.signal,
    failed => { if (!failed) ++finished }, async () => { ++loads; return id })
  return {
    controller, show, respond:() => initialized?.callback({credential:'synthetic'}),
    state:() => ({attempts,loads,proofs,finished,initialized,rendered}),
  }
}

test('web login opens only on request and passes only public configuration and a fresh nonce to GIS', async () => {
  const page = widget()
  assert.equal(page.state().loads,0)
  await page.show()
  const {initialized,rendered,proofs} = page.state()
  assert.ok(initialized && rendered)
  assert.deepEqual(Object.keys(initialized).sort(),['auto_select','callback','client_id','nonce','ux_mode'])
  assert.equal(initialized.nonce,'nonce')
  assert.equal(initialized.client_id,'synthetic')
  assert.equal(initialized.auto_select,false)
  assert.equal(initialized.ux_mode,'popup')
  assert.equal(rendered.locale,'ar')
  assert.equal(rendered.width,224)
  assert.equal(proofs,0)
  page.respond()
  page.respond()
  await Promise.resolve()
  assert.equal(page.state().proofs,1)
  assert.equal(page.state().finished,1)
  assert.equal(page.state().rendered,undefined)
})

test('cancelling or changing the form invalidates pending web widget work and callbacks', async () => {
  const initial = widget()
  initial.controller.abort()
  await initial.show()
  assert.equal(initial.state().attempts,0)
  const loading = widget()
  const pending = loading.show()
  loading.controller.abort()
  await pending
  assert.equal(loading.state().loads,0)
  const open = widget()
  await open.show()
  open.controller.abort()
  open.respond()
  assert.equal(open.state().rendered,undefined)
  assert.equal(open.state().proofs,0)
})
