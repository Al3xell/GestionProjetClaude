// Serveur MCP (stdio), installé une fois pour tous les projets. Le projet est celui
// de la session Claude Code. La sortie standard est réservée au protocole.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { z } from 'zod'
import { projectRoot } from './discovery.ts'
import { FileTicketStore } from './file-store.ts'
import { PROJECT_FILE, readProjectFile } from './project-file.ts'
import { PRIORITIES, STATUSES, STATUS_LABELS, Tickets, type Ticket } from './tickets.ts'

async function currentTickets(): Promise<{ tickets: Tickets; name: string }> {
  const start = await projectRoot(process.env.CLAUDE_PROJECT_DIR || process.cwd())
  for (let folder = resolve(start); ; folder = dirname(folder)) {
    if (existsSync(join(folder, PROJECT_FILE))) {
      const { project, error } = await readProjectFile(folder)
      if (!project) throw new Error(`${PROJECT_FILE} est illisible : ${error}`)
      return { tickets: new Tickets(new FileTicketStore(folder, project), 'agent'), name: project.name }
    }
    if (dirname(folder) === folder) throw new Error("Ce projet n'est pas suivi par Gestion Projet Claude. Continuer sans ticket.")
  }
}

const line = (t: Ticket) => {
  const answer = t.status === 'todo' && t.journal.length > 1 && t.journal.findLast(e => e.status)?.by === 'human' ? ', réponse de l\'utilisateur à lire' : ''
  return `${t.id} [${STATUS_LABELS[t.status]}${t.priority === 'normal' ? '' : t.priority === 'high' ? ', priorité haute' : ', priorité basse'}${answer}] ${t.title}`
}
const full = (t: Ticket) => [
  line(t), '', t.description, '', 'Journal :',
  ...t.journal.map(e => `- ${e.at}, ${e.by === 'agent' ? 'agent' : 'utilisateur'}${e.status ? `, ${STATUS_LABELS[e.status]}` : ''}${e.message ? `\n${e.message.replace(/^/gm, '  ')}` : ''}`),
].join('\n')

const server = new McpServer({ name: 'tickets', version: '0.1.0' }, { instructions: "Suivi du travail du projet ouvert. Avant de modifier des fichiers, chercher le ticket avec list_tickets, ou le créer, puis start_ticket. À la fin, submit_ticket ; s'il manque une décision, block_ticket. Seul l'utilisateur termine un ticket." })
const reply = async (action: (t: Tickets, name: string) => Promise<string>) => {
  try {
    const { tickets, name } = await currentTickets()
    return { content: [{ type: 'text' as const, text: await action(tickets, name) }] }
  } catch (e) { return { isError: true, content: [{ type: 'text' as const, text: (e as Error).message }] } }
}
const id = z.string().describe('Identifiant du ticket, par exemple DND-7K2F')
const local = { openWorldHint: false, destructiveHint: false }

server.registerTool('list_tickets', {
  description: 'Liste les tickets du projet, par priorité. Sans filtre : tous sauf les terminés.',
  inputSchema: { statuses: z.array(z.enum(STATUSES)).nonempty().optional().describe('todo : à faire, doing : en cours, blocked : bloqué, review : à valider, done : terminé') },
  annotations: { ...local, readOnlyHint: true },
}, ({ statuses }) => reply(async (t, name) => {
  const { tickets, problems } = await t.list(statuses ?? STATUSES.filter(s => s !== 'done'))
  return [`${name} : ${tickets.length} ticket(s)`, ...tickets.map(line), ...problems.map(p => `Illisible : ${p.file} (${p.reason})`)].join('\n')
}))
server.registerTool('get_ticket', { description: "Lit un ticket : description, journal et réponses de l'utilisateur.", inputSchema: { id }, annotations: { ...local, readOnlyHint: true } },
  a => reply(async t => full(await t.get(a.id))))
server.registerTool('create_ticket', {
  description: 'Crée un ticket « À faire ». Un seul objectif vérifiable par ticket.',
  inputSchema: { title: z.string().describe("Une action, à l'infinitif, 120 caractères au plus"), description: z.string().describe('Le besoin, et comment savoir que c\'est fini'), priority: z.enum(PRIORITIES).optional() },
  annotations: local,
}, a => reply(async t => `Créé : ${line(await t.create(a))}`))
server.registerTool('start_ticket', { description: 'Passe un ticket « En cours », avant de commencer le travail.', inputSchema: { id }, annotations: local },
  a => reply(async t => full(await t.start(a.id))))
server.registerTool('submit_ticket', {
  description: "Passe un ticket « À valider », une fois le travail fini et vérifié. L'utilisateur décide ensuite.",
  inputSchema: { id, summary: z.string().describe('Ce qui a été fait, et les vérifications passées ou non'), check: z.string().describe("Ce que l'utilisateur doit contrôler lui-même") }, annotations: local,
}, a => reply(async t => line(await t.submit(a.id, a.summary, a.check))))
server.registerTool('block_ticket', { description: "Passe un ticket « Bloqué » quand il manque une décision ou une information de l'utilisateur.", inputSchema: { id, question: z.string().describe('Une question précise, avec les options possibles') }, annotations: local },
  a => reply(async t => line(await t.block(a.id, a.question))))
server.registerTool('comment_ticket', { description: 'Ajoute une note au journal sans changer le statut.', inputSchema: { id, message: z.string() }, annotations: local },
  a => reply(async t => line(await t.comment(a.id, a.message))))
server.registerTool('edit_ticket', { description: 'Corrige le titre, la description ou la priorité.', inputSchema: { id, title: z.string().optional(), description: z.string().optional(), priority: z.enum(PRIORITIES).optional() }, annotations: local },
  ({ id, ...patch }) => reply(async t => line(await t.edit(id, patch))))

await server.connect(new StdioServerTransport())
