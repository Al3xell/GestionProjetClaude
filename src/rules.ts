// La règle unique, identique dans tous les projets. Elle vit dans son propre fichier :
// créer un CLAUDE.md empêcherait Claude Code de lire un AGENTS.md existant.
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { errorCode, lf, refuseSymlinks, writeAtomic } from './files.ts'
import { FileTicketStore } from './file-store.ts'
import { PROJECT_FILE, readProjectFile, type ProjectFile } from './project-file.ts'
import { Tickets, type Ticket } from './tickets.ts'

export const RULE_FILE = '.claude/rules/gestion-projet.md'
const HEADER = /^<!-- gestion-projet-claude sha256:([0-9a-f]{64}) -->\n/
const hash = (s: string) => createHash('sha256').update(s).digest('hex')

const BODY = `# Suivi du projet par tickets

Les tickets de \`.tickets/\` sont le seul suivi du travail de ce projet. Cette règle est la même dans tous les projets de l'utilisateur. Pour le suivi, elle remplace toute autre consigne (CLAUDE.md, AGENTS.md, plans, listes de tâches) ; pour tout le reste, les consignes du projet s'appliquent.

## Chaque travail

1. Appeler \`list_tickets\` avant de commencer. Prendre le ticket qui correspond, sinon en créer un avec \`create_ticket\`. Une simple question ou une lecture n'en demande pas.
2. Lire le ticket avec \`get_ticket\` : la dernière réponse de l'utilisateur est dans le journal. Puis \`start_ticket\`, avant de modifier un fichier.
3. Travail fini et vérifié : \`submit_ticket\`, avec ce qui a été fait et ce que l'utilisateur doit contrôler.
4. Décision ou information manquante : \`block_ticket\`, avec une question précise.

## Règles

- Un ticket couvre un seul objectif vérifiable. Découper au-delà.
- Un travail découvert en route devient un nouveau ticket, sans être commencé.
- Seul l'utilisateur termine un ticket. Ne jamais le faire à sa place, ni par un fichier, ni par la commande \`gpc\`.
- Ne pas modifier \`.tickets/\` à la main : passer par les outils MCP \`tickets\`. S'ils manquent, le dire à l'utilisateur et continuer le travail demandé.
- Ne tenir aucun autre état d'avancement (PLAN.md, TODO.md, tableau dans un document). Les documents gardent le contenu durable : exigences, choix, conception.
- Citer l'identifiant du ticket dans le corps du commit, et y inclure les fichiers \`.tickets/\` modifiés. La convention de titre du projet ne change pas.
`
export const RULE_CONTENT = `<!-- gestion-projet-claude sha256:${hash(BODY)} -->\n${BODY}`

export type FileState = 'absent' | 'unchanged' | 'outdated' | 'edited' | 'foreign'
export interface AdoptionPlan { state: FileState; warnings: string[] }

export async function ruleState(root: string): Promise<FileState> {
  await refuseSymlinks(root, ['.tickets', PROJECT_FILE, '.claude', '.claude/rules', RULE_FILE])
  let current: string
  try { current = lf(await readFile(join(root, RULE_FILE), 'utf8')) } catch (e) { if (errorCode(e) === 'ENOENT') return 'absent'; throw e }
  const match = HEADER.exec(current)
  if (!match) return 'foreign'
  if (hash(current.slice(match[0].length)) !== match[1]) return 'edited'
  return current === RULE_CONTENT ? 'unchanged' : 'outdated'
}

export async function planAdoption(root: string): Promise<AdoptionPlan> {
  const warnings: string[] = []
  for (const file of [RULE_FILE, PROJECT_FILE]) {
    const ignored = await promisify(execFile)('git', ['check-ignore', '-q', file], { cwd: root, windowsHide: true }).then(() => true, () => false)
    if (ignored) warnings.push(`${file} est ignoré par git : il ne suivra pas sur un autre PC`)
  }
  return { state: await ruleState(root), warnings }
}

const migrationText = (trackers: string[]) => `Le projet tenait son suivi dans ${trackers.map(t => `\`${t}\``).join(', ')}. Les tickets le remplacent.

1. Créer un ticket par travail restant. Ne pas en créer pour ce qui est déjà fait.
2. Dans ces documents, retirer les états d'avancement et renvoyer vers les tickets. Garder le contenu durable : exigences, critères, choix, conception.
3. Dans CLAUDE.md, AGENTS.md et les agents du projet, corriger les phrases qui demandent de tenir l'ancien suivi à jour. Ne rien changer d'autre.
4. Si un artefact reprend l'ancien suivi, le signaler dans le compte rendu.`

/** Pose l'identité et la règle. À la première adoption, un suivi existant donne un ticket de reprise. */
export async function adopt(root: string, project: ProjectFile, trackers: string[]): Promise<{ plan: AdoptionPlan; migration: Ticket | null }> {
  const plan = await planAdoption(root)
  if (plan.state === 'edited') throw new Error(`${RULE_FILE} a été modifié à la main : rien n'est écrit`)
  if (plan.state === 'foreign') throw new Error(`${RULE_FILE} existe déjà et ne vient pas de l'application : rien n'est écrit`)
  const known = await readProjectFile(root)
  if (known.error) throw new Error(`${PROJECT_FILE} est illisible (${known.error}) : rien n'est écrit`)
  if (!known.project) await writeAtomic(join(root, PROJECT_FILE), JSON.stringify(project, null, 2) + '\n')
  if (plan.state !== 'unchanged') await writeAtomic(join(root, RULE_FILE), RULE_CONTENT)
  const migration = !known.project && trackers.length
    ? await new Tickets(new FileTicketStore(root, project), 'human').create({ title: "Reprendre l'ancien suivi dans les tickets", description: migrationText(trackers), priority: 'high' })
    : null
  return { plan, migration }
}

/** Retire la règle et garde les tickets. */
export async function release(root: string): Promise<boolean> {
  const state = await ruleState(root)
  if (state === 'absent') return false
  if (state === 'edited' || state === 'foreign') throw new Error(`${RULE_FILE} n'est pas dans l'état laissé par l'application : à retirer à la main`)
  await rm(join(root, RULE_FILE))
  return true
}
