// Pose les règles dans un projet. Deux fichiers nous appartiennent, aucun autre n'est touché :
// créer un CLAUDE.md, par exemple, empêcherait Claude Code de lire un AGENTS.md existant.
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { PROJECT_FILE, type ProjectFile } from './project-file.ts'

export const RULE_FILE = '.claude/rules/gestion-projet.md'
const HEADER = /^<!-- gestion-projet-claude sha256:([0-9a-f]{64}) -->\n/
const hash = (s: string) => createHash('sha256').update(s).digest('hex')
const lf = (s: string) => s.replace(/\r\n/g, '\n')

export function renderRules(p: ProjectFile): string {
  const existing = p.trackers.map(t => `\`${t}\``).join(', ')
  const lines = [
    `# Suivi des tickets (${p.key})`, '',
    `Ce projet est suivi par Gestion Projet Claude. Ce fichier ne régit que les tickets : pour tout le reste, les consignes du projet (CLAUDE.md, AGENTS.md, documentation) priment.`, '',
    '## Travailler avec un ticket', '',
    '- Passer par les outils MCP `tickets`. S\'ils sont absents, le signaler et continuer le travail demandé, sans modifier `.tickets/` à la main.',
    '- Au début d\'un travail, chercher le ticket correspondant et le passer en « En cours ».',
    '- Travail fini et vérifié : le passer en « À valider », avec ce qui a été fait et ce qu\'il faut contrôler.',
    '- Décision ou information manquante : le passer en « Bloqué » avec une question précise.',
    '- Ne jamais passer un ticket en « Terminé » : seul l\'utilisateur valide.',
    '- Un travail découvert en route devient un nouveau ticket « À faire », sans être commencé.',
  ]
  if (p.rules.includes('ticket-first')) lines.push('- Sans ticket correspondant, en créer un avant de modifier des fichiers.')
  if (p.rules.includes('small-tickets')) lines.push('- Un ticket couvre un seul objectif vérifiable. Découper au-delà.')
  if (p.rules.includes('commit-id')) lines.push(`- Citer l'identifiant (\`${p.key}-XXXX\`) dans le corps du commit, sans changer la convention de titre du projet.`)
  if (existing) lines.push('', '## Suivi déjà en place', '', p.coexistence === 'existing'
    ? `${existing} fait foi pour le contenu, l'ordre et l'état du travail. Continuer à le tenir à jour selon les consignes du projet. Les tickets en sont le reflet : y citer la partie concernée, et corriger le ticket en cas d'écart.`
    : `Les tickets font foi pour l'état du travail. ${existing} reste une référence : ne plus y mettre à jour d'état d'avancement et ne pas le supprimer.`)
  return lines.join('\n') + '\n'
}
export const stampRules = (body: string) => `<!-- gestion-projet-claude sha256:${hash(body)} -->\n${body}`

export type FileState = 'absent' | 'unchanged' | 'outdated' | 'edited' | 'foreign'
export interface RulesPlan { state: FileState; content: string; current: string | null; warnings: string[] }

async function readRules(root: string): Promise<string | null> {
  // Un lien symbolique ferait écrire hors du projet.
  for (const p of ['.tickets', PROJECT_FILE, '.claude', '.claude/rules', RULE_FILE]) {
    const info = await lstat(join(root, p)).catch(() => null)
    if (info?.isSymbolicLink()) throw new Error(`${p} est un lien symbolique : rien n'est écrit`)
  }
  try { return lf(await readFile(join(root, RULE_FILE), 'utf8')) } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
}
function stateOf(current: string | null, wanted?: string): FileState {
  if (current === null) return 'absent'
  const match = HEADER.exec(current)
  if (!match) return 'foreign'
  if (hash(current.slice(match[0].length)) !== match[1]) return 'edited'
  return current === wanted ? 'unchanged' : 'outdated'
}

export async function planRules(root: string, project: ProjectFile): Promise<RulesPlan> {
  const content = stampRules(renderRules(project)), current = await readRules(root), warnings: string[] = []
  for (const file of [RULE_FILE, PROJECT_FILE]) {
    const ignored = await promisify(execFile)('git', ['check-ignore', '-q', file], { cwd: root, windowsHide: true }).then(() => true, () => false)
    if (ignored) warnings.push(`${file} est ignoré par git : il ne suivra pas sur un autre PC`)
  }
  return { state: stateOf(current, content), content, current, warnings }
}

async function writeAtomic(file: string, content: string) {
  await mkdir(dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.tmp`
  try { await writeFile(temp, content, { flag: 'wx' }); await rename(temp, file) } finally { await rm(temp, { force: true }) }
}

/** Écrit les deux fichiers. Refuse d'écraser une règle modifiée à la main ou étrangère. */
export async function applyRules(root: string, project: ProjectFile): Promise<RulesPlan> {
  const plan = await planRules(root, project)
  if (plan.state === 'edited') throw new Error(`${RULE_FILE} a été modifié à la main : rien n'est écrit`)
  if (plan.state === 'foreign') throw new Error(`${RULE_FILE} existe déjà et ne vient pas de l'application : rien n'est écrit`)
  await writeAtomic(join(root, PROJECT_FILE), JSON.stringify(project, null, 2) + '\n')
  if (plan.state !== 'unchanged') await writeAtomic(join(root, RULE_FILE), plan.content)
  return plan
}

/** Retire la règle et garde les tickets. */
export async function removeRules(root: string): Promise<boolean> {
  const state = stateOf(await readRules(root))
  if (state === 'absent') return false
  if (state === 'edited' || state === 'foreign') throw new Error(`${RULE_FILE} n'est pas dans l'état laissé par l'application : à retirer à la main`)
  await rm(join(root, RULE_FILE))
  return true
}
