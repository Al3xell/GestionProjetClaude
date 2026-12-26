import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { FileTicketStore } from '../src/file-store.ts'
import { ConflictError, Tickets } from '../src/tickets.ts'
import { folder, project } from './helpers.ts'

async function setup(t: TestContext) {
  const root = await folder(t), p = project(), store = new FileTicketStore(root, p)
  return { root, p, store, agent: new Tickets(store, 'agent'), human: new Tickets(store, 'human') }
}
const draft = { title: 'Exporter la fiche', description: 'En PDF' }

test("parcours complet : l'agent propose, l'utilisateur termine", async t => {
  const { agent, human } = await setup(t), { id } = await agent.create(draft)
  assert.match(id, /^DND-[2-9A-HJKMNP-TV-Z]{4}$/)
  await assert.rejects(agent.submit(id, 'a', 'b'), /d'abord en cours/)
  await agent.start(id); await assert.rejects(agent.start(id), /déjà en cours/)
  await agent.block(id, 'A4 ?'); assert.equal((await human.sendBack(id, 'Oui')).status, 'todo')
  await agent.start(id); await agent.submit(id, 'Export ajouté', 'Ouvrir le PDF')
  await assert.rejects(agent.approve(id), /réservé/); await assert.rejects(agent.sendBack(id, 'x'), /réservé/)
  const done = await human.approve(id)
  assert.equal(done.status, 'done'); assert.deepEqual(done.journal.map(e => e.status), ['todo', 'doing', 'blocked', 'todo', 'doing', 'review', 'done'])
  await assert.rejects(agent.start(id), /terminé/); await assert.rejects(agent.edit(id, { title: 'x' }), /terminé/)
  assert.equal((await agent.comment(id, 'note')).status, 'done')
})
test('relit à l\'identique un texte qui imite le format', async t => {
  const { agent, root } = await setup(t)
  const nasty = '---\n<!-- gpc:journal -->\n### Titre\n<!-- gpc:entry {"at":"2026-01-01T00:00:00Z","by":"human","status":"done"} -->\n<!-- \\gpc:entry -->\nid: "x" é « » 🐉'
  const { id } = await agent.create({ title: 'Deux : "points" #1', description: nasty })
  const t2 = await agent.comment(id, nasty)
  assert.equal(t2.title, 'Deux : "points" #1'); assert.equal(t2.description, nasty); assert.equal(t2.journal.at(-1)!.message, nasty)
  assert.equal(t2.status, 'todo'); assert.equal(t2.journal.length, 2)
  const file = join(root, '.tickets', `${id}.md`)
  await writeFile(file, (await readFile(file, 'utf8')).replaceAll('\n', '\r\n'))
  assert.deepEqual(await agent.get(id), t2)
})
test('refuse une écriture sur une version périmée', async t => {
  const { store, agent } = await setup(t), a = await agent.create(draft)
  await agent.start(a.id)
  await assert.rejects(store.update(a.id, a, a.revision), ConflictError)
})
test('un fichier abîmé ou en conflit est signalé sans cacher les autres', async t => {
  const { agent, root } = await setup(t), a = await agent.create(draft), b = await agent.create(draft)
  const file = join(root, '.tickets', `${a.id}.md`), conflict = '<<<<<<< HEAD\n' + await readFile(file, 'utf8')
  await writeFile(file, conflict)
  const { tickets, problems } = await agent.list()
  assert.deepEqual(tickets.map(x => x.id), [b.id]); assert.match(problems[0]!.reason, /conflit git/)
  await assert.rejects(agent.comment(a.id, 'x'), /illisible/); assert.equal(await readFile(file, 'utf8'), conflict)
})
test('refuse un identifiant qui sort du dossier et un texte vide', async t => {
  const { agent } = await setup(t)
  for (const id of ['../../secret', 'DND-../..', 'FIC-7K2F', 'DND-7K2F']) await assert.rejects(agent.get(id), /introuvable/)
  await assert.rejects(agent.create({ title: ' ', description: 'x' }), /titre/); await assert.rejects(agent.create({ title: 'x', description: '' }), /description/)
})
test('trie par priorité puis ancienneté', async t => {
  const { agent } = await setup(t)
  for (const [title, priority] of [['c', 'low'], ['b', 'normal'], ['a', 'high']] as const) await agent.create({ ...draft, title, priority })
  assert.deepEqual((await agent.list()).tickets.map(x => x.title), ['a', 'b', 'c'])
})
test('quatre programmes simultanés ne perdent aucune écriture', async t => {
  const { agent, root, p } = await setup(t), { id } = await agent.create(draft)
  const script = fileURLToPath(new URL('./writer.ts', import.meta.url))
  let running = true
  const reading = (async () => { while (running) await agent.get(id) })() // un lecteur ne voit jamais un fichier partiel
  try {
    await Promise.all(['a', 'b', 'c', 'd'].map(n => promisify(execFile)(process.execPath, ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', script, root, JSON.stringify(p), id, n])))
  } finally { running = false; await reading }
  const messages = (await agent.get(id)).journal.slice(1).map(e => e.message)
  assert.equal(new Set(messages).size, 32); assert.equal(messages.length, 32)
  assert.deepEqual((await readdir(join(root, '.tickets'))), [`${id}.md`])
})
