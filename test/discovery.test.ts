import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { test } from 'node:test'
import { discoverProjects } from '../src/discovery.ts'
import { PROJECT_FILE, chooseKey, parseProjectFile } from '../src/project-file.ts'
import { adopt } from '../src/rules.ts'
import { folder, project, put } from './helpers.ts'

const session = (h: string, folder: string, cwd: string) => put(join(h, '.claude/projects', folder, 's.jsonl'), `{"type":"mode"}\n${JSON.stringify({ type: 'user', cwd })}\n`)
const discover = (h: string) => discoverProjects({ home: h, temp: join(h, 'aucun') })

test('découvre par la configuration et les sessions, sans doublon ni dossier parent', async t => {
  const h = await folder(t), docs = join(h, 'Documents'), a = join(docs, 'Alpha'), b = join(docs, 'Beta')
  await put(join(a, 'AGENTS.md')); await put(join(b, 'docs/PLAN.md'))
  await put(join(h, '.claude.json'), JSON.stringify({ projects: { [a]: {}, [a.replaceAll('\\', '/')]: {}, [docs]: {}, [h]: {}, [join(docs, 'Disparu')]: {} } }))
  await session(h, 'beta', b)
  const found = await discover(h)
  assert.deepEqual(found.map(p => p.name), ['Beta', 'Alpha'])
  assert.ok(found[0]!.lastSession); assert.deepEqual(found[0]!.trackers, ['docs/PLAN.md']); assert.deepEqual(found[1]!.instructions, ['AGENTS.md'])
})
test('ramène un sous-dossier et un worktree au dépôt', async t => {
  const h = await folder(t), repo = join(h, 'dev/Depot'), wt = join(h, 'dev/arbre')
  await put(join(repo, 'src/a.txt'), 'a')
  const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: repo, stdio: 'pipe' })
  git('init', '-b', 'main'); git('add', '.'); git('commit', '-m', 'a'); git('worktree', 'add', wt)
  await session(h, 'sous', join(repo, 'src')); await session(h, 'arbre', wt)
  const found = await discover(h)
  assert.deepEqual(found.map(p => p.name), ['Depot'])
  assert.deepEqual(found[0]!.git, { branch: 'main', dirty: false, hasRemote: false })
})
test('trouve un projet cloné à côté, ignore un dossier quelconque', async t => {
  const h = await folder(t)
  await put(join(h, 'dev/Connu/a')); await put(join(h, 'dev/Photos/a')); await adopt(join(h, 'dev/Clone'), project('CLO', 'Cloné'), [])
  await session(h, 'x', join(h, 'dev/Connu'))
  assert.deepEqual((await discover(h)).map(p => p.name), ['Connu', 'Cloné'])
})
test('survit à des fichiers Claude absents ou abîmés', async t => {
  const h = await folder(t)
  assert.deepEqual(await discover(h), [])
  await put(join(h, '.claude.json'), '{cassé'); await put(join(h, '.claude/projects/x/s.jsonl'), 'rien')
  assert.deepEqual(await discover(h), [])
})
test('signale un project.json illisible', async t => {
  const h = await folder(t), p = join(h, 'dev/P')
  await put(join(p, PROJECT_FILE), '{"schema":2}'); await session(h, 'p', p)
  assert.match((await discover(h))[0]!.projectError!, /version 2/)
})
test('choisit une clé libre', () => {
  assert.equal(chooseKey('DnDApp', []), 'DND'); assert.equal(chooseKey('Élan', []), 'ELA')
  assert.equal(chooseKey('DnDApp', ['DND']), 'DNDA'); assert.equal(chooseKey('42', []), 'PRJ')
  assert.equal(chooseKey('DnDApp', ['DND', 'DNDA', 'DNDAP']), 'DNDAA')
})
test('refuse une identité invalide', () => {
  assert.throws(() => parseProjectFile(JSON.stringify({ ...project(), key: '../x' })), /identité/)
})
