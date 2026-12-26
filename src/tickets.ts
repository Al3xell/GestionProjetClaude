// Le cœur : règles du suivi, indépendantes du stockage et de l'interface.
export const STATUSES = ['todo', 'doing', 'blocked', 'review', 'done'] as const
export const PRIORITIES = ['high', 'normal', 'low'] as const
export type Status = (typeof STATUSES)[number]
export type Priority = (typeof PRIORITIES)[number]
export type Author = 'human' | 'agent'
export const STATUS_LABELS: Record<Status, string> = { todo: 'À faire', doing: 'En cours', blocked: 'Bloqué', review: 'À valider', done: 'Terminé' }

export interface JournalEntry { at: string; by: Author; /** Nouveau statut, si l'entrée en change. */ status: Status | null; message: string }
export interface TicketData {
  title: string; status: Status; priority: Priority; created: string; updated: string
  description: string; journal: JournalEntry[]
}
export interface Ticket extends TicketData { id: string; revision: string }
export interface TicketList { tickets: Ticket[]; /** Fichiers illisibles, par exemple après un conflit git. */ problems: { file: string; reason: string }[] }

/** Un serveur central pourra remplacer les fichiers en respectant ce contrat. */
export interface TicketStore {
  list(): Promise<TicketList>
  get(id: string): Promise<Ticket | null>
  create(data: TicketData): Promise<Ticket>
  /** Échoue avec ConflictError si le ticket n'est plus à `expectedRevision`. */
  update(id: string, data: TicketData, expectedRevision: string): Promise<Ticket>
}
export class ConflictError extends Error {}
export class RuleError extends Error {}
/** L'utilisateur décide sur une version du ticket qui n'est plus la dernière. */
export class StaleError extends RuleError {}

export const UNDO_MS = 120_000

const TEXT_MAX = 20_000
function text(value: string, name: string, max = TEXT_MAX): string {
  const v = value.replace(/\r\n?/g, '\n').trim()
  if (!v) throw new RuleError(`${name} : à remplir`)
  if (v.length > max) throw new RuleError(`${name} : ${max} caractères au plus`)
  return v
}
const title = (v: string) => text(v.replace(/\s+/g, ' '), 'titre', 120)
const RANK: Record<Priority, number> = { high: 0, normal: 1, low: 2 }

export class Tickets {
  private store: TicketStore
  private author: Author
  constructor(store: TicketStore, author: Author) { this.store = store; this.author = author }

