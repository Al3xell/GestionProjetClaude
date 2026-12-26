import { parseArgs } from 'node:util'
import { resolve } from 'node:path'
import { discoverProjects, type DiscoveredProject } from './discovery.ts'
import { FileTicketStore } from './file-store.ts'
import { hiddenFilter, setHidden } from './hidden.ts'
import { KEY_PATTERN, PROJECT_FILE, identify } from './project-file.ts'
import { RULE_CONTENT, RULE_FILE, adopt, planAdoption, release, type FileState } from './rules.ts'
import { STATUSES, STATUS_LABELS, Tickets } from './tickets.ts'

const HELP = `Utilisation : npm run gpc -- <commande>

  decouvrir                        liste les projets Claude du PC
  regle                            affiche la règle commune
  adopter <projet> [--cle ABC]     aperçu ; ajouter --appliquer pour écrire
  adopter --tous                   idem, pour tous les projets
  retirer <projet>                 retire la règle, garde les tickets
  masquer <projet>                 l'écarte de l'interface et de --tous, sans y toucher
  afficher <projet>                annule « masquer »

  tickets [projet] [--tout]        tickets ouverts ; --tout ajoute les terminés
  voir <ticket>
  creer <projet> <titre> <description>
  valider <ticket>                 « À valider » devient « Terminé »
  renvoyer <ticket> <message>      renvoie un travail, ou répond à une question`

const STATES: Record<FileState, string> = {
  absent: 'à créer', unchanged: 'à jour', outdated: 'à mettre à jour',
  edited: 'modifiée à la main, ne sera pas écrasée', foreign: "existe déjà et n'est pas à nous, ne sera pas écrasée",
}

function show(p: DiscoveredProject) {
  const git = p.git ? `${p.git.branch ?? 'sans branche'}${p.git.dirty ? ', modifications en cours' : ''}${p.git.hasRemote ? '' : ', sans dépôt distant'}` : 'pas de git'
  console.log(`\n${p.name}  [${p.projectError ? `project.json illisible : ${p.projectError}` : p.project ? `suivi, ${p.project.key}` : 'à adopter'}]`)
  console.log(`  dossier    ${p.path}`)
  console.log(`  git        ${git}`)
  console.log(`  session    ${p.lastSession?.toLocaleDateString('fr-FR') ?? 'aucune sur ce PC'}`)
  console.log(`  consignes  ${p.instructions.join(', ') || 'aucune'}`)
  if (p.trackers.length) console.log(`  ancien suivi  ${p.trackers.join(', ')}`)
}
function find(projects: DiscoveredProject[], query: string): DiscoveredProject {
  const q = query.toLowerCase()
  const found = projects.filter(p => p.name.toLowerCase() === q || p.project?.key.toLowerCase() === q || p.path.toLowerCase() === resolve(query).toLowerCase())
  if (found.length > 1) throw new Error(`plusieurs projets correspondent à « ${query} » : donner le chemin`)
  if (!found[0]) throw new Error(`projet « ${query} » introuvable : voir « decouvrir »`)
  return found[0]
}
function ticketsOf(p: DiscoveredProject): Tickets {
  if (!p.project) throw new Error(p.projectError ? `${PROJECT_FILE} illisible : ${p.projectError}` : `${p.name} n'est pas encore suivi : voir « adopter »`)
  return new Tickets(new FileTicketStore(p.path, p.project), 'human')
}
const need = (v: string | undefined, name: string) => { if (!v) throw new Error(`${name} manquant\n\n${HELP}`); return v }

async function adoptAll(projects: DiscoveredProject[], targets: DiscoveredProject[], write: boolean, wantedKey?: string) {
  const taken = new Set(projects.flatMap(p => p.project?.key ?? []))
  for (const p of targets) {
    console.log(`\n${p.name}  ${p.path}`)
    try {
      const project = identify(p, taken, wantedKey)
      taken.add(project.key)
      const migration = !p.project && p.trackers.length > 0
      const { plan, migration: ticket } = write ? await adopt(p.path, project, p.trackers) : { plan: await planAdoption(p.path), migration: null }
      console.log(`  clé       ${project.key}\n  règle     ${write ? 'à jour' : STATES[plan.state]}`)
      if (migration) console.log(`  reprise   ${ticket ? `ticket ${ticket.id} créé` : 'un ticket sera créé'} pour ${p.trackers.join(', ')}`)
      plan.warnings.forEach(w => console.log(`  attention ${w}`))
    } catch (e) { console.error(`  Erreur : ${(e as Error).message}`); process.exitCode = 1 }
  }
  if (!write) console.log('\nAperçu : rien n\'est écrit. Ajouter --appliquer pour le faire.')
}

