import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import type { DiscoveredProject } from '../src/discovery.ts'
import { FileTicketStore } from '../src/file-store.ts'
import { readProjectFile } from '../src/project-file.ts'
import { createWebServer } from '../src/server.ts'
import { Tickets, type Ticket } from '../src/tickets.ts'
import { folder, project, put } from './helpers.ts'

async function app(t: TestContext) {
  const dir = await folder(t), followed = join(dir, 'DnDApp'), fresh = join(dir, 'DnDeux'), p = project()
  await put(join(followed, '.tickets/project.json'), JSON.stringify(p))
  await put(join(fresh, 'PLAN.md'), 'x')
  const extra: string[] = []
  const discover = async (): Promise<DiscoveredProject[]> => Promise.all([followed, fresh, ...extra].map(async path => {
    const { project, error } = await readProjectFile(path)
    return { path, name: path === fresh ? 'DnDeux' : 'DnDApp', lastSession: null, git: null, instructions: [], trackers: path === fresh ? ['PLAN.md'] : [], project, projectError: error }
  }))
  const server = createWebServer({ data: join(dir, 'data'), discover, pollMs: 40, rediscoverMs: 60 })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  t.after(() => { server.closeAllConnections(); server.close() })
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const post = async (path: string, body: unknown, headers = {}) => {
    const r = await fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
    return { status: r.status, body: await r.json() as any }
  }
  const state = async () => (await (await fetch(`${url}/api/state`)).json() as any).projects as any[]
  return { url, post, state, p, followed, fresh, dir, extra, agent: new Tickets(new FileTicketStore(followed, p), 'agent') }
}

test('valide, annule, renvoie et répond', async t => {
  const { post, agent, p } = await app(t), base = `/api/projects/${p.id}/tickets`
  const made = (await post(base, { title: 'A', description: 'B', priority: 'high' })).body as Ticket
  assert.equal(made.journal[0]!.by, 'human')
  await agent.start(made.id); let seen = await agent.submit(made.id, 'ok', 'voir')
  const act = async (action: string, body = {}) => { const r = await post(`${base}/${made.id}/${action}`, { revision: seen.revision, ...body }); if (r.status === 200) seen = r.body; return r }
  const before = seen
  assert.equal((await act('approve')).body.status, 'done')
  assert.deepEqual((await act('undo')).body, before)
  assert.equal((await act('undo')).status, 400)
  assert.equal((await act('sendBack', { message: ' ' })).status, 400)
  assert.equal((await act('sendBack', { message: 'encore' })).body.status, 'todo')
  await agent.start(made.id); seen = await agent.block(made.id, 'A ou B ?')
  assert.equal((await act('sendBack', { message: 'A' })).body.status, 'todo')
  seen = await agent.start(made.id)
  assert.equal((await act('sendBack', { message: 'session perdue' })).body.status, 'todo')
  assert.match((await act('close', { message: 'inutile' })).body.journal.at(-1).message, /sans suite/)
})
test("refuse une décision prise sur une version périmée, ou après le travail d'un agent", async t => {
  const { post, agent, p } = await app(t), base = `/api/projects/${p.id}/tickets`
  const { id } = await agent.create({ title: 'A', description: 'B' })
  await agent.start(id); const seen = await agent.submit(id, 'ok', 'voir')
  await agent.comment(id, 'finalement non')
  assert.equal((await post(`${base}/${id}/approve`, { revision: seen.revision })).status, 409)
  const back = (await post(`${base}/${id}/sendBack`, { revision: (await agent.get(id)).revision, message: 'corrige' })).body
  await agent.start(id)
  assert.equal((await post(`${base}/${id}/undo`, { revision: back.revision })).status, 409)
  assert.equal((await post(`${base}/${id}/undo`, { revision: (await agent.get(id)).revision })).status, 400)
  await assert.rejects(agent.undo(id), /réservé/); await assert.rejects(agent.close(id, 'x'), /réservé/)
})
test('adopte un projet trouvé, et seulement celui-là', async t => {
  const { post, state, fresh, dir } = await app(t)
  assert.equal((await post('/api/adopt', { path: dir })).status, 404)
  assert.equal((await post('/api/plan', { path: fresh })).body.key, 'DNDE')
  assert.equal((await readProjectFile(fresh)).project, null)
  const done = await post('/api/adopt', { path: fresh, key: 'deu' })
  assert.equal(done.body.key, 'DEU')
  const all = await state(), it = all.find(x => x.path === fresh)
  assert.equal(it.rule, 'unchanged'); assert.equal(it.tickets[0].id, done.body.migration)
  assert.deepEqual(all.map(x => x.color).sort(), [0, 1])
})
test("prévient l'interface quand un agent écrit", async t => {
  const { url, agent } = await app(t)
  const reader = (await fetch(`${url}/api/events`)).body!.getReader(), read = async () => new TextDecoder().decode((await reader.read()).value)
  await read(); assert.match(await read(), /change/)
  await agent.create({ title: 'A', description: 'B' })
  assert.match(await read(), /change/); await reader.cancel()
})
test('refuse les autres sites, et ne sert que ses fichiers', async t => {
  const { url, post, p } = await app(t), base = `/api/projects/${p.id}/tickets`, draft = { title: 'A', description: 'B' }
  assert.equal((await post(base, draft, { origin: 'https://exemple.fr' })).status, 403)
  assert.equal((await post(base, draft, { 'content-type': 'text/plain' })).status, 415)
  assert.equal((await post(base, { ...draft, priority: 'x' })).status, 400)
  assert.equal((await post(`/api/projects/${p.id}/tickets/DND-2222/toString`, { revision: 'x' })).status, 404)
  const status = (path: string, host?: string) => new Promise(r => request(url, { path, headers: host ? { host } : {} }, x => { x.resume(); r(x.statusCode) }).end())
  assert.equal(await status('/api/state', 'exemple.fr'), 403)
  for (const path of ['/../package.json', '/%2e%2e/package.json', '/constructor']) assert.equal(await status(path), 404)
  assert.equal(await (await fetch(url)).text(), await readFile('web/index.html', 'utf8'))
})
test('masque un projet sans rien écrire dedans, et le réaffiche', async t => {
  const { post, state, fresh, dir } = await app(t), before = await readdir(fresh)
  const hidden = async () => (await state()).filter(x => x.hidden).map(x => x.path)
  assert.equal((await post('/api/hide', { path: dir, hidden: true })).status, 404)
  assert.equal((await post('/api/hide', { path: fresh })).status, 400)
  await post('/api/hide', { path: fresh, hidden: true }); await post('/api/hide', { path: fresh, hidden: true })
  assert.deepEqual(await hidden(), [fresh]); assert.deepEqual(await readdir(fresh), before)
  await post('/api/hide', { path: fresh, hidden: false }); assert.deepEqual(await hidden(), [])
})
test('un nouveau projet apparaît seul', async t => {
  const { url, state, extra, dir } = await app(t)
  const reader = (await fetch(`${url}/api/events`)).body!.getReader(), read = async () => new TextDecoder().decode((await reader.read()).value)
  await read(); await read()
  extra.push(join(dir, 'Arrivé'))
  assert.match(await read(), /change/); assert.equal((await state()).length, 3); await reader.cancel()
})
