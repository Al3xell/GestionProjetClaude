import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { discoverProjects } from '../src/discovery.ts'
import { PROJECT_FILE, chooseKey, createProjectFile, parseProjectFile } from '../src/project-file.ts'
import { RULE_FILE, applyRules, planRules, removeRules, renderRules } from '../src/rules.ts'

async function home(t: TestContext) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'gpc-')))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}
const put = async (file: string, text = '') => { await mkdir(dirname(file), { recursive: true }); await writeFile(file, text) }
const session = (h: string, folder: string, cwd: string) => put(join(h, '.claude/projects', folder, 's.jsonl'), `{"type":"mode"}\n${JSON.stringify({ type: 'user', cwd })}\n`)
const discover = (h: string) => discoverProjects({ home: h, temp: join(h, 'aucun') })
const project = (o = {}) => createProjectFile({ key: 'DND', name: 'DnDApp', coexistence: 'tickets', trackers: [], rules: [], ...o })

test('découvre par la configuration et les sessions, sans doublon ni dossier parent', async t => {
  const h = await home(t), docs = join(h, 'Documents'), a = join(docs, 'Alpha'), b = join(docs, 'Beta')
  await put(join(a, 'AGENTS.md')); await put(join(b, 'docs/PLAN.md'))
  await put(join(h, '.claude.json'), JSON.stringify({ projects: { [a]: {}, [a.replaceAll('\\', '/')]: {}, [docs]: {}, [h]: {}, [join(docs, 'Disparu')]: {} } }))
  await session(h, 'beta', b)
  const found = await discover(h)
  assert.deepEqual(found.map(p => p.name), ['Beta', 'Alpha'])
  assert.ok(found[0]!.lastSession); assert.deepEqual(found[0]!.trackers, ['docs/PLAN.md']); assert.deepEqual(found[1]!.instructions, ['AGENTS.md'])
})
test('ramène un sous-dossier et un worktree au dépôt', async t => {
  const h = await home(t), repo = join(h, 'dev/Depot'), wt = join(h, 'dev/arbre')
  await put(join(repo, 'src/a.txt'), 'a')
  const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: repo, stdio: 'pipe' })
  git('init', '-b', 'main'); git('add', '.'); git('commit', '-m', 'a'); git('worktree', 'add', wt)
  await session(h, 'sous', join(repo, 'src')); await session(h, 'arbre', wt)
  const found = await discover(h)
  assert.deepEqual(found.map(p => p.name), ['Depot'])
  assert.deepEqual(found[0]!.git, { branch: 'main', dirty: false, hasRemote: false })
})
test('trouve un projet cloné à côté, ignore un dossier quelconque', async t => {
  const h = await home(t)
  await put(join(h, 'dev/Connu/a')); await put(join(h, 'dev/Photos/a')); await applyRules(join(h, 'dev/Clone'), project({ name: 'Cloné' }))
  await session(h, 'x', join(h, 'dev/Connu'))
  assert.deepEqual((await discover(h)).map(p => p.name), ['Connu', 'Cloné'])
})
test('survit à des fichiers Claude absents ou abîmés', async t => {
  const h = await home(t)
  assert.deepEqual(await discover(h), [])
  await put(join(h, '.claude.json'), '{cassé'); await put(join(h, '.claude/projects/x/s.jsonl'), 'rien')
  assert.deepEqual(await discover(h), [])
})
test('signale un project.json illisible', async t => {
  const h = await home(t), p = join(h, 'dev/P')
  await put(join(p, PROJECT_FILE), '{"schema":2}'); await session(h, 'p', p)
  assert.match((await discover(h))[0]!.projectError!, /version 2/)
})
test('choisit une clé libre', () => {
  assert.equal(chooseKey('DnDApp', []), 'DND'); assert.equal(chooseKey('Élan', []), 'ELA')
  assert.equal(chooseKey('DnDApp', ['DND']), 'DNDA'); assert.equal(chooseKey('42', []), 'PRJ')
  assert.equal(chooseKey('DnDApp', ['DND', 'DNDA', 'DNDAP']), 'DNDAA')
})
test('n\'écrit que ses deux fichiers et laisse les consignes intactes', async t => {
  const h = await home(t)
  await put(join(h, 'AGENTS.md'), 'à moi'); await put(join(h, '.claude/settings.json'), '{}')
  await applyRules(h, project())
  const files = (await readdir(h, { recursive: true, withFileTypes: true })).filter(f => f.isFile()).map(f => f.name).sort()
  assert.deepEqual(files, ['AGENTS.md', 'gestion-projet.md', 'project.json', 'settings.json'])
  assert.equal(await readFile(join(h, 'AGENTS.md'), 'utf8'), 'à moi'); assert.ok(!existsSync(join(h, 'CLAUDE.md')))
})
test('met à jour, tolère CRLF, refuse une règle modifiée ou étrangère', async t => {
  const h = await home(t), file = join(h, RULE_FILE), p = project()
  assert.equal((await planRules(h, p)).state, 'absent'); assert.ok(!existsSync(file))
  await applyRules(h, p); assert.equal((await planRules(h, p)).state, 'unchanged')
  await writeFile(file, (await readFile(file, 'utf8')).replaceAll('\n', '\r\n')); assert.equal((await planRules(h, p)).state, 'unchanged')
  const p2 = { ...p, rules: ['ticket-first' as const] }
  assert.equal((await applyRules(h, p2)).state, 'outdated'); assert.match(await readFile(file, 'utf8'), /en créer un avant/)
  await writeFile(file, (await readFile(file, 'utf8')) + 'ajout\n')
  const before = await readFile(join(h, PROJECT_FILE), 'utf8')
  await assert.rejects(applyRules(h, p), /modifié à la main/); await assert.rejects(removeRules(h), /à la main/)
  assert.equal(await readFile(join(h, PROJECT_FILE), 'utf8'), before)
  await writeFile(file, 'à moi'); await assert.rejects(applyRules(h, p), /ne vient pas/)
})
test('retire la règle et garde les tickets', async t => {
  const h = await home(t)
  await applyRules(h, project()); await put(join(h, '.tickets/DND-7K2F.md'), 'x')
  assert.equal(await removeRules(h), true); assert.equal(await removeRules(h), false)
  assert.ok(existsSync(join(h, '.tickets/DND-7K2F.md'))); assert.ok(existsSync(join(h, PROJECT_FILE)))
})
test('dit qui fait foi quand un suivi existe', () => {
  assert.match(renderRules(project({ trackers: ['docs/PLAN.md'], coexistence: 'existing' })), /`docs\/PLAN\.md` fait foi/)
  assert.match(renderRules(project({ trackers: ['docs/PLAN.md'] })), /Les tickets font foi/)
  assert.doesNotMatch(renderRules(project()), /Suivi déjà en place/)
})
test('refuse un fichier projet invalide', () => {
  assert.throws(() => parseProjectFile(JSON.stringify({ ...project(), rules: ['toString'] })), /règle inconnue/)
  assert.throws(() => parseProjectFile(JSON.stringify({ ...project(), key: '../x' })), /identité/)
})
