// Un ticket = un fichier Markdown lisible sans l'application. En-tête YAML dont les
// valeurs sont en JSON (un sous-ensemble de YAML), puis description, puis journal.
import { PRIORITIES, STATUSES, STATUS_LABELS, type JournalEntry, type TicketData } from './tickets.ts'

const FIELDS = ['title', 'status', 'priority', 'created', 'updated'] as const
const ENTRY = /^<!-- gpc:entry (\{.*\}) -->$/
// Un texte qui imite nos repères est neutralisé à l'écriture et rétabli à la lecture.
const escape = (s: string) => s.replace(/<!-- (\\*)gpc:/g, '<!-- \\$1gpc:')
const unescape = (s: string) => s.replace(/<!-- \\(\\*)gpc:/g, '<!-- $1gpc:')
const isDate = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v))
const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => (list as readonly unknown[]).includes(v)

export function formatTicket(id: string, t: TicketData): string {
  const head = [`id: ${JSON.stringify(id)}`, ...FIELDS.map(f => `${f}: ${JSON.stringify(t[f])}`)]
  const entries = t.journal.map(({ at, by, status, message }) => {
    const label = `${at.slice(0, 16).replace('T', ' ')} UTC, ${by === 'agent' ? 'agent' : 'utilisateur'}${status ? `, ${STATUS_LABELS[status]}` : ''}`
    return `<!-- gpc:entry ${JSON.stringify({ at, by, status })} -->\n### ${label}\n${message ? `\n${escape(message)}\n` : ''}`
  })
  return `---\n${head.join('\n')}\n---\n\n${escape(t.description)}\n\n<!-- gpc:journal -->\n## Journal\n\n${entries.join('\n')}`
}

export function parseTicket(id: string, source: string): TicketData {
  if (/^(<{7}|>{7}) /m.test(source)) throw new Error('conflit git à résoudre')
  const lines = source.split('\n')
  const end = lines.indexOf('---', 1), start = lines.indexOf('<!-- gpc:journal -->')
  if (lines[0] !== '---' || end < 0 || start < end) throw new Error('structure inattendue')
  const head: Record<string, unknown> = {}
  for (const line of lines.slice(1, end)) {
    const at = line.indexOf(':')
    if (at < 1) throw new Error(`en-tête illisible : ${line.slice(0, 60)}`)
    const raw = line.slice(at + 1).trim()
    try { head[line.slice(0, at)] = JSON.parse(raw) } catch { head[line.slice(0, at)] = raw }
  }
  const { title, status, priority, created, updated } = head
  if (head.id !== id) throw new Error("l'identifiant ne correspond pas au nom du fichier")
  if (typeof title !== 'string' || !title) throw new Error('titre absent')
  if (!oneOf(STATUSES, status)) throw new Error('statut inconnu')
  if (!oneOf(PRIORITIES, priority)) throw new Error('priorité inconnue')
  if (!isDate(created) || !isDate(updated)) throw new Error('date invalide')

  const journal: JournalEntry[] = []
  let body: string[] = []
  const flush = () => { const last = journal.at(-1); if (last) last.message = unescape(body.slice(body[0]?.startsWith('### ') ? 1 : 0).join('\n').trim()); body = [] }
  for (const line of lines.slice(start + 1)) {
    const match = ENTRY.exec(line)
    if (!match) { body.push(line); continue }
    flush()
    const e = JSON.parse(match[1]!) as Partial<JournalEntry>
    if (!isDate(e.at) || (e.by !== 'agent' && e.by !== 'human') || (e.status !== null && !oneOf(STATUSES, e.status))) throw new Error('journal illisible')
    journal.push({ at: e.at, by: e.by, status: e.status, message: '' })
  }
  flush()
  return { title, status, priority, created, updated, description: unescape(lines.slice(end + 1, start).join('\n').trim()), journal }
}
