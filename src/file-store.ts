import { createHash, randomInt } from 'node:crypto'
import { mkdir, open, readFile, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { errorCode, lf, refuseSymlinks, writeAtomic } from './files.ts'
import { TICKETS_DIR, type ProjectFile } from './project-file.ts'
import { formatTicket, parseTicket } from './ticket-format.ts'
import { ConflictError, type Ticket, type TicketData, type TicketList, type TicketStore } from './tickets.ts'

// Ni 0/O, ni 1/I/L, ni U : se lit et se dicte sans erreur.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ'
const STALE_LOCK_MS = 10_000
const sha = (s: string) => createHash('sha256').update(s).digest('hex')

export class FileTicketStore implements TicketStore {
  private root: string
  private project: ProjectFile
  constructor(root: string, project: ProjectFile) { this.root = root; this.project = project }

  private valid = (id: string) => id.startsWith(`${this.project.key}-`) && /^[2-9A-HJKMNP-TV-Z]{4}$/.test(id.slice(this.project.key.length + 1))
  private file = (id: string) => join(this.root, TICKETS_DIR, `${id}.md`)

  private async read(id: string): Promise<Ticket | null> {
    if (!this.valid(id)) return null
    await refuseSymlinks(this.root, [TICKETS_DIR, `${TICKETS_DIR}/${id}.md`])
    let source: string
    try { source = lf(await readFile(this.file(id), 'utf8')) } catch (e) { if (errorCode(e) === 'ENOENT') return null; throw e }
    return { id, ...parseTicket(id, source), revision: sha(source).slice(0, 16) }
  }
  async get(id: string): Promise<Ticket | null> {
    try { return await this.read(id) } catch (e) { throw new Error(`${id} est illisible : ${(e as Error).message}`) }
  }
  async list(): Promise<TicketList> {
    const names = await readdir(join(this.root, TICKETS_DIR)).catch(e => { if (errorCode(e) === 'ENOENT') return []; throw e })
    const result: TicketList = { tickets: [], problems: [] }
    await Promise.all(names.filter(n => n.endsWith('.md')).map(async name => {
      try {
        const ticket = await this.read(name.slice(0, -3))
        if (ticket) result.tickets.push(ticket); else result.problems.push({ file: name, reason: 'nom de fichier inattendu' })
      } catch (e) { result.problems.push({ file: name, reason: (e as Error).message }) }
    }))
    return result
  }
  async create(data: TicketData): Promise<Ticket> {
    for (let attempt = 0; attempt < 50; attempt++) {
      const id = `${this.project.key}-${Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')}`
      const created = await this.locked(id, async () => {
        if (await stat(this.file(id)).catch(() => null)) return null
        return this.write(id, data)
      })
      if (created) return created
    }
    throw new Error('aucun identifiant libre')
  }
  update(id: string, data: TicketData, expectedRevision: string): Promise<Ticket> {
    return this.locked(id, async () => {
      const current = await this.get(id)
      if (!current) throw new Error(`ticket ${id} introuvable`)
      if (current.revision !== expectedRevision) throw new ConflictError(`${id} a changé entre-temps`)
      return this.write(id, data)
    })
  }

  private async write(id: string, data: TicketData): Promise<Ticket> {
    await refuseSymlinks(this.root, [TICKETS_DIR, `${TICKETS_DIR}/${id}.md`])
    const source = formatTicket(id, data)
    const parsed = parseTicket(id, source) // jamais de fichier que l'on ne saurait pas relire
    await writeAtomic(this.file(id), source)
    return { id, ...parsed, revision: sha(source).slice(0, 16) }
  }
  /** Verrou entre processus, hors du projet pour ne pas salir git. */
  private async locked<T>(id: string, action: () => Promise<T>): Promise<T> {
    const folder = join(tmpdir(), 'gestion-projet-claude'), lock = join(folder, `${sha(`${this.project.id}/${id}`).slice(0, 32)}.lock`)
    await mkdir(folder, { recursive: true })
    for (const started = Date.now(); ;) {
      try { await (await open(lock, 'wx')).close(); break } catch (e) {
        if (!['EEXIST', 'EPERM', 'EACCES', 'EBUSY'].includes(errorCode(e) ?? '')) throw e
        const age = await stat(lock).then(s => Date.now() - s.mtimeMs, () => 0)
        if (age > STALE_LOCK_MS) await rm(lock, { force: true }).catch(() => {})
        else if (Date.now() - started > 2 * STALE_LOCK_MS) throw new Error(`${id} est verrouillé par un autre programme`)
        else await wait(5 + randomInt(15))
      }
    }
    try { return await action() } finally { await rm(lock, { force: true, maxRetries: 5, retryDelay: 20 }) }
  }
}