async function main() {
  const { values: o, positionals: [command, target, ...rest] } = parseArgs({ allowPositionals: true, options: {
    appliquer: { type: 'boolean' }, tous: { type: 'boolean' }, tout: { type: 'boolean' }, cle: { type: 'string' }, aide: { type: 'boolean' },
  } })
  if (o.aide || !command) return console.log(HELP)
  if (command === 'regle') return console.log(RULE_CONTENT)
  if (!['decouvrir', 'adopter', 'retirer', 'masquer', 'afficher', 'tickets', 'voir', 'creer', 'valider', 'renvoyer'].includes(command)) throw new Error(`commande inconnue : ${command}\n\n${HELP}`)
  const projects = await discoverProjects(), hidden = await hiddenFilter(), visible = projects.filter(p => !hidden(p.path))

  if (command === 'decouvrir') { console.log(`${projects.length} projet(s) trouvé(s)`); projects.forEach(p => { show(p); if (hidden(p.path)) console.log('  masqué') }); return }
  if (command === 'masquer' || command === 'afficher') {
    const p = find(projects, need(target, 'projet'))
    await setHidden(p.path, command === 'masquer')
    return console.log(`${p.name} ${command === 'masquer' ? 'masqué' : 'affiché'}`)
  }
  if (command === 'adopter') {
    if (o.tous && (target || o.cle)) throw new Error('--tous s\'utilise sans projet ni --cle')
    const key = o.cle?.toUpperCase()
    if (key && !KEY_PATTERN.test(key)) throw new Error('--cle attend 2 à 5 lettres')
    return adoptAll(projects, o.tous ? visible : [find(projects, need(target, 'projet'))], o.appliquer ?? false, key)
  }
  if (command === 'retirer') return console.log((await release(find(projects, need(target, 'projet')).path)) ? `${RULE_FILE} retiré, tickets conservés` : 'aucune règle à retirer')
  if (command === 'tickets') {
    for (const p of target ? [find(projects, target)] : visible.filter(p => p.project)) {
      const { tickets, problems } = await ticketsOf(p).list(o.tout ? STATUSES : STATUSES.filter(s => s !== 'done'))
      console.log(`\n${p.name}`)
      tickets.forEach(t => console.log(`  ${t.id}  ${STATUS_LABELS[t.status].padEnd(9)}  ${t.title}`))
      problems.forEach(x => console.log(`  illisible : ${x.file} (${x.reason})`))
      if (!tickets.length && !problems.length) console.log('  aucun ticket')
    }
    return
  }
  if (command === 'creer') {
    const t = await ticketsOf(find(projects, need(target, 'projet'))).create({ title: need(rest[0], 'titre'), description: need(rest[1], 'description') })
    return console.log(`${t.id} créé`)
  }
  const id = need(target, 'ticket').toUpperCase(), key = id.split('-')[0]
  const owners = projects.filter(p => p.project?.key === key)
  if (owners.length !== 1) throw new Error(owners.length ? `la clé ${key} sert à plusieurs projets` : `aucun projet suivi avec la clé ${key}`)
  const tickets = ticketsOf(owners[0]!)
  if (command === 'valider') return console.log(`${(await tickets.approve(id)).id} terminé`)
  if (command === 'renvoyer') return console.log(`${(await tickets.sendBack(id, need(rest.join(' '), 'message'))).id} renvoyé à l'agent`)
  const t = await tickets.get(id)
  console.log(`${t.id}  ${STATUS_LABELS[t.status]}\n${t.title}\n\n${t.description}\n`)
  t.journal.forEach(e => console.log(`${new Date(e.at).toLocaleString('fr-FR')}, ${e.by === 'agent' ? 'agent' : 'toi'}${e.status ? `, ${STATUS_LABELS[e.status]}` : ''}${e.message ? `\n${e.message}\n` : ''}`))
}
main().catch((e: Error) => { console.error(`Erreur : ${e.message}`); process.exitCode = 1 })
