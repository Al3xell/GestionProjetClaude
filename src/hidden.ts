// Projets masqués par l'utilisateur. Un réglage de ce PC : rien n'est écrit dans les projets.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathKey } from './discovery.ts'
import { errorCode, writeAtomic } from './files.ts'

export const DATA_DIR = process.env.GPC_DATA ?? join(import.meta.dirname, '..', 'data')
const file = (data: string) => join(data, 'masques.json')

async function read(data: string): Promise<string[]> {
  let text: string
  try { text = await readFile(file(data), 'utf8') } catch (e) { if (errorCode(e) === 'ENOENT') return []; throw e }
  const list: unknown = JSON.parse(text)
  if (!Array.isArray(list) || !list.every(p => typeof p === 'string')) throw new Error('masques.json est illisible')
  return list
}
export async function hiddenFilter(data = DATA_DIR): Promise<(path: string) => boolean> {
  const keys = new Set((await read(data)).map(pathKey))
  return path => keys.has(pathKey(path))
}
export async function setHidden(path: string, hidden: boolean, data = DATA_DIR): Promise<void> {
  const others = (await read(data)).filter(p => pathKey(p) !== pathKey(path))
  await writeAtomic(file(data), JSON.stringify(hidden ? [...others, path] : others, null, 2) + '\n')
}
