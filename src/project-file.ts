import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

export const PROJECT_FILE = '.tickets/project.json'

/** Qui fait foi quand le projet a déjà un suivi (PLAN.md, TODO.md…). */
export type Coexistence = 'tickets' | 'existing'
export type OptionalRule = 'commit-id' | 'ticket-first' | 'small-tickets'
export const OPTIONAL_RULES: Record<OptionalRule, string> = {
  'commit-id': 'citer le ticket dans les commits',
  'ticket-first': 'pas de modification sans ticket',
  'small-tickets': 'un ticket par objectif vérifiable',
}
export interface ProjectFile {
  schema: 1
  id: string
  key: string
  name: string
  coexistence: Coexistence
  trackers: string[]
  rules: OptionalRule[]
}

const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string')

export function parseProjectFile(text: string): ProjectFile {
  const v = JSON.parse(text) as Partial<ProjectFile> | null
  if (!v || typeof v !== 'object') throw new Error('contenu inattendu')
  if (v.schema !== 1) throw new Error(`version ${String(v.schema)} non prise en charge`)
  if (typeof v.id !== 'string' || typeof v.name !== 'string' || !v.name || typeof v.key !== 'string' || !/^[A-Z]{2,5}$/.test(v.key)) throw new Error('identité incomplète')
  if (v.coexistence !== 'tickets' && v.coexistence !== 'existing') throw new Error('coexistence inconnue')
  if (!isStrings(v.trackers) || !isStrings(v.rules)) throw new Error('listes invalides')
  const unknown = v.rules.find(r => !Object.hasOwn(OPTIONAL_RULES, r))
  if (unknown) throw new Error(`règle inconnue : ${unknown}`)
  return v as ProjectFile
}

export async function readProjectFile(root: string): Promise<{ project: ProjectFile | null; error: string | null }> {
  let text: string
  try { text = await readFile(join(root, PROJECT_FILE), 'utf8') } catch (e) {
    return { project: null, error: (e as NodeJS.ErrnoException).code === 'ENOENT' ? null : (e as Error).message }
  }
  try { return { project: parseProjectFile(text), error: null } } catch (e) { return { project: null, error: (e as Error).message } }
}

/** Clé courte et libre : DnDApp → DND, FicsitOs → FIC. */
export function chooseKey(name: string, taken: Iterable<string>): string {
  const used = new Set(taken)
  const letters = (name.normalize('NFD').toUpperCase().replace(/[^A-Z]/g, '') + 'PRJ').slice(0, 40)
  for (const size of [3, 4, 5]) if (!used.has(letters.slice(0, size))) return letters.slice(0, size)
  for (let i = 0; i < 26 ** 2; i++) {
    const key = letters.slice(0, 3) + String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26))
    if (!used.has(key)) return key
  }
  throw new Error('aucune clé libre')
}

export const createProjectFile = (o: Omit<ProjectFile, 'schema' | 'id'>): ProjectFile => ({ schema: 1, id: randomUUID(), ...o })
