// Serveur de l'interface, réservé à ce PC. Il parle au nom de l'utilisateur.
import { readFile, readdir, stat } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { discoverProjects, type DiscoveredProject } from './discovery.ts'
import { FileTicketStore } from './file-store.ts'
import { writeAtomic } from './files.ts'
import { hiddenFilter, setHidden } from './hidden.ts'
import { TICKETS_DIR, identify } from './project-file.ts'
import { adopt, planAdoption, ruleState } from './rules.ts'
import { PRIORITIES, RuleError, StaleError, Tickets, type Priority } from './tickets.ts'

export const APP = 'gestion-projet-claude'
const WEB = join(import.meta.dirname, '..', 'web')
const FILES: Record<string, [file: string, type: string]> = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/texte.js': ['texte.js', 'text/javascript; charset=utf-8'],
  '/fonts/bricolage-grotesque-latin.woff2': ['fonts/bricolage-grotesque-latin.woff2', 'font/woff2'],
  '/fonts/bricolage-grotesque-latin-ext.woff2': ['fonts/bricolage-grotesque-latin-ext.woff2', 'font/woff2'],
}
const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store',
}
const COLORS = 8, BODY_MAX = 100_000

export interface WebOptions {
  /** Réglages propres à ce PC : couleurs et projets masqués. */
  data: string
  discover?: () => Promise<DiscoveredProject[]>
  pollMs?: number
  /** Délai entre deux recherches de projets, quand une page est ouverte. */
  rediscoverMs?: number
}
class HttpError extends Error { status: number; constructor(status: number, message: string) { super(message); this.status = status } }

