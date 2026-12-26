import { parseArgs } from 'node:util'
import { resolve } from 'node:path'
import { discoverProjects, type DiscoveredProject } from './discovery.ts'
import { OPTIONAL_RULES, PROJECT_FILE, chooseKey, createProjectFile, type OptionalRule, type ProjectFile } from './project-file.ts'
import { RULE_FILE, applyRules, planRules, removeRules, type FileState } from './rules.ts'

const HELP = `Utilisation :
  npm run gpc -- decouvrir                    liste les projets Claude du PC
  npm run gpc -- regles <projet>              aperçu, n'écrit rien
  npm run gpc -- regles <projet> --appliquer  écrit les règles dans le projet
  npm run gpc -- regles <projet> --retirer    retire les règles, garde les tickets

Options de « regles » :
  --suivi tickets|existant   qui fait foi si le projet a déjà un suivi
  --cle ABC                  clé des tickets, avant la première application
  --avec <règle>, --sans <règle>
${Object.entries(OPTIONAL_RULES).map(([k, v]) => `      ${k.padEnd(14)} ${v}`).join('\n')}`

const STATES: Record<FileState, string> = {
  absent: 'à créer', unchanged: 'à jour', outdated: 'à mettre à jour',
  edited: 'modifié à la main, ne sera pas écrasé', foreign: "existe déjà et n'est pas à nous, ne sera pas écrasé",
}

function show(p: DiscoveredProject) {
  const git = p.git ? `${p.git.branch ?? 'sans branche'}${p.git.dirty ? ', modifications en cours' : ''}${p.git.hasRemote ? '' : ', sans dépôt distant'}` : 'pas de git'
  console.log(`\n${p.name}  [${p.projectError ? `project.json illisible : ${p.projectError}` : p.project ? `suivi, ${p.project.key}` : 'à adopter'}]`)
  console.log(`  dossier    ${p.path}`)
  console.log(`  git        ${git}`)
  console.log(`  session    ${p.lastSession?.toLocaleDateString('fr-FR') ?? 'aucune sur ce PC'}`)
  console.log(`  consignes  ${p.instructions.join(', ') || 'aucune'}`)
  if (p.trackers.length) console.log(`  suivi déjà en place  ${p.trackers.join(', ')}`)
}
function find(projects: DiscoveredProject[], query: string): DiscoveredProject {
  const q = query.toLowerCase()
  const found = projects.filter(p => p.name.toLowerCase() === q || p.project?.key.toLowerCase() === q || p.path.toLowerCase() === resolve(query).toLowerCase())
  if (found.length > 1) throw new Error(`plusieurs projets correspondent à « ${query} » : donner le chemin`)
  if (!found[0]) throw new Error(`projet « ${query} » introuvable : voir « decouvrir »`)
  return found[0]
}
const checkRules = (names: string[] = []) => names.map(n => {
  if (!Object.hasOwn(OPTIONAL_RULES, n)) throw new Error(`règle inconnue : ${n}`)
  return n as OptionalRule
})

async function main() {
  const { values: o, positionals: [command, target] } = parseArgs({ allowPositionals: true, options: {
    appliquer: { type: 'boolean' }, retirer: { type: 'boolean' }, suivi: { type: 'string' }, cle: { type: 'string' },
    avec: { type: 'string', multiple: true }, sans: { type: 'string', multiple: true }, aide: { type: 'boolean' },
  } })
  if (o.aide || !command) return console.log(HELP)
  if (command === 'decouvrir') {
    const projects = await discoverProjects()
    console.log(`${projects.length} projet(s) trouvé(s)`)
    return projects.forEach(show)
  }
  if (command !== 'regles' || !target) throw new Error(`commande incomplète ou inconnue\n\n${HELP}`)
  if (o.appliquer && o.retirer) throw new Error('choisir --appliquer ou --retirer')
  if (o.suivi && o.suivi !== 'tickets' && o.suivi !== 'existant') throw new Error('--suivi attend « tickets » ou « existant »')

  const projects = await discoverProjects(), found = find(projects, target)
  if (o.retirer) return console.log((await removeRules(found.path)) ? `${RULE_FILE} retiré, tickets conservés` : 'aucune règle à retirer')
  if (found.projectError) throw new Error(`${PROJECT_FILE} illisible (${found.projectError}) : à corriger d'abord`)

  const taken = projects.filter(p => p !== found).flatMap(p => p.project?.key ?? [])
  const key = o.cle?.toUpperCase()
  if (key && !/^[A-Z]{2,5}$/.test(key)) throw new Error('--cle attend 2 à 5 lettres')
  if (key && taken.includes(key)) throw new Error(`la clé ${key} est déjà prise`)
  if (key && found.project && key !== found.project.key) throw new Error(`la clé ${found.project.key} est déjà utilisée par les tickets`)
  const base = found.project ?? createProjectFile({
    key: key ?? chooseKey(found.name, taken), name: found.name, trackers: found.trackers,
    coexistence: found.trackers.length ? 'existing' : 'tickets', rules: found.git ? ['commit-id'] : [],
  })
  const without = checkRules(o.sans)
  const project: ProjectFile = {
    ...base, trackers: found.trackers,
    coexistence: o.suivi ? (o.suivi === 'existant' ? 'existing' : 'tickets') : base.coexistence,
    rules: [...new Set([...base.rules, ...checkRules(o.avec)])].filter(r => !without.includes(r)),
  }
  const plan = o.appliquer ? await applyRules(found.path, project) : await planRules(found.path, project)
  console.log(`${o.appliquer ? 'Appliqué dans' : 'Aperçu pour'} ${found.path}`)
  if (!o.appliquer) console.log(`  ${PROJECT_FILE}  ${found.project ? 'mis à jour si besoin' : 'à créer'}\n  ${RULE_FILE}  ${STATES[plan.state]}`)
  plan.warnings.forEach(w => console.log(`  attention : ${w}`))
  if (!o.appliquer) console.log(`\n${plan.content}`)
}
main().catch((e: Error) => { console.error(`Erreur : ${e.message}`); process.exitCode = 1 })
