import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { FileTicketStore } from '../src/file-store.ts'
import { PROJECT_FILE } from '../src/project-file.ts'
import { RULE_FILE, adopt, planAdoption, release } from '../src/rules.ts'
import { folder, project, put } from './helpers.ts'

test('la même règle partout, et les consignes du projet intactes', async t => {
  const a = await folder(t), b = await folder(t)
  await put(join(a, 'AGENTS.md'), 'à moi'); await put(join(a, '.claude/settings.json'), '{}')
  await adopt(a, project(), []); await adopt(b, project('FIC', 'FicsitOs'), ['docs/PLAN.md'])
  assert.equal(await readFile(join(a, RULE_FILE), 'utf8'), await readFile(join(b, RULE_FILE), 'utf8'))
  const files = (await readdir(a, { recursive: true, withFileTypes: true })).filter(f => f.isFile()).map(f => f.name).sort()
  assert.deepEqual(files, ['AGENTS.md', 'gestion-projet.md', 'project.json', 'settings.json'])
  assert.equal(await readFile(join(a, 'AGENTS.md'), 'utf8'), 'à moi')
})
test("un ancien suivi donne un seul ticket de reprise", async t => {
  const h = await folder(t), p = project()
  const { migration } = await adopt(h, p, ['docs/PLAN.md'])
  assert.match(migration!.description, /`docs\/PLAN\.md`/); assert.equal(migration!.priority, 'high')
  assert.equal((await adopt(h, p, ['docs/PLAN.md'])).migration, null)
  assert.equal((await new FileTicketStore(h, p).list()).tickets.length, 1)
})
test('aperçu sans écriture, mise à jour, CRLF toléré', async t => {
  const h = await folder(t), file = join(h, RULE_FILE)
  assert.equal((await planAdoption(h)).state, 'absent'); assert.ok(!existsSync(join(h, '.claude')))
  await adopt(h, project(), [])
  await writeFile(file, (await readFile(file, 'utf8')).replaceAll('\n', '\r\n')); assert.equal((await planAdoption(h)).state, 'unchanged')
})
test('refuse une règle modifiée ou étrangère, sans rien écrire', async t => {
  const h = await folder(t), file = join(h, RULE_FILE)
  await put(file, 'à moi'); await assert.rejects(adopt(h, project(), []), /ne vient pas/); assert.ok(!existsSync(join(h, PROJECT_FILE)))
  const h2 = await folder(t), file2 = join(h2, RULE_FILE)
  await adopt(h2, project(), []); await writeFile(file2, (await readFile(file2, 'utf8')) + 'ajout\n')
  await assert.rejects(adopt(h2, project(), []), /à la main/); await assert.rejects(release(h2), /à la main/)
})
test('refuse un project.json illisible', async t => {
  const h = await folder(t)
  await put(join(h, PROJECT_FILE), '{'); await assert.rejects(adopt(h, project(), []), /illisible/)
  assert.ok(!existsSync(join(h, RULE_FILE))); assert.equal(await readFile(join(h, PROJECT_FILE), 'utf8'), '{')
})
test('retire la règle et garde les tickets', async t => {
  const h = await folder(t), { migration } = await adopt(h, project(), ['TODO.md'])
  assert.equal(await release(h), true); assert.equal(await release(h), false)
  assert.ok(existsSync(join(h, '.tickets', `${migration!.id}.md`))); assert.ok(existsSync(join(h, PROJECT_FILE)))
})