  async list(statuses?: readonly Status[]): Promise<TicketList> {
    const { tickets, problems } = await this.store.list()
    return {
      problems,
      tickets: tickets.filter(t => !statuses || statuses.includes(t.status))
        .sort((a, b) => RANK[a.priority] - RANK[b.priority] || a.created.localeCompare(b.created)),
    }
  }
  async get(id: string): Promise<Ticket> {
    const ticket = await this.store.get(id.trim().toUpperCase())
    if (!ticket) throw new RuleError(`ticket ${id} introuvable`)
    return ticket
  }
  async create(draft: { title: string; description: string; priority?: Priority | undefined }): Promise<Ticket> {
    const now = new Date().toISOString()
    return this.store.create({
      title: title(draft.title), description: text(draft.description, 'description'), priority: draft.priority ?? 'normal',
      status: 'todo', created: now, updated: now, journal: [{ at: now, by: this.author, status: 'todo', message: '' }],
    })
  }
  start = (id: string) => this.change(id, t => {
    this.open(t)
    if (t.status === 'doing') throw new RuleError(`${t.id} est déjà en cours depuis le ${t.updated}. Si c'est ton travail, continue ; sinon une autre session s'en occupe : choisis un autre ticket.`)
    return this.move(t, 'doing', '')
  })
  submit = (id: string, summary: string, check: string) => this.change(id, t => {
    this.open(t)
    if (t.status !== 'doing') throw new RuleError(`${t.id} est « ${STATUS_LABELS[t.status]} » : le passer d'abord en cours`)
    return this.move(t, 'review', `**Fait**\n\n${text(summary, 'travail fait')}\n\n**À contrôler**\n\n${text(check, 'à contrôler')}`)
  })
  block = (id: string, question: string) => this.change(id, t => {
    this.open(t)
    if (t.status === 'blocked') throw new RuleError(`${t.id} est déjà bloqué : ajouter un commentaire`)
    return this.move(t, 'blocked', text(question, 'question'))
  })
  comment = (id: string, message: string) => this.change(id, t => this.note(t, text(message, 'message'), null))
  edit = (id: string, patch: { title?: string | undefined; description?: string | undefined; priority?: Priority | undefined }, seen?: string) => this.change(id, t => {
    this.open(t)
    const next = {
      ...t, title: patch.title === undefined ? t.title : title(patch.title), priority: patch.priority ?? t.priority,
      description: patch.description === undefined ? t.description : text(patch.description, 'description'),
    }
    const changed = [next.title !== t.title && 'titre', next.description !== t.description && 'description', next.priority !== t.priority && 'priorité'].filter(Boolean)
    if (!changed.length) throw new RuleError('aucun changement')
    return this.note(next, `Modifié : ${changed.join(', ')}`, null)
  }, seen)
  /** Réservé à l'utilisateur : un agent ne valide jamais son propre travail. `seen` : révision qu'il avait sous les yeux. */
  approve = (id: string, seen?: string) => this.change(id, t => {
    this.humanOnly()
    if (t.status !== 'review') throw new RuleError(`${t.id} est « ${STATUS_LABELS[t.status]} », pas « À valider »`)
    return this.move(t, 'done', '')
  }, seen)
  /** Renvoie un travail à corriger, répond à une question, ou libère un ticket laissé en cours. */
  sendBack = (id: string, message: string, seen?: string) => this.change(id, t => {
    this.humanOnly()
    if (t.status === 'todo' || t.status === 'done') throw new RuleError(`${t.id} n'attend pas de réponse`)
    return this.move(t, 'todo', text(message, 'message'))
  }, seen)
  /** Termine un ticket qui n'a plus lieu d'être. */
  close = (id: string, reason: string, seen?: string) => this.change(id, t => {
    this.humanOnly()
    this.open(t)
    return this.move(t, 'done', `Clos sans suite : ${text(reason, 'raison')}`)
  }, seen)
  /** Efface la décision que l'utilisateur vient de prendre, tant que rien n'a suivi. */
  undo = (id: string, seen?: string) => this.change(id, t => {
    this.humanOnly()
    const last = t.journal.at(-1), journal = t.journal.slice(0, -1), previous = journal.findLast(e => e.status)
    if (last?.by !== 'human' || !last.status || !previous?.status) throw new RuleError(`${t.id} : aucune décision à annuler`)
    if (Date.now() - Date.parse(last.at) > UNDO_MS) throw new RuleError(`${t.id} : trop tard pour annuler`)
    return { ...t, status: previous.status, updated: journal.at(-1)!.at, journal }
  }, seen)

  private humanOnly() { if (this.author !== 'human') throw new RuleError("réservé à l'utilisateur") }
  private open(t: Ticket) { if (t.status === 'done') throw new RuleError(`${t.id} est terminé : créer un nouveau ticket`) }
  private move = (t: TicketData, status: Status, message: string) => this.note({ ...t, status }, message, status)
  private note(t: TicketData, message: string, status: Status | null): TicketData {
    const at = new Date().toISOString()
    return { ...t, updated: at, journal: [...t.journal, { at, by: this.author, status, message }] }
  }
  /** Relit et réapplique la règle si un autre agent a écrit entre-temps. */
  private async change(id: string, apply: (t: Ticket) => TicketData, seen?: string): Promise<Ticket> {
    for (let attempt = 0; ; attempt++) {
      const ticket = await this.get(id)
      if (seen && ticket.revision !== seen) throw new StaleError(`${ticket.id} vient de changer : relis-le avant de décider`)
      try { return await this.store.update(ticket.id, apply(ticket), ticket.revision) } catch (e) {
        if (!(e instanceof ConflictError) || attempt >= 20) throw e
      }
    }
  }
}
