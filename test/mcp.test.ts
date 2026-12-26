import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { FileTicketStore } from '../src/file-store.ts'
import { adopt } from '../src/rules.ts'
import { Tickets } from '../src/tickets.ts'
import { folder, project, put } from './helpers.ts'

async function connect(t: TestContext, root: string) {
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', fileURLToPath(new URL('../src/mcp.ts', import.meta.url))],
    env: { ...process.env as Record<string, string>, CLAUDE_PROJECT_DIR: root },
  }))
  t.after(() => client.close())
  return { client, call: async (name: string, args = {}) => {
    const r = await client.callTool({ name, arguments: args }) as { isError?: boolean; content: { text: string }[] }
    return { error: r.isError ?? false, text: r.content[0]!.text }
  } }
}

test('un agent mène un ticket jusqu\'à « À valider », pas plus loin', async t => {
  const root = await folder(t), p = project()
  await adopt(root, p, []); await put(join(root, 'src/a.txt'))
  const { client, call } = await connect(t, join(root, 'src')) // session ouverte dans un sous-dossier
  const tools = (await client.listTools()).tools.map(x => x.name).sort()
  assert.deepEqual(tools, ['block_ticket', 'comment_ticket', 'create_ticket', 'edit_ticket', 'get_ticket', 'list_tickets', 'start_ticket', 'submit_ticket'])
  const id = /DND-\w{4}/.exec((await call('create_ticket', { title: 'Essai', description: 'Vérifier', priority: 'high' })).text)![0]
  assert.match((await call('list_tickets')).text, new RegExp(`${id} \\[À faire, priorité haute\\] Essai`))
  await call('start_ticket', { id }); await call('block_ticket', { id, question: 'Laquelle ?' })
  await new Tickets(new FileTicketStore(root, p), 'human').sendBack(id, 'La première')
  assert.match((await call('list_tickets')).text, /réponse de l'utilisateur à lire/)
  assert.match((await call('start_ticket', { id })).text, /La première/)
  assert.match((await call('submit_ticket', { id, summary: 'Fait', check: 'Regarder' })).text, /À valider/)
  const refused = await call('get_ticket', { id: 'DND-2222' }); assert.ok(refused.error); assert.match(refused.text, /introuvable/)
  assert.ok((await call('edit_ticket', { id, status: 'done' })).error); assert.match((await call('get_ticket', { id })).text, /\[À valider/)
})
test('un projet non suivi reçoit un message clair', async t => {
  const { call } = await connect(t, await folder(t)), r = await call('list_tickets')
  assert.ok(r.error); assert.match(r.text, /n'est pas suivi/)
})
