// Real Expo web client and API. Only the two synthetic HTTPS origins are routed.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { closeSync, mkdirSync, openSync, readFileSync, realpathSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'

delete process.env.PWDEBUG
delete process.env.DEBUG
const { base, openBrowser, root, settle } = await import('./harness.mjs')
const scratch = join(root, '.work', 'connected-qa')
const output = '.work/web-release/connected-qa/dist'
const api = 'https://school-api.invalid/api/'
const origin = new URL(base).origin
const entry = base + 'index.html'
const methods = { health: 'GET', login: 'POST', state: 'GET', save: 'POST', logout: 'POST', push: 'POST' }

function build(name, args) {
  const log = join(scratch, name + '.log')
  // Metro can reuse a transformed client.ts with the demo's empty API origin.
  // Give this build its own cache so connected and normal exports stay separate.
  const temp = join(scratch, 'tmp')
  mkdirSync(temp, { recursive: true })
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(EXPO_PUBLIC_|AWTAD_)/i.test(key)))
  const fd = openSync(log, 'w')
  try {
    const result = spawnSync(process.execPath, args, {
      cwd: root, windowsHide: true, stdio: ['ignore', fd, fd],
      env: { ...env, TEMP: temp, TMP: temp, TMPDIR: temp, CI: '1',
        EXPO_OFFLINE: '1', EXPO_NO_TELEMETRY: '1', EXPO_NO_DOTENV: '1',
        EXPO_NO_CLIENT_ENV_VARS: '0', EXPO_PUBLIC_AWTAD_API: new URL(api).origin },
    })
    if (result.error) throw result.error
    assert.equal(result.status, 0, name + ' failed. See ' + log)
  } finally { closeSync(fd) }
}

assert.ok(process.argv.length === 2 || (process.argv.length === 3 && process.argv[2] === '--reuse'),
  'Usage: node tools/web/connected.mjs [--reuse]')
mkdirSync(scratch, { recursive: true })
// Expo replaces its entire output directory on each export.
const dist = resolve(realpathSync(root), output)
if (!process.argv.includes('--reuse')) mkdirSync(dist, { recursive: true })
assert.equal(realpathSync(dist), dist, 'Refusing a redirected export directory')
if (!process.argv.includes('--reuse')) {
  build('export', ['node_modules/expo/bin/cli', 'export', '--platform', 'web', '--max-workers', '1', '--output-dir', output])
  build('package', ['tools/web/package.mjs', '--dist', output])
}
const html = readFileSync(join(dist, 'index.html'), 'utf8')
const bundle = html.match(/src="(?:\.\/)?(_expo\/static\/js\/web\/index-[a-f0-9]{32}\.js)\?v=[a-f0-9]{20}"/)?.[1]
assert.ok(bundle && readFileSync(join(dist, bundle), 'utf8').includes(new URL(api).origin),
  'Expected the packaged connected export. Run again without --reuse.')

// Load the TypeScript service only once the memory-intensive build has exited.
await import('tsx')
const { createSeed, emptyAcademy } = await import('../../src/core/seed.ts')
const { startSandbox } = await import('../../server/testing.ts')
const { people, students } = createSeed()
const seed = { ...emptyAcademy(), people, students }
const child = students.find(s => s.id === 's1')
const sibling = students.find(s => s.id === 's2')
const profileLabel = student => 'Student profile · ' + student.nameEn + ' · ' + student.code
const note = 'Read the first two verses slowly.'
const question = 'Where can I find the weekly reading?'
const answer = 'Open Study plan from the family menu.'
const errors = []
const payloads = new WeakMap()

async function connect(browser, sandbox) {
  // Install the routes before the first navigation, including the boot health call.
  const context = await browser.newContext({ viewport: { width: 1280, height: 850 },
    timezoneId: 'Africa/Cairo', locale: 'en-GB', serviceWorkers: 'block', acceptDownloads: false })
  await context.routeWebSocket(/.*/, socket => {
    errors.push('Unexpected WebSocket')
    return socket.close()
  })
  await context.route('**/*', async route => {
    const req = route.request()
    const url = req.url()
    try {
      if (url.startsWith(base) && req.method() === 'GET') {
        const asset = decodeURIComponent(new URL(url).pathname.slice(new URL(base).pathname.length))
        const file = resolve(dist, asset)
        assert.ok(file.startsWith(dist + sep) && realpathSync(file).startsWith(dist + sep), 'Invalid packaged asset')
        return await route.fulfill({ path: file })
      }
      const name = url.slice(api.length)
      assert.ok(url.startsWith(api) && Object.hasOwn(methods, name) &&
        [methods[name], 'OPTIONS'].includes(req.method()), 'Unexpected network request')
      if (req.method() !== 'OPTIONS') {
        const authenticated = ['state', 'save', 'logout', 'push'].includes(name)
        assert.equal(!!req.headers().authorization, authenticated, 'Unexpected authorization state for ' + name)
        if (name === 'push') {
          const input = req.postDataJSON()
          assert.ok(input?.action === 'status' && Object.keys(input).length === 1, 'Only a push status check is allowed')
        }
      }
      // Only a known path is copied. The socket destination always comes from startSandbox.
      const response = await route.fetch({ url: sandbox.url + '/api/' + name, maxRedirects: 0, timeout: 15000 })
      try {
        assert.equal(response.headers()['access-control-allow-origin'], origin, 'Missing school CORS response')
        assert.equal(response.headers()['cache-control'], 'no-store')
        // The client throws on a 401 without consuming its body. Reading that body
        // via Chromium's response.json() can wait forever. Inspect the HTTP copy.
        if (req.method() !== 'OPTIONS') {
          const { token, ...payload } = await response.json()
          payloads.set(req, payload)
        }
        await route.fulfill({ response })
      } finally { await response.dispose() }
    } catch (error) {
      const target = url.startsWith(base) ? 'packaged asset' : url.startsWith(api) ? 'school API' : 'blocked origin'
      errors.push(error instanceof assert.AssertionError ? error.message : 'Could not serve ' + target)
      await route.abort('blockedbyclient')
    }
  })
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  page.on('pageerror', error => errors.push('Page error ' + error.name))
  page.on('console', msg => {
    if (msg.type() === 'error' && !(msg.location().url === api + 'login' && /Failed to load resource.*401/.test(msg.text())))
      errors.push('Unexpected browser console error')
  })
  await page.addInitScript(() => localStorage.setItem('awtad.lang', 'en'))
  const health = await call(page, 'health', () => page.goto(entry))
  assert.ok(health.ok && !health.emailLogin && !health.googleLogin)
  await guest(page)
  return page
}

