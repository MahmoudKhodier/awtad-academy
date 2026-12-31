// One command for a private, connected school on this computer. It builds the
// web app, creates the database and prints the first manager's activation link.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildWeb, webInputs } from '../web/build.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const usage = `npm run school -- [--name "Manager name"] [--login MOBILE] [--port 8787] [--data ABSOLUTE_FOLDER]
Starts a private school on this computer only. Use made-up records for a trial.`

export function dataFolder(env = process.env, platform = process.platform) {
  if (platform === 'win32' && env.LOCALAPPDATA) return join(env.LOCALAPPDATA, 'AwtadSchool')
  return join(env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'awtad-school')
}

/** Rebuild only when the app or the address changed. */
export function connectedWeb(origin, build = buildWeb) {
  const output = '.work/web-release/school/dist'
  const stamp = join(root, '.work', 'web-release', 'school', 'built.json')
  const wanted = JSON.stringify({ origin, inputs: webInputs() })
  if (existsSync(join(root, output, 'index.html')) && existsSync(stamp) && readFileSync(stamp, 'utf8') === wanted) return join(root, output)
  build(['--connected', '--dist', output], { ...process.env, EXPO_PUBLIC_AWTAD_API: origin })
  mkdirSync(dirname(stamp), { recursive: true })
  writeFileSync(stamp, wanted)
  return join(root, output)
}

export async function startSchool({ name = 'مدير الأكاديمية', login = 'admin', port = '8787', data = dataFolder() } = {}, { web = connectedWeb, log = console.log } = {}) {
  const number = Number(port)
  if (!Number.isInteger(number) || number < 0 || number > 65535 || !isAbsolute(data)) throw new Error(usage)
  await import('tsx')
  const { Store } = await import('../../server/store.ts')
  const { listAccounts, issueInvite, startManager } = await import('../../server/accounts.ts')
  const { createApi } = await import('../../server/http.ts')
  const { configuredBranches, repairBranches } = await import('../../server/branches.ts')
  const { serveSite } = await import('../../server/site.ts')
  const { groupCode } = await import('../../src/onboarding/activation.ts')
  const { phoneKey } = await import('../../src/onboarding/columns.ts')
  const { policiesReady } = await import('../../server/specialist.ts')
  await policiesReady
  const origin = 'http://localhost:' + number
  const directory = web(origin)
  mkdirSync(data, { recursive: true })
  const store = new Store(join(data, 'school.sqlite'), { create: true })
  try {
    repairBranches(store)
    const managers = listAccounts(store).filter(account => account.role === 'manager' && account.enabled)
    // Until a manager has chosen a password, every start prints a fresh link.
    const invite = !managers.length ? startManager(store, name.trim(), phoneKey(login) ?? login.trim()) :
      managers.some(account => account.active) ? undefined : store.transaction(() => issueInvite(store, managers[0].id, store.read(), null))
    const server = createApi(store, { branches: configuredBranches(process.env, store), origins: [origin], appUrl: origin + '/' })
    serveSite(server, directory)
    server.listen(number, '127.0.0.1')
    await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject) })
    log('\nAwtad: ' + origin + '\nData:  ' + data)
    if (invite) {
      log('\nافتح هذا الرابط مرة واحدة لاختيار كلمة مرور المدير:\nOpen this link once to choose the manager password:\n')
      log(origin + '/#activate/' + groupCode(invite.secret))
      log('\nاسم الدخول · Sign-in name: ' + invite.login)
    }
    log('\nللإيقاف اضغط Ctrl+C · Press Ctrl+C to stop.')
    const stop = () => new Promise(resolve => { server.close(() => { store.close(); resolve() }); server.closeAllConnections() })
    return { server, store, invite, stop }
  } catch (error) {
    store.close()
    throw error
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const { values } = parseArgs({ options: { name: { type: 'string' }, login: { type: 'string' }, port: { type: 'string' }, data: { type: 'string' }, help: { type: 'boolean' } } })
    if (values.help) console.log(usage)
    else {
      const school = await startSchool(values)
      for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => void school.stop())
    }
  } catch (error) {
    console.error(error.code === 'EADDRINUSE' ? 'The port is in use. Try: npm run school -- --port 8790' : error.message)
    process.exitCode = 1
  }
}
