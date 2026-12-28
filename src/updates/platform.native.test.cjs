const assert = require('node:assert/strict')
const {test} = require('node:test')
const React = require('react')
const {renderToStaticMarkup} = require('react-dom/server')

test('Settings keeps a failed Expo fetch retryable across remounts and prevents duplicate downloads', async t => {
  const dev = Object.getOwnPropertyDescriptor(globalThis, '__DEV__')
  Object.defineProperty(globalThis, '__DEV__', {value:false, configurable:true})
  t.after(() => { if (dev) Object.defineProperty(globalThis, '__DEV__', dev); else delete globalThis.__DEV__ })
  function substitute(name, exports) {
    const id = require.resolve(name), prior = require.cache[id]
    if (exports) require.cache[id] = {id, filename:id, loaded:true, exports}
    else delete require.cache[id]
    t.after(() => { if (prior) require.cache[id] = prior; else delete require.cache[id] })
  }
  const sdk = {currentlyRunning:{updateId:'old'}, isStartupProcedureRunning:true, isUpdatePending:false}
  const download = Promise.withResolvers()
  let checks = 0, fetches = 0
  substitute('expo-constants', {expoConfig:{version:'1.0'}})
  substitute('expo-updates', {
    isEnabled:true, runtimeVersion:'compatible', useUpdates:() => sdk,
    async checkForUpdateAsync() {
      checks++
      return {isAvailable:true, isRollBackToEmbedded:false, manifest:{runtimeVersion:'compatible'}}
    },
    async fetchUpdateAsync() {
      fetches++
      if (fetches === 1) await download.promise
      // SDK 54 sets isUpdatePending even for DownloadComplete with no new manifest.
      sdk.isUpdatePending = true
      if (fetches > 1) sdk.downloadedUpdate = {type:'new', updateId:'next'}
      return {isNew:fetches > 1, isRollBackToEmbedded:false}
    },
  })
  let check
  substitute('../ui', {
    c:{}, useLayout:() => ({ar:false,t:(_, english) => english}),
    Card:({children}) => children, Txt:({children}) => React.createElement('p', null, children),
    Button({disabled, label, onPress}) {
      if (!disabled) check = onPress
      return React.createElement('button', {disabled}, label)
    },
  })
  substitute('./platform.native.ts')
  substitute('./platform.ts', require('./platform.native.ts'))
  substitute('./index.tsx')
  const {UpdateSettings} = require('./index.tsx')
  function render() {
    check = undefined
    return renderToStaticMarkup(React.createElement(UpdateSettings))
  }
  assert.match(render(), /Checking for updates/)
  assert.equal(check, undefined)
  sdk.isStartupProcedureRunning = false
  render()
  const press = check
  const pending = press()
  await press()
  assert.equal(checks, 1)
  assert.equal(fetches, 1)
  assert.match(render(), /Downloading the update/)
  assert.equal(check, undefined)
  download.resolve()
  await pending
  assert.match(render(), /Update failed/)
  assert.equal(typeof check, 'function')
  await check()
  assert.match(render(), /Update ready/)
  assert.equal(check, undefined)
  assert.equal(fetches, 2)
})
