import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

export const TICKETS_DIR = '.tickets'
export const PROJECT_FILE = '.tickets/project.json'
export const KEY_PATTERN = /^[A-Z]{2,5}$/

export interface ProjectFile { schema: 1; id: string; key: string; name: string }

export function parseProjectFile(text: string): ProjectFile {
  const v = JSON.parse(text) as Partial<ProjectFile> | null
  if (!v || typeof v !== 'object') throw new Error('contenu inattendu')
  if (v.schema !== 1) throw new Error(`version ${String(v.schema)} non prise en charge`)
  if (typeof v.id !== 'string' || !v.id || typeof v.name !== 'string' || !v.name || typeof v.key !== 'string' || !KEY_PATTERN.test(v.key)) throw new Error('identité incomplète')
  return { schema: 1, id: v.id, key: v.key, name: v.name }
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

/** Identité à donner à un projet, ou celle qu'il a déjà. */
export function identify(p: { name: string; project: ProjectFile | null; projectError: string | null }, taken: Set<string>, wantedKey?: string): ProjectFile {
  if (p.projectError) throw new Error(`${PROJECT_FILE} illisible (${p.projectError})`)
  if (wantedKey && !KEY_PATTERN.test(wantedKey)) throw new Error('la clé attend 2 à 5 lettres')
  if (wantedKey && p.project && wantedKey !== p.project.key) throw new Error(`la clé ${p.project.key} sert déjà`)
  if (wantedKey && !p.project && taken.has(wantedKey)) throw new Error(`la clé ${wantedKey} est déjà prise`)
  return p.project ?? createProjectFile(wantedKey ?? chooseKey(p.name, taken), p.name)
}

export const createProjectFile = (key: string, name: string): ProjectFile => ({ schema: 1, id: randomUUID(), key, name })