export function createWebServer({ data, discover = discoverProjects, pollMs = 1200, rediscoverMs = 15_000 }: WebOptions): Server {
  const colorsFile = join(data, 'couleurs.json')
  let projects = discover(), discoveredAt = Date.now(), started = 0, applied = 0
  projects.catch(() => {})
  const listeners = new Set<ServerResponse>()
  /** L'ancienne liste sert jusqu'à l'arrivée de la nouvelle ; une recherche plus ancienne ne l'écrase pas. */
  const refresh = async () => {
    const n = ++started
    discoveredAt = Date.now()
    const found = await discover()
    if (n > applied) { applied = n; projects = Promise.resolve(found) }
  }

  // Un changement à la fois : deux adoptions simultanées prendraient la même clé.
  let queue: Promise<unknown> = Promise.resolve()
  const inTurn = <T>(action: () => Promise<T>): Promise<T> => { const next = queue.then(action, action); queue = next.catch(() => {}); return next }

  /** Chaque projet garde sa couleur ; un nouveau prend la moins utilisée. */
  const colorsOf = (ids: string[]) => inTurn(async () => {
    const colors: Record<string, number> = await readFile(colorsFile, 'utf8').then(JSON.parse).catch(() => ({}))
    const missing = ids.filter(id => !Number.isInteger(colors[id]))
    for (const id of missing) {
      const uses = Array<number>(COLORS).fill(0)
      Object.values(colors).forEach(c => { uses[c % COLORS]!++ })
      colors[id] = uses.indexOf(Math.min(...uses))
    }
    if (missing.length) await writeAtomic(colorsFile, JSON.stringify(colors, null, 2) + '\n')
    return colors
  })

  async function state() {
    const all = await projects
    const [colors, hidden, version] = await Promise.all([colorsOf(all.flatMap(p => p.project?.id ?? [])), hiddenFilter(data), webVersion()])
    return {
      version,
      projects: await Promise.all(all.map(async p => {
        const { tickets, problems } = p.project ? await new FileTicketStore(p.path, p.project).list() : { tickets: [], problems: [] }
        return {
          id: p.project?.id ?? null, key: p.project?.key ?? null, color: p.project ? colors[p.project.id]! % COLORS : null,
          name: p.name, path: p.path, hidden: hidden(p.path), lastSession: p.lastSession, git: p.git, trackers: p.trackers, error: p.projectError,
          rule: await ruleState(p.path).catch(() => 'foreign' as const), tickets, problems,
        }
      })),
    }
  }

  async function act(path: string, body: Record<string, unknown>): Promise<unknown> {
    const str = (name: string) => { const v = body[name]; if (typeof v !== 'string') throw new HttpError(400, `${name} manquant`); return v }
    const optional = (name: string) => (body[name] === undefined ? undefined : str(name))
    const priority = () => { const v = optional('priority'); if (v !== undefined && !PRIORITIES.includes(v as Priority)) throw new HttpError(400, 'priorité inconnue'); return v as Priority | undefined }

    if (path === '/api/discover') { await refresh(); return {} }
    if (path === '/api/hide') {
      if (typeof body.hidden !== 'boolean') throw new HttpError(400, 'hidden manquant')
      const wanted = str('path'), hidden = body.hidden
      if (!(await projects).some(p => p.path === wanted)) throw new HttpError(404, 'projet introuvable')
      await inTurn(() => setHidden(wanted, hidden, data))
      return {}
    }
    if (path === '/api/plan' || path === '/api/adopt') {
      return inTurn(async () => {
        const all = await projects, wanted = str('path'), p = all.find(x => x.path === wanted)
        if (!p) throw new HttpError(404, 'projet introuvable')
        const identity = identify(p, new Set(all.flatMap(x => x.project?.key ?? [])), optional('key')?.trim().toUpperCase() || undefined)
        if (path === '/api/plan') return { key: identity.key, ...(await planAdoption(p.path)) }
        const { migration } = await adopt(p.path, identity, p.trackers)
        await refresh()
        return { key: identity.key, migration: migration?.id ?? null }
      })
    }
    const [, projectId, id, action] = /^\/api\/projects\/([\w-]+)\/tickets(?:\/([A-Z]+-[0-9A-Z]+)\/(\w+))?$/.exec(path) ?? []
    const owner = (await projects).find(p => p.project && p.project.id === projectId)
    if (!owner?.project) throw new HttpError(404, 'introuvable')
    const tickets = new Tickets(new FileTicketStore(owner.path, owner.project), 'human')
    if (!id) return tickets.create({ title: str('title'), description: str('description'), priority: priority() })
    if (action === 'comment') return tickets.comment(id, str('message'))
    const seen = str('revision')
    switch (action) {
      case 'approve': return tickets.approve(id, seen)
      case 'sendBack': return tickets.sendBack(id, str('message'), seen)
      case 'close': return tickets.close(id, str('message'), seen)
      case 'undo': return tickets.undo(id, seen)
      case 'edit': return tickets.edit(id, { title: optional('title'), description: optional('description'), priority: priority() }, seen)
      default: throw new HttpError(404, 'introuvable')
    }
  }

  // Une lecture régulière plutôt qu'une surveillance du dossier : sous Windows, celle-ci gênerait git.
  async function signature(): Promise<string> {
    const all = await projects.catch(() => [])
    return JSON.stringify(await Promise.all(all.map(async p => {
      const folder = join(p.path, TICKETS_DIR), names = (await readdir(folder).catch(() => [])).filter(n => /\.(md|json)$/.test(n)).sort()
      return [p, await Promise.all(names.map(async n => { const s = await stat(join(folder, n)).catch(() => null); return [n, s?.mtimeMs, s?.size] }))]
    })))
  }
  const broadcast = () => listeners.forEach(l => l.write('data: change\n\n'))
  let last = '', polling = false
  const timer = setInterval(async () => {
    if (polling || !listeners.size) return
    polling = true
    try {
      if (Date.now() - discoveredAt > rediscoverMs) await refresh()
      const now = await signature()
      if (now !== last) { last = now; broadcast() }
    } catch { /* nouvel essai au prochain passage */ } finally { polling = false }
  }, pollMs)
  timer.unref()

  const server = createServer((req, res) => {
    handle(req, res).catch((e: Error) => {
      const status = e instanceof HttpError ? e.status : e instanceof StaleError ? 409 : e instanceof RuleError ? 400 : 500
      if (!res.headersSent) json(res, status, { error: e.message })
      else res.end()
    })
  })
  async function handle(req: IncomingMessage, res: ServerResponse) {
    // Une page web quelconque ne doit ni lire ni décider : adresse locale exigée, autre origine refusée.
    const { port } = server.address() as AddressInfo, host = req.headers.host
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) throw new HttpError(403, 'adresse refusée')
    if (req.headers.origin && req.headers.origin !== `http://${host}`) throw new HttpError(403, 'origine refusée')
    const path = new URL(req.url ?? '/', 'http://local').pathname
    if (req.method === 'POST') {
      if (!req.headers['content-type']?.startsWith('application/json')) throw new HttpError(415, 'JSON attendu')
      const result = await act(path, await readBody(req))
      json(res, 200, result)
      return broadcast()
    }
    if (req.method !== 'GET') throw new HttpError(405, 'méthode refusée')
    if (path === '/api/ping') return json(res, 200, { app: APP })
    if (path === '/api/state') return json(res, 200, await state())
    if (path === '/api/events') {
      res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/event-stream' })
      res.write('retry: 2000\n\n')
      listeners.add(res)
      res.on('close', () => listeners.delete(res))
      return
    }
    const file = Object.hasOwn(FILES, path) ? FILES[path] : undefined
    if (!file) throw new HttpError(404, 'introuvable')
    const content = await readFile(join(WEB, file[0]))
    res.writeHead(200, { ...HEADERS, 'Content-Type': file[1] }).end(content)
  }
  server.on('close', () => clearInterval(timer))
  return server
}

/** Change quand l'interface est mise à jour : les pages ouvertes se rechargent alors. */
const webVersion = async () => (await Promise.all(Object.values(FILES).map(async ([f]) => (await stat(join(WEB, f))).mtimeMs))).join('-')

const json = (res: ServerResponse, status: number, value: unknown) => { res.writeHead(status, { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(value)) }

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size > BODY_MAX) throw new HttpError(413, 'texte trop long')
    chunks.push(chunk)
  }
  try {
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
  } catch { /* même réponse */ }
  throw new HttpError(400, 'JSON invalide')
}