async function call(page, name, action, status = 200) {
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url() === api + name && r.request().method() === methods[name]),
    action(),
  ])
  assert.equal(response.status(), status, 'Unexpected /api/' + name + ' status')
  return payloads.get(response.request())
}

const side = (page, name) => page.getByTestId('side-' + name)
const main = page => page.getByTestId('main-scroll')
const button = (page, name) => main(page).getByRole('button', { name, exact: true })
const show = (page, value) => main(page).getByText(value, { exact: true }).waitFor()

async function privateStorage(page) {
  const clean = await page.evaluate(async () =>
    localStorage.length === 1 && localStorage.getItem('awtad.lang') === 'en' &&
    !sessionStorage.length && !(await indexedDB.databases()).length && !(await caches.keys()).length)
  assert.ok(clean && !(await page.context().cookies()).length, 'Unexpected persistent browser data')
}

async function guest(page) {
  await side(page, 'login').waitFor()
  await show(page, 'Student sign-in')
  await settle(page)
  assert.equal(await side(page, 'today').count(), 0)
  assert.equal(await page.getByTestId('demo-roles').count(), 0)
  const text = await page.locator('body').textContent()
  for (const value of [note, question, answer, ...students.map(s => s.nameEn), ...people.map(p => p.nameEn)]) {
    assert.ok(!text.includes(value), 'Account information still displayed to visitor')
  }
  await privateStorage(page)
}

const roles = {
  p1: ['Student and family', 'Study plan', ['Students', 'Family requests', 'Staff']],
  t1: ['Teacher', 'Students', ['My requests', 'Family requests', 'Staff']],
  a1: ['Coordinator', 'Family requests', ['Study plan', 'My requests', 'Staff']],
}

async function signIn(page, sandbox, id) {
  const { code, password, role } = sandbox.credentials.get(id)
  const [label, allowed, hidden] = roles[id]
  await side(page, 'login').click()
  await button(page, new RegExp('^' + label + ' ')).click()
  await page.getByLabel('Mobile or account code', { exact: true }).fill(code)
  const field = page.getByLabel('Password', { exact: true })
  const submit = () => button(page, 'Sign in').click()
  if (id === 'p1') {
    await field.fill('invalid-fixture')
    assert.equal((await call(page, 'login', submit, 401)).code, 'UNAUTHORIZED')
    await page.getByTestId('session-feedback').getByText('Check the details or sign in again.').waitFor()
    assert.equal(await side(page, 'today').count(), 0)
    assert.equal(sandbox.store.db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 0)
  }
  // Avoid including Playwright's fill argument in failures.
  await field.fill(password).catch(() => { throw new Error('Cannot fill the test password') })
  const { actor, data } = await call(page, 'login', submit)
  assert.equal(actor.id, id)
  assert.equal(actor.role, role)
  await side(page, 'today').waitFor()
  assert.equal(await page.getByTestId('session-feedback').count(), 0)
  await side(page, 'tools').click()
  await button(page, allowed).waitFor()
  for (const item of hidden) assert.equal(await button(page, item).count(), 0, role + ' sees ' + item)
  await privateStorage(page)
  return data
}

async function settings(page, withPush = true) {
  const open = () => side(page, 'settings').click()
  if (!withPush) {
    await open()
    await button(page, 'Sign out').waitFor()
    assert.equal(await page.getByTestId('push-settings').count(), 0)
    return
  }
  const status = await call(page, 'push', open)
  assert.deepEqual(status, { enabled: false })
  await page.getByTestId('push-status').filter({ hasText: 'The academy hasn’t enabled notifications for this app yet.' }).waitFor()
  assert.equal(await page.getByTestId('push-toggle').count(), 0)
}

