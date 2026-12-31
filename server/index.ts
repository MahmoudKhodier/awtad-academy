import { ApiError, check } from './errors.ts'
import { configuredBranches, repairBranches } from './branches.ts'
import { configuredMail } from './gmail.ts'
import { configuredPush } from './push.ts'
import { configuredIntegrations } from './integrations.ts'
import { configuredGoogle } from './google.ts'
import { policiesReady } from './specialist.ts'
import { createApi } from './http.ts'
import { serveSite } from './site.ts'
import { databasePath, Store } from './store.ts'

try {
  await policiesReady
  const port = Number(process.env.AWTAD_PORT ?? '8787')
  check(Number.isInteger(port) && port > 0 && port < 65536, 'Invalid AWTAD_PORT.')
  const mail = configuredMail(process.env)
  const store = new Store(databasePath())
  repairBranches(store)
  const server = createApi(store, {
    branches: configuredBranches(process.env, store),
    mailer: mail.mailer,
    push: configuredPush(process.env, mail.reminder),
    integrations: configuredIntegrations(process.env),
    google: configuredGoogle(process.env),
    appUrl: process.env.AWTAD_APP_URL || undefined,
    origins: process.env.AWTAD_ORIGINS?.split(',').map(s => s.trim()).filter(Boolean),
    trustProxy: process.env.AWTAD_TRUST_PROXY === '1',
  })
  if (process.env.AWTAD_WEB_DIR) serveSite(server, process.env.AWTAD_WEB_DIR)
  server.on('error', (error: NodeJS.ErrnoException) => {
    console.error('API listener error', error.code)
    store.close()
    process.exitCode = 1
  })
  server.listen(port, '127.0.0.1', () => console.log('Awtad API listening on 127.0.0.1:' + port))
  const stop = () => server.close(() => store.close())
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
} catch (error) {
  console.error(error instanceof ApiError ? error.message : 'Cannot start the Awtad API. Check the database and environment.')
  process.exitCode = 1
}
