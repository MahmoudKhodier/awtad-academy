const assert = require('node:assert/strict')
const {setImmediate: nextTurn} = require('node:timers/promises')
const {apiFor} = require('../src/core/client.ts')
const {StaleData} = require('../src/core/records.ts')

// Only substitute dependencies while importing the hook. Each mount gets its own
// React slots, storage and API, even when two sessions share a demo database.
function importSession(mocks) {
  const id = require.resolve('../src/core/session.ts')
  const previous = new Map([[id, require.cache[id]]])
  try {
    delete require.cache[id]
    for (const [name, exports] of Object.entries(mocks)) {
      const path = require.resolve(name)
      previous.set(path, require.cache[path])
      require.cache[path] = {id:path, filename:path, loaded:true, exports}
    }
    return require(id).useSession
  } finally {
    for (const [path, prior] of previous) {
      if (prior) require.cache[path] = prior
      else delete require.cache[path]
    }
  }
}

async function mount(t, {api, token, role, local = {}}) {
  const slots = [], effects = []
  let index
  const react = {
    useState(initial) {
      const i = index++
      if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial
      return [slots[i], value => {
        slots[i] = typeof value === 'function' ? value(slots[i]) : value
      }]
    },
    useRef(value) {
      return slots[index++] ??= {current:value}
    },
    useEffect(effect, deps) {
      const i = index++
      const prev = slots[i]
      if (prev && deps.every((d,k) => Object.is(d,prev.deps[k]))) return
      effects.push(() => {
        prev?.cleanup?.()
        slots[i] = {deps, cleanup:effect()}
      })
    },
  }
  const prefs = new Map([['awtad.lang','en'], ['awtad.demo.role.v1',role]])
  const device = {
    restoreToken: async () => token,
    saveToken: async value => { token = value },
    ...local,
  }
  const useSession = importSession({
    react,
    '@react-native-async-storage/async-storage': {
      getItem: async key => prefs.get(key) ?? null,
      setItem: async (key,value) => { prefs.set(key,value) },
    },
    '../src/core/client.ts': {demo:!api, api},
    '../src/core/local.ts': device,
  })
  function render() {
    index = 0
    const output = useSession()
    for (const effect of effects.splice(0)) effect()
    return output
  }
  t.after(() => { for (const slot of slots) slot?.cleanup?.() })
  render()
  await nextTurn() // All boot storage and scripted fetch promises resolve in memory.
  assert.equal(render().ready, true)
  return {get current() { return render() }, get token() { return token }}
}

function demoStore(initial) {
  let data = initial
  const attempts = []
  return {
    get data() { return data },
    attempts,
    loadLocal: async () => structuredClone(data),
    storeLocal: async (next, expected) => {
      attempts.push(expected)
      if (expected !== data.revision) throw new StaleData()
      data = structuredClone(next)
    },
  }
}

// Exercise the real client's HTTP status handling, JSON validation and headers.
function scriptedApi(t, ...responses) {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, {headers, body}) => {
    const name = new URL(url).pathname.slice('/api/'.length)
    if (name === 'health') return Response.json({ok:true})
    calls.push({name, auth:headers.Authorization, body:body && JSON.parse(body)})
    const reply = await responses.shift()
    if (reply instanceof Error) throw reply
    return reply instanceof Response ? reply : Response.json(reply)
  })
  return {api:apiFor('http://127.0.0.1'), calls}
}

module.exports = {mount, demoStore, scriptedApi}
