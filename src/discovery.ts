// Seul module qui connaît les fichiers internes de Claude Code. Lecture seule, et
// tolérante : leur format peut changer. Du contenu des sessions, seul `cwd` est lu.
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { open, readFile, readdir, stat } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, relative, isAbsolute, resolve } from 'node:path'
import { promisify } from 'node:util'
import { readProjectFile, type ProjectFile } from './project-file.ts'

const run = promisify(execFile)

export interface GitInfo { branch: string | null; dirty: boolean; hasRemote: boolean }
export interface DiscoveredProject {
  path: string
  name: string
  lastSession: Date | null
  git: GitInfo | null
  /** Fichiers de consignes déjà présents, relatifs au projet. */
  instructions: string[]
  /** Anciens suivis à reprendre dans les tickets, relatifs au projet. */
  trackers: string[]
  project: ProjectFile | null
  /** `.tickets/project.json` présent mais illisible. */
  projectError: string | null
}
export interface DiscoveryOptions { home?: string; temp?: string }

const INSTRUCTIONS = ['CLAUDE.md', 'CLAUDE.local.md', '.claude/CLAUDE.md', 'AGENTS.md']
const TRACKERS = ['PLAN.md', 'TODO.md', 'ROADMAP.md', 'BACKLOG.md', 'docs/PLAN.md', 'docs/TODO.md', 'docs/ROADMAP.md', 'docs/BACKLOG.md', '.claude/RESUME.md', '.scratch']
const MARKERS = ['.tickets', '.claude', 'CLAUDE.md', 'AGENTS.md']

export const pathKey = (p: string) => (process.platform === 'win32' ? resolve(p).toLowerCase() : resolve(p))
const isInside = (child: string, parent: string) => {
  const r = relative(pathKey(parent), pathKey(child))
  return r !== '' && !r.startsWith('..') && !isAbsolute(r)
}
const isDirectory = async (p: string) => (await stat(p).catch(() => null))?.isDirectory() ?? false

async function git(cwd: string, ...args: string[]): Promise<string | null> {
  try {
    const { stdout } = await run('git', ['--no-optional-locks', ...args], { cwd, timeout: 10_000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 })
    return stdout.trim()
  } catch { return null }
}

/** Un sous-dossier ou un worktree est ramené au dépôt principal. */
export async function projectRoot(path: string): Promise<string> {
  const common = await git(path, 'rev-parse', '--path-format=absolute', '--git-common-dir')
  if (common && basename(common) === '.git') return resolve(dirname(common))
  return resolve(path)
}

async function gitInfo(path: string): Promise<GitInfo | null> {
  if (!existsSync(join(path, '.git'))) return null
  const [branch, status, remotes] = await Promise.all([
    git(path, 'branch', '--show-current'), git(path, 'status', '--porcelain'), git(path, 'remote'),
  ])
  return { branch: branch || null, dirty: Boolean(status), hasRemote: Boolean(remotes) }
}

async function fromConfig(home: string): Promise<string[]> {
  try {
    const config: unknown = JSON.parse(await readFile(join(home, '.claude.json'), 'utf8'))
    const projects = (config as { projects?: unknown } | null)?.projects
    return projects && typeof projects === 'object' ? Object.keys(projects) : []
  } catch { return [] }
}

async function readCwd(file: string): Promise<string | null> {
  const handle = await open(file).catch(() => null)
  if (!handle) return null
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(262_144), 0, 262_144, 0)
    const match = /"cwd":("(?:[^"\\]|\\.)*")/.exec(buffer.toString('utf8', 0, bytesRead))
    return match?.[1] ? (JSON.parse(match[1]) as string) : null
  } catch { return null } finally { await handle.close() }
}

async function fromSessions(home: string): Promise<{ path: string; date: Date }[]> {
  const root = join(home, '.claude', 'projects')
  const folders = await readdir(root).catch(() => [])
  const found = await Promise.all(folders.map(async folder => {
    const names = (await readdir(join(root, folder)).catch(() => [])).filter(n => n.endsWith('.jsonl'))
    const files = (await Promise.all(names.map(async n => {
      const file = join(root, folder, n), info = await stat(file).catch(() => null)
      return info ? { file, date: info.mtime } : null
    }))).filter(f => f !== null).sort((a, b) => b.date.getTime() - a.date.getTime())
    for (const { file } of files) {
      const path = await readCwd(file)
      if (path) return { path, date: files[0]!.date }
    }
    return null
  }))
  return found.filter(f => f !== null)
}

export async function discoverProjects(options: DiscoveryOptions = {}): Promise<DiscoveredProject[]> {
  const home = options.home ?? homedir(), temp = options.temp ?? tmpdir()
  const [configured, sessions] = await Promise.all([fromConfig(home), fromSessions(home)])
  const roots = new Map<string, { path: string; date: Date | null }>()
  const add = async (path: string, date: Date | null) => {
    if (!isAbsolute(path) || !(await isDirectory(path))) return
    const root = await projectRoot(path), key = pathKey(root), known = roots.get(key)
    if (key === pathKey(home) || isInside(home, root) || isInside(root, temp) || isInside(root, join(home, '.claude'))) return
    if (!known) roots.set(key, { path: root, date })
    else if (date && (!known.date || date > known.date)) known.date = date
  }
  for (const s of sessions) await add(s.path, s.date)
  for (const p of configured) await add(p, null)

  // Un dossier qui ne fait que contenir d'autres projets (Documents) n'en est pas un.
  const all = [...roots.values()]
  const isContainer = (path: string) =>
    !existsSync(join(path, '.git')) && !existsSync(join(path, '.tickets')) && all.some(o => isInside(o.path, path))
  for (const { path } of all) if (isContainer(path)) roots.delete(pathKey(path))

  // Projets voisins jamais ouverts ici : cas d'un dépôt cloné sur un nouveau PC.
  for (const parent of new Set([...roots.values()].map(r => dirname(r.path)))) {
    if (pathKey(parent) === pathKey(home)) continue
    for (const entry of await readdir(parent, { withFileTypes: true }).catch(() => [])) {
      const path = join(parent, entry.name)
      if (entry.isDirectory() && !roots.has(pathKey(path)) && MARKERS.some(m => existsSync(join(path, m))) && !isContainer(path)) await add(path, null)
    }
  }

  const projects = await Promise.all([...roots.values()].map(async ({ path, date }): Promise<DiscoveredProject> => {
    const [info, file] = await Promise.all([gitInfo(path), readProjectFile(path)])
    return {
      path, name: file.project?.name ?? basename(path), lastSession: date, git: info,
      instructions: INSTRUCTIONS.filter(f => existsSync(join(path, f))),
      trackers: TRACKERS.filter(f => existsSync(join(path, f))),
      project: file.project, projectError: file.error,
    }
  }))
  return projects.sort((a, b) => (b.lastSession?.getTime() ?? 0) - (a.lastSession?.getTime() ?? 0) || a.name.localeCompare(b.name))
}
