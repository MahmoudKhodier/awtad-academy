import { readdirSync, realpathSync, readFileSync, statSync } from 'node:fs'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import { extname, isAbsolute, join } from 'node:path'
import { check } from './errors.ts'

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.webp': 'image/webp',
}

/** Serve one packaged web build beside /api, so a school needs a single address.
 * Files are listed once at startup. A request can only name an entry in that list. */
export function serveSite(server: Server, directory: string) {
  check(isAbsolute(directory) && statSync(join(directory, 'index.html'), {throwIfNoEntry: false})?.isFile(),
    'AWTAD_WEB_DIR must be the absolute path of a packaged web build.')
  const root = realpathSync(directory)
  const files = new Map<string, {path: string, type: string}>()
  for (const item of readdirSync(root, {recursive: true, withFileTypes: true})) {
    const type = types[extname(item.name).toLowerCase()]
    if (!item.isFile() || item.name.startsWith('.') || !type) continue
    const path = join(item.parentPath, item.name)
    files.set('/' + path.slice(root.length + 1).replaceAll('\\', '/'), {path, type})
  }
  const api = server.listeners('request') as ((req: IncomingMessage, res: ServerResponse) => void)[]
  server.removeAllListeners('request')
  server.on('request', (req, res) => {
    const path = (req.url ?? '').split('?', 1)[0]
    if (path === '/api' || path.startsWith('/api/')) {
      for (const listener of api) listener.call(server, req, res)
      return
    }
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Frame-Options', 'DENY')
    let name = path
    try { name = decodeURIComponent(path) } catch { /* not a file name */ }
    const file = files.get(name === '/' ? '/index.html' : name)
    if (!file || req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(file ? 405 : 404, {'Content-Type': 'text/plain; charset=utf-8'}).end('Not found')
      return
    }
    try {
      const body = readFileSync(file.path)
      // Hashed bundles never change. The page and worker must always be current.
      res.writeHead(200, {'Content-Type': file.type, 'Content-Length': body.length,
        'Cache-Control': name.startsWith('/_expo/') || name.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'})
      res.end(req.method === 'HEAD' ? undefined : body)
    } catch {
      res.writeHead(500, {'Content-Type': 'text/plain; charset=utf-8'}).end('Unavailable')
    }
  })
  return files.size
}
