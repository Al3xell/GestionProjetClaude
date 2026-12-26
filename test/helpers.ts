import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { TestContext } from 'node:test'
import { createProjectFile } from '../src/project-file.ts'

export async function folder(t: TestContext) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'gpc-test-')))
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }))
  return dir
}
export const put = async (file: string, text = '') => { await mkdir(dirname(file), { recursive: true }); await writeFile(file, text) }
export const project = (key = 'DND', name = 'DnDApp') => createProjectFile(key, name)