async function refresh(page) {
  await settings(page)
  const { data } = await call(page, 'state', () => button(page, 'Refresh records').click())
  await page.getByText('Up to date', { exact: true }).waitFor()
  return data
}

async function signOut(page, sandbox, id) {
  await settings(page, id !== 'a1')
  await call(page, 'logout', () => button(page, 'Sign out').click())
  assert.equal(sandbox.store.db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE account_id = ?').get(id).n, 0)
  await guest(page)
  await page.goBack()
  await guest(page)
  await call(page, 'health', () => page.reload())
  await guest(page)
}

async function exercise(browser, sandbox) {
  const family = await connect(browser, sandbox)
  const initial = await signIn(family, sandbox, 'p1')
  assert.deepEqual(initial.students.map(s => s.id).sort(), ['s1', 's2'])
  await side(family, 'plan').click()
  await show(family, 'No readings assigned yet')
  console.log('Passed invalid login, family access and empty plan')

  const staff = await connect(browser, sandbox)
  const roster = await signIn(staff, sandbox, 't1')
  assert.ok(roster.students.every(s => s.teacherId === 't1' && !s.email))
  await side(staff, 'roster').click()
  await button(staff, profileLabel(child)).waitFor()
  assert.equal(await button(staff, profileLabel(sibling)).count(), 0)
  await button(staff, profileLabel(child)).click()
  await button(staff, 'Plan').click()
  await button(staff, 'Add task').click()
  await button(staff, 'Today').click()
  await staff.getByLabel('To ayah', { exact: true }).fill('2')
  await staff.getByLabel('Notes for the student').fill(note)
  await call(staff, 'save', () => button(staff, 'Save task · ' + child.nameEn).click())
  await show(staff, note)
  const [task] = sandbox.store.read().plan
  assert.equal(task.studentId, 's1')
  assert.equal(task.note, note)
  assert.deepEqual(task.passage, { surah: 1, from: 1, to: 2 })
  assert.equal(task.done, false)

  await show(family, 'No readings assigned yet')
  assert.deepEqual((await refresh(family)).plan, [task])
  await side(family, 'plan').click()
  await show(family, note)
  await call(family, 'save', () => button(family, /^Mark done ·/).click())
  await button(family, /^Undo completion ·/).waitFor()
  assert.deepEqual(sandbox.store.read().plan, [{ ...task, done: true }])
  console.log('Passed teacher publication, family refresh and completion of the same task')

  await side(family, 'request').click()
  await button(family, 'Contact the office').click()
  await family.getByLabel('Your question for the office').fill(question)
  await call(family, 'save', () => button(family, 'Send question to office').click())
  await show(family, 'Pending review')
  const [ticket] = sandbox.store.read().tickets
  assert.equal(ticket.kind, 'support')
  assert.equal(ticket.status, 'pending')
  assert.equal(ticket.message, question)
  assert.equal(ticket.submittedBy, 'p1')
  assert.equal(ticket.studentId, task.studentId)
  const teacher = await refresh(staff)
  assert.deepEqual(teacher.plan, [{ ...task, done: true }])
  assert.deepEqual(teacher.tickets, [])
  await side(staff, 'roster').click()
  await button(staff, profileLabel(child)).click()
  await show(staff, 'Completed tasks · 1/1')
  await signOut(staff, sandbox, 't1')
  console.log('Passed teacher progress, support request privacy and teacher sign-out')

  const office = await signIn(staff, sandbox, 'a1')
  assert.deepEqual(office.tickets, [ticket])
  await side(staff, 'requests').click()
  await button(staff, 'Review request').click()
  await show(staff, question)
  await staff.getByLabel('Reply visible to the family').fill(answer)
  await call(staff, 'save', () => button(staff, 'Save reply and close').click())
  await show(staff, answer)
  await signOut(staff, sandbox, 'a1')
  await show(family, 'Pending review')
  const { tickets } = await refresh(family)
  assert.equal(tickets[0].id, ticket.id)
  assert.equal(tickets[0].status, 'approved')
  assert.equal(tickets[0].handledBy, 'a1')
  assert.equal(tickets[0].response, answer)
  await side(family, 'request').click()
  await button(family, /^View reply ·/).click()
  await show(family, 'Answered')
  await show(family, answer)
  assert.equal(await button(family, 'Cancel request').count(), 0)
  await signOut(family, sandbox, 'p1')
  assert.equal(sandbox.store.revision(), initial.revision + 4)
  assert.equal(sandbox.store.db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 0)
  console.log('Passed coordinator reply, family history, sign-out and visitor privacy')
}

const sandbox = await startSandbox(seed, [origin])
try {
  assert.match(sandbox.url, /^http:\/\/127\.0\.0\.1:\d+$/)
  const browser = await openBrowser()
  try { await exercise(browser, sandbox) }
  finally { await browser.close() }
} finally {
  await sandbox.close()
  if (errors.length) console.error(errors)
}
assert.equal(errors.length, 0, 'Browser or routing errors occurred')
console.log('Connected QA passed with no unexpected requests')
