import { age, esc, md } from './texte.js'

const COULEURS = ['orange', 'jaune', 'bleu', 'lilas', 'vert', 'rose', 'turquoise', 'citron']
const STATUTS = { todo: 'À faire', doing: 'En cours', blocked: 'Bloqué', review: 'À valider', done: 'Terminé' }
const PRIORITES = { high: 'Haute', normal: 'Normale', low: 'Basse' }
const RANG = { high: 0, normal: 1, low: 2 }
const REGLES = { absent: 'règle absente', unchanged: 'règle à jour', outdated: 'règle à mettre à jour', edited: 'règle modifiée à la main', foreign: 'un autre fichier occupe la place de la règle' }

const $ = s => document.querySelector(s), page = $('main')
let projets = [], masques = [], tickets = [], charge = false, version = null
let ouvert = null            // panneau ouvert sur l'accueil
const modes = {}             // ticket → saisie en cours : renvoyer, clore, noter, modifier
const brouillons = {}        // champ → texte tapé, gardé quand la page se redessine
const erreurs = {}           // ticket ou formulaire → message
const plans = {}             // dossier → aperçu d'une adoption
const filtre = { q: '', projet: '', statut: 'ouverts' }

// Données

async function api(chemin, corps) {
  let r
  try { r = await fetch(chemin, corps && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) }) } catch { throw new Error('L’application ne répond pas.') }
  const v = await r.json()
  if (!r.ok) throw new Error(v.error.charAt(0).toUpperCase() + v.error.slice(1) + '.')
  return v
}
let lecture = 0, affichee = 0
async function charger() {
  const n = ++lecture, v = await api('/api/state')
  if (n < affichee) return // une lecture plus récente est déjà affichée
  affichee = n
  // Interface mise à jour : recharger, sauf si un texte est en cours de saisie.
  if (version && version !== v.version && !Object.keys(brouillons).length) return location.reload()
  version ??= v.version
  projets = v.projects.filter(p => !p.hidden)
  masques = v.projects.filter(p => p.hidden)
  if (!projets.some(p => p.id === filtre.projet)) filtre.projet = ''
  tickets = projets.flatMap(p => p.tickets.map(t => Object.assign(t, { p })))
  charge = true
  dessiner()
}
const parPriorite = (a, b) => RANG[a.priority] - RANG[b.priority] || a.updated.localeCompare(b.updated)
const recents = (a, b) => b.updated.localeCompare(a.updated)
const attend = t => t.status === 'review' || t.status === 'blocked'
const enAttente = () => tickets.filter(attend).sort(parPriorite)
const suivis = () => projets.filter(p => p.id).sort((a, b) => a.color - b.color)
const trouver = id => tickets.find(t => t.id === id)
const agir = (t, action, corps = {}) => api(`/api/projects/${t.p.id}/tickets/${t.id}/${action}`, { revision: t.revision, ...corps })

// Morceaux de page

const teinte = p => `style="--c:var(--${COULEURS[p.color]})"`
const nom = p => `<span class="nom" ${teinte(p)}>${esc(p.name)}</span>`
const pluriel = (n, un, des) => `${n} ${n > 1 ? des : un}`
const options = (liste, choix) => liste.map(([v, l]) => `<option value="${esc(v)}"${v === choix ? ' selected' : ''}>${esc(l)}</option>`).join('')
const choixProjet = id => `<label>Projet <select id="${id}">${options([['', 'Tous'], ...suivis().map(p => [p.id, p.name])], filtre.projet)}</select></label>`
const erreur = cle => `<p class="erreur" role="alert">${esc(erreurs[cle] ?? '')}</p>`
const champ = (id, defaut = '') => esc(brouillons[id] ?? defaut)
const bouton = (a, texte, t, plein) => `<button type="button" class="b${plein ? ' plein' : ''}" data-a="${a}" data-id="${esc(t)}">${texte}</button>`

const SAISIES = {
  renvoyer: ['sendBack', 'Que doit corriger l’agent ?', 'Renvoyer'],
  repondre: ['sendBack', 'Ta réponse', 'Répondre'],
  liberer: ['sendBack', 'Pourquoi le remettre à faire ? Le prochain agent le lira.', 'Remettre à faire'],
  clore: ['close', 'Pourquoi le clore sans le faire ?', 'Clore sans suite'],
  noter: ['comment', 'Ta note', 'Ajouter la note'],
}
function saisie(t, mode, retour = true) {
  const [action, label, envoi] = SAISIES[mode], id = `${mode}-${t.id}`
  return `<form data-f="${action}" data-id="${t.id}" data-champ="${id}"><label for="${id}">${label}</label><textarea id="${id}">${champ(id)}</textarea>${erreur(t.id)}<div class="actions"><button class="b plein">${envoi}</button>${retour ? bouton('retour', 'Retour', t.id) : ''}</div></form>`
}
/** Ce que l'agent a rendu ou demandé, avec les notes ajoutées depuis. */
function rendu(t) {
  const i = t.journal.findLastIndex(e => e.status)
  return t.journal.slice(i).filter(e => e.message).map(e => md(e.message)).join('')
}
const decision = t => modes[t.id] === 'renvoyer' ? saisie(t, 'renvoyer')
  : t.status === 'blocked' ? saisie(t, 'repondre', false)
  : `${erreur(t.id)}<div class="actions">${bouton('valider', 'Valider', t.id, true)}${bouton('renvoyer', 'Renvoyer à l’agent', t.id)}</div>`

// Pages

function attente() {
  const liste = enAttente()
  if (!liste.some(t => t.id === ouvert)) ouvert = liste[0]?.id ?? null
  const mur = liste.map(t => {
    const o = t.id === ouvert, taille = t.title.length > 60 ? ' tres-long' : t.title.length > 40 ? ' long' : ''
    return `<article class="t${o ? ' ouvert' : ''}${taille}" data-id="${t.id}" ${teinte(t.p)}><p class="meta"><span>${t.id}<span class="detail">, ${esc(t.p.name)}</span></span><span>${age(t.updated)}</span></p>
<h2><button type="button" data-a="ouvrir" data-id="${t.id}" aria-expanded="${o}">${esc(t.title)}</button></h2><div class="detail rendu md">${rendu(t)}<p><a href="#ticket/${t.id}">Voir tout le ticket</a></p></div><div class="detail">${decision(t)}</div><p class="statut">${t.status === 'blocked' ? 'Bloqué, à toi de répondre' : 'À valider'}</p></article>`
  }).join('') || `<div id="vide"><h2>Plus rien ne t’attend</h2><p>Les tickets rendus par les agents et leurs questions apparaîtront ici.</p></div>`
  const cartes = suivis().map(p => {
    const fait = p.tickets.filter(t => t.status === 'done').length, cours = p.tickets.filter(t => t.status === 'doing').sort(recents), suite = p.tickets.filter(t => t.status === 'todo').sort(parPriorite)
    const reste = cours.length + suite.length - (cours[0] ? 1 : 0) - (suite[0] ? 1 : 0)
    const l = (t, droite, gras) => `<p><a href="#ticket/${t.id}">${gras ? `<b>${esc(t.title)}</b>` : esc(t.title)}</a><span>${droite}</span></p>`
    return `<section class="p" ${teinte(p)}><h2><button type="button" data-a="projet" data-id="${p.id}">${esc(p.name)}</button><span>${fait}/${p.tickets.length}</span></h2><div class="piste"><i style="width:${p.tickets.length ? fait / p.tickets.length * 100 : 0}%"></i></div>${cours[0] ? l(cours[0], age(cours[0].updated), true) : ''}${suite[0] ? l(suite[0], 'à faire') : ''}${reste ? `<p>${pluriel(reste, 'autre ouvert', 'autres ouverts')}</p>` : ''}${!p.tickets.length ? '<p>Aucun ticket pour l’instant.</p>' : fait === p.tickets.length ? '<p>Tout est terminé.</p>' : ''}</section>`
  }).join('')
  const nouveaux = projets.filter(p => !p.id).length
  return `<h1 class="cache">Ce qui m’attend</h1><div id="mur">${mur}</div><div id="projets">${cartes}</div>${nouveaux ? `<p class="suite"><a href="#projets">${pluriel(nouveaux, 'projet trouvé n’est pas suivi', 'projets trouvés ne sont pas suivis')}</a></p>` : ''}${problemes()}`
}
const problemes = () => projets.flatMap(p => p.problems.map(x => `<p class="erreur">${esc(p.name)}, ${esc(x.file)} est illisible : ${esc(x.reason)}. Le fichier n’a pas été touché.</p>`)).join('')

function tableau() {
  const vus = tickets.filter(t => !filtre.projet || t.p.id === filtre.projet)
  const colonnes = Object.entries(STATUTS).map(([s, titre]) => {
    const liste = vus.filter(t => t.status === s).sort(s === 'done' ? recents : parPriorite), max = 15
    return `<section><h2>${titre}<span>${liste.length}</span></h2>${liste.slice(0, max).map(t => `<a class="carte${attend(t) ? ' vive' : ''}" href="#ticket/${t.id}" ${teinte(t.p)}><span class="petit"><span class="nom">${esc(t.p.name)}</span><span>${age(t.updated)}</span></span><b>${esc(t.title)}</b>${t.priority === 'high' && s !== 'done' ? '<span class="petit">Priorité haute</span>' : ''}</a>`).join('') || '<p class="rien">Aucun ticket</p>'}${liste.length > max ? `<button type="button" class="lien" data-a="statut" data-id="${s}">Voir les ${liste.length - max} autres</button>` : ''}</section>`
  }).join('')
  return `<header><h1>Tableau</h1><div class="filtres">${choixProjet('f-projet')}</div></header><div id="colonnes">${colonnes}</div>`
}

const sansAccent = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
function liste() {
  const mots = sansAccent(filtre.q).split(/\s+/).filter(Boolean)
  const vus = tickets.filter(t => (!filtre.projet || t.p.id === filtre.projet) && (filtre.statut === 'tous' || (filtre.statut === 'ouverts' ? t.status !== 'done' : t.status === filtre.statut)))
    .filter(t => { const s = mots.length && sansAccent(`${t.id} ${t.title} ${t.p.name} ${t.description}`); return mots.every(m => s.includes(m)) }).sort(recents)
  return `<header><h1>${filtre.q ? `Recherche « ${esc(filtre.q)} »` : 'Tous les tickets'}</h1><div class="filtres">${choixProjet('f-projet')}<label>Statut <select id="f-statut">${options([['ouverts', 'Ouverts'], ...Object.entries(STATUTS), ['tous', 'Tous']], filtre.statut)}</select></label></div></header>
<p>${pluriel(vus.length, 'ticket', 'tickets')}</p><ul class="lignes">${vus.map(t => `<li><a href="#ticket/${t.id}"><span>${t.id}</span><b>${esc(t.title)}</b>${nom(t.p)}<span>${STATUTS[t.status]}</span><span>${t.priority === 'normal' ? '' : `Priorité ${PRIORITES[t.priority].toLowerCase()}`}</span><span>${age(t.updated)}</span></a></li>`).join('')}</ul>${vus.length ? '' : `<p>Aucun ticket ne correspond.${filtre.statut === 'tous' ? '' : ' <button type="button" class="lien" data-a="statut" data-id="tous">Chercher aussi dans les terminés</button>'}</p>`}${problemes()}`
}

function agents() {
  const cours = tickets.filter(t => t.status === 'doing').sort(recents)
  const actes = tickets.flatMap(t => t.journal.map(e => ({ ...e, t }))).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 40)
  const quoi = e => e === e.t.journal[0] || (e.status === 'todo' && e.at === e.t.created) ? 'créé' : { todo: 'renvoyé', doing: 'commencé', blocked: 'demandé une réponse', review: 'rendu', done: 'terminé' }[e.status] ?? (e.message.startsWith('Modifié : ') ? 'modifié' : 'ajouté une note')
  return `<header><h1>Agents</h1></header><h2>En cours</h2><div class="grille">${cours.map(t => `<article class="fiche">${nom(t.p)}<h3><a href="#ticket/${t.id}">${esc(t.title)}</a></h3><p>${t.id}, dernière nouvelle : ${age(t.updated)}</p>${bouton('liberer', 'Remettre à faire', t.id)}</article>`).join('') || '<p>Aucun agent ne travaille sur un ticket.</p>'}</div>
${cours.length ? '<p class="suite">Si la session a été fermée avant la fin, remets le ticket à faire pour qu’un autre agent puisse le prendre.</p>' : ''}
<h2>Activité</h2><ul class="lignes activite">${actes.map(e => `<li><a href="#ticket/${e.t.id}"><span>${age(e.at)}</span><span>${e.by === 'agent' ? 'Un agent a' : 'Tu as'} ${quoi(e)}</span><b>${esc(e.t.title)}</b>${nom(e.t.p)}</a></li>`).join('')}</ul>${actes.length ? '' : '<p>Rien pour l’instant.</p>'}`
}

function pageProjets() {
  const git = p => p.git ? `branche ${esc(p.git.branch ?? 'inconnue')}${p.git.dirty ? ', modifications non commitées' : ''}${p.git.hasRemote ? '' : ', sans dépôt distant : ses tickets restent sur ce PC'}` : 'pas de git : ses tickets restent sur ce PC'
  const fiche = p => {
    const plan = plans[p.path], peut = !p.error && ['absent', 'outdated'].includes(p.rule), id = `cle-${p.path}`
    const adoption = plan ? `<form data-f="adopter" data-id="${esc(p.path)}"><p>Seront écrits dans le projet : ${p.id ? '' : '<code>.tickets/project.json</code> et '}<code>.claude/rules/gestion-projet.md</code>.${!p.id && p.trackers.length ? ` Un ticket demandera à un agent de reprendre ${p.trackers.map(x => `<code>${esc(x)}</code>`).join(', ')}.` : ''}</p>${plan.warnings.map(w => `<p>${esc(w)}.</p>`).join('')}${p.id ? '' : `<label for="${esc(id)}">Clé des tickets, 2 à 5 lettres</label><input id="${esc(id)}" maxlength="5" value="${champ(id, plan.key)}">`}${erreur(p.path)}<div class="actions"><button class="b plein">${p.id ? 'Mettre la règle à jour' : 'Suivre ce projet'}</button>${bouton('sans-plan', 'Retour', p.path)}</div></form>`
      : `${erreur(p.path)}${peut || !p.id && !p.error && p.rule === 'unchanged' ? bouton('plan', p.id ? 'Mettre la règle à jour' : 'Suivre ce projet', p.path) : ''}`
    return `<article class="fiche">${p.id ? nom(p) : ''}<h3>${p.id ? `<button type="button" data-a="projet" data-id="${p.id}">Tickets ${esc(p.key)}</button>` : esc(p.name)}</h3><p>${p.id ? pluriel(p.tickets.length, 'ticket', 'tickets') + ', ' + REGLES[p.rule] : p.error ? `Identité illisible : ${esc(p.error)}` : 'Pas encore suivi'}</p><p>${git(p)}</p><p class="chemin">${esc(p.path)}</p><p>Dernière session : ${p.lastSession ? age(p.lastSession) : 'aucune sur ce PC'}</p>${adoption}${plan ? '' : bouton('masquer', 'Masquer', p.path)}</article>`
  }
  const nouveaux = projets.filter(p => !p.id)
  return `<header><h1>Projets</h1><div class="filtres">${bouton('decouvrir', 'Chercher de nouveaux projets', '')}</div></header>${erreur('decouvrir')}${nouveaux.length ? `<h2>À suivre</h2><div class="grille">${nouveaux.map(fiche).join('')}</div><h2>Suivis</h2>` : ''}<div class="grille">${suivis().map(fiche).join('') || '<p>Aucun projet affiché.</p>'}</div>${masques.length ? `<h2>Masqués</h2><p>Absents des autres pages. Leurs dossiers et leurs tickets ne changent pas.</p><ul class="lignes masques">${masques.map(p => `<li><b>${esc(p.name)}</b><span class="chemin">${esc(p.path)}</span>${bouton('afficher', 'Réafficher', p.path)}</li>`).join('')}</ul>` : ''}`
}

const formulaire = (prefixe, t) => `<label for="${prefixe}-titre">Titre</label><input id="${prefixe}-titre" maxlength="120" value="${champ(`${prefixe}-titre`, t?.title)}">
<label for="${prefixe}-description">Ce qu’il faut faire, et comment savoir que c’est fini</label><textarea class="haut" id="${prefixe}-description">${champ(`${prefixe}-description`, t?.description)}</textarea>
<label for="${prefixe}-priorite">Priorité</label><select id="${prefixe}-priorite">${options(Object.entries(PRIORITES), brouillons[`${prefixe}-priorite`] ?? t?.priority ?? 'normal')}</select>`

function nouveau() {
  if (!suivis().length) return '<header><h1>Nouveau ticket</h1></header><p>Aucun projet n’est encore suivi. <a href="#projets">Choisir un projet à suivre</a></p>'
  return `<header><h1>Nouveau ticket</h1></header><form class="fiche etroit" data-f="creer"><label for="n-projet">Projet</label><select id="n-projet">${options(suivis().map(p => [p.id, p.name]), brouillons['n-projet'] ?? (filtre.projet || suivis()[0].id))}</select>${formulaire('n')}${erreur('n')}<div class="actions"><button class="b plein">Créer le ticket</button></div></form>`
}

function detail(id) {
  const t = trouver(id)
  if (!t) return `<header><h1>Ticket introuvable</h1></header><p>${esc(id)} n’existe pas, ou se trouve sur une autre branche git. <a href="#tickets">Tous les tickets</a></p>`
  const mode = modes[id], libre = t.status !== 'done'
  const annexes = mode === 'modifier' ? `<form data-f="modifier" data-id="${id}">${formulaire(`m-${id}`, t)}${erreur(id)}<div class="actions"><button class="b plein">Enregistrer</button>${bouton('retour', 'Retour', id)}</div></form>`
    : mode && mode !== 'renvoyer' ? saisie(t, mode)
    : `${attend(t) ? '' : erreur(id)}<div class="actions">${t.status === 'todo' ? bouton('copier', 'Copier la demande pour un agent', id) : ''}${t.status === 'doing' ? bouton('liberer', 'Remettre à faire', id) : ''}${libre ? bouton('modifier', 'Modifier', id) : ''}${bouton('noter', 'Ajouter une note', id)}${libre ? bouton('clore', 'Clore sans suite', id) : ''}</div>`
  return `<article id="fiche"><section class="tete${attend(t) ? ' vive' : ''}" ${teinte(t.p)}><p class="petit"><span>${t.id}, <span class="nom">${esc(t.p.name)}</span></span><span>${STATUTS[t.status]}, ${age(t.updated)}</span></p><h1>${esc(t.title)}</h1>${attend(t) ? `<div class="md">${rendu(t)}</div>${decision(t)}` : ''}</section>
<div class="deux"><section class="fiche"><h2>Demande</h2><p>Priorité ${PRIORITES[t.priority].toLowerCase()}, créé ${new Date(t.created).toLocaleDateString('fr-FR', { dateStyle: 'long' })}</p><div class="md">${md(t.description)}</div>${annexes}</section>
<section class="fiche"><h2>Journal</h2><ol class="journal">${[...t.journal].reverse().map(e => `<li><p><b>${e.by === 'agent' ? 'Agent' : 'Toi'}${e.status ? `, ${STATUTS[e.status].toLowerCase()}` : ''}</b><time datetime="${esc(e.at)}">${new Date(e.at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</time></p>${e.message ? `<div class="md">${md(e.message)}</div>` : ''}</li>`).join('')}</ol></section></div></article>`
}

// Affichage

const PAGES = { attente: [attente, 'Ce qui m’attend'], tableau: [tableau, 'Tableau'], tickets: [liste, 'Tous les tickets'], agents: [agents, 'Agents'], projets: [pageProjets, 'Projets'], nouveau: [nouveau, 'Nouveau ticket'], ticket: [detail, 'Ticket'] }
const route = () => { const [n, ...r] = decodeURIComponent(location.hash.slice(1)).split('/'); return Object.hasOwn(PAGES, n) ? [n, r.join('/')] : ['attente', ''] }
let dernier = ''
/** Repère de l'élément actif, pour lui rendre le focus une fois la page redessinée. */
function repere(e) {
  if (!page.contains(e) || e === page) return null
  if (e.id) return `#${CSS.escape(e.id)}`
  if (e.dataset.a) return `[data-a="${e.dataset.a}"][data-id="${CSS.escape(e.dataset.id)}"]`
  return e.matches('a[href]') ? `a[href="${CSS.escape(e.getAttribute('href'))}"]` : null
}
function dessiner() {
  if (!charge || page.querySelector('.parti')) return
  const [n, arg] = route(), html = PAGES[n][0](arg), total = enAttente().length
  document.title = `${total ? `(${total}) ` : ''}${n === 'ticket' ? arg : PAGES[n][1]}, Gestion Projet Claude`
  document.querySelectorAll('nav a:not(.b)').forEach(a => a.hash === `#${n}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'))
  if (html === dernier) return
  dernier = html
  const actif = document.activeElement, cible = repere(actif), y = scrollY, x = $('#mur')?.scrollLeft ?? 0, haut = page.querySelector('.ouvert .rendu')?.scrollTop ?? 0
  const curseur = actif?.matches?.('textarea,input') ? [actif.selectionStart, actif.selectionEnd] : null
  page.innerHTML = html
  const e = cible && page.querySelector(cible)
  if (e) { e.focus({ preventScroll: true }); if (curseur) e.setSelectionRange(...curseur) }
  if ($('#mur')) $('#mur').scrollLeft = x
  const r = page.querySelector('.ouvert .rendu')
  if (r) r.scrollTop = haut
  scrollTo(0, y)
}
const viser = selecteur => page.querySelector(selecteur)?.focus()

function ouvrir(id) {
  ouvert = id
  for (const e of page.querySelectorAll('.t')) {
    const o = e.dataset.id === id
    e.classList.toggle('ouvert', o)
    e.querySelector('h2 button').setAttribute('aria-expanded', o)
    if (o) e.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
}

let minuteur, annuler = null
function avis(texte, retour) {
  $('#avis span').textContent = texte
  $('#avis button').hidden = !retour
  $('#avis').hidden = false
  annuler = retour
  clearTimeout(minuteur)
  minuteur = setTimeout(() => { $('#avis').hidden = true }, 8000)
}
$('#avis button').addEventListener('click', async () => {
  $('#avis').hidden = true
  try { const id = await annuler(); await charger(); if (id && route()[0] === 'attente') { ouvrir(id); viser(`[data-a=ouvrir][data-id="${id}"]`) } } catch (e) { avis(e.message) }
})

/** Envoie une décision, propose de l'annuler, et passe au ticket suivant sur l'accueil. */
async function decider(t, action, corps, texte) {
  const suite = await agir(t, action, corps)
  delete modes[t.id]; delete erreurs[t.id]
  for (const k of Object.keys(brouillons)) if (k.endsWith(`-${t.id}`)) delete brouillons[k]
  if (action === 'comment') return charger()
  const panneau = page.querySelector(`.t[data-id="${t.id}"]`)
  if (panneau) {
    const voisin = panneau.nextElementSibling ?? panneau.previousElementSibling
    ouvrir(voisin?.dataset.id ?? null)
    panneau.classList.add('parti'); panneau.inert = true
    await new Promise(r => setTimeout(r, matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 290))
    panneau.classList.remove('parti')
  }
  avis(texte, async () => { await agir({ ...t, revision: suite.revision }, 'undo'); return t.id })
  await charger()
  if (panneau) viser(`[data-a=ouvrir][data-id="${ouvert}"]`); else page.focus({ preventScroll: true })
}

const occupes = new Set()
/** Un double clic ne doit pas envoyer deux fois ; une erreur s'écrit à côté de l'action. */
async function tenter(cle, action) {
  if (occupes.has(cle)) return
  occupes.add(cle)
  delete erreurs[cle]
  try { await action() } catch (e) { erreurs[cle] = e.message; await charger().catch(() => {}); dessiner() } finally { occupes.delete(cle) }
}

page.addEventListener('click', v => {
  const b = v.target.closest('[data-a]')
  if (!b) return
  const { a, id } = b.dataset, t = trouver(id)
  if (a === 'ouvrir') return ouvrir(id)
  if (a === 'valider') return tenter(id, () => decider(t, 'approve', {}, `${id} validé`))
  if (a === 'projet') { filtre.projet = id; filtre.statut = 'ouverts'; filtre.q = $('#recherche').value = ''; location.hash = '#tickets'; return }
  if (a === 'statut') { filtre.statut = id; if (route()[0] === 'tickets') dessiner(); else location.hash = '#tickets'; return }
  if (a === 'copier') return tenter(id, async () => { await navigator.clipboard.writeText(`Traite le ticket ${id}.`); avis(`Demande copiée : à coller dans une session Claude ouverte dans ${t.p.name}`) })
  if (a === 'decouvrir') return tenter('decouvrir', async () => { b.disabled = true; b.textContent = 'Recherche…'; await api('/api/discover', {}); dernier = ''; await charger(); avis(pluriel(projets.length + masques.length, 'projet trouvé', 'projets trouvés')) })
  if (a === 'masquer' || a === 'afficher') return tenter(id, async () => {
    const cacher = a === 'masquer', p = [...projets, ...masques].find(p => p.path === id), changer = hidden => api('/api/hide', { path: id, hidden })
    await changer(cacher); await charger()
    avis(`${p.name} ${cacher ? 'masqué' : 'réaffiché'}`, async () => { await changer(!cacher) })
    page.focus({ preventScroll: true })
  })
  if (a === 'plan') return tenter(id, async () => { plans[id] = await api('/api/plan', { path: id }); dessiner(); viser(`form[data-id="${CSS.escape(id)}"] input, form[data-id="${CSS.escape(id)}"] .plein`) })
  if (a === 'sans-plan') { delete plans[id]; delete erreurs[id]; dessiner(); return viser(`[data-a=plan][data-id="${CSS.escape(id)}"]`) }
  delete erreurs[id]
  if (a === 'retour') { const m = modes[id]; delete modes[id]; dessiner(); return viser(`[data-a="${m}"][data-id="${id}"]`) }
  modes[id] = a
  if (a === 'liberer' && route()[0] !== 'ticket') { location.hash = `#ticket/${id}`; return }
  dessiner()
  viser(a === 'modifier' ? `#m-${id}-titre` : `#${a}-${id}`)
})

page.addEventListener('submit', v => {
  v.preventDefault()
  const { f, id, champ: c } = v.target.dataset, val = x => page.querySelector(`#${CSS.escape(x)}`).value, t = trouver(id)
  if (f === 'adopter') return tenter(id, async () => {
    const p = projets.find(p => p.path === id), r = await api('/api/adopt', { path: id, ...(p.id ? {} : { key: val(`cle-${id}`) }) })
    delete plans[id]
    await charger()
    avis(r.migration ? `${p.name} est suivi, ${r.migration} reprend son ancien suivi` : `${p.name} est à jour`)
  })
  const champs = x => ({ title: val(`${x}-titre`), description: val(`${x}-description`), priority: val(`${x}-priorite`) })
  const oublier = x => { for (const k of Object.keys(brouillons)) if (k.startsWith(x)) delete brouillons[k] }
  if (f === 'creer') return tenter('n', async () => {
    const r = await api(`/api/projects/${val('n-projet')}/tickets`, champs('n'))
    oublier('n-'); await charger(); location.hash = `#ticket/${r.id}`; avis(`${r.id} créé`)
  })
  if (f === 'modifier') return tenter(id, async () => { await agir(t, 'edit', champs(`m-${id}`)); oublier(`m-${id}`); delete modes[id]; await charger(); viser(`[data-a=modifier][data-id="${id}"]`) })
  const message = val(c)
  if (!message.trim()) { erreurs[id] = f === 'close' ? 'Écris la raison, pour t’en souvenir plus tard.' : 'Écris un message pour que l’agent sache quoi faire.'; dessiner(); return viser(`#${c}`) }
  tenter(id, () => decider(t, f, { message }, f === 'close' ? `${id} clos sans suite` : t.status === 'blocked' ? `Réponse envoyée pour ${id}` : t.status === 'doing' ? `${id} remis à faire` : `${id} renvoyé à l’agent`))
})

page.addEventListener('input', v => { if (v.target.id && !v.target.id.startsWith('f-')) brouillons[v.target.id] = v.target.value })
page.addEventListener('change', v => {
  if (v.target.id === 'f-projet') filtre.projet = v.target.value
  else if (v.target.id === 'f-statut') filtre.statut = v.target.value
  else return
  dessiner()
})
$('#recherche').addEventListener('input', v => { filtre.q = v.target.value; if (route()[0] === 'tickets') dessiner(); else if (filtre.q) location.hash = '#tickets' })
addEventListener('hashchange', () => { if (!['tickets', 'ticket'].includes(route()[0])) filtre.q = $('#recherche').value = ''; dessiner(); scrollTo(0, 0); if (!page.contains(document.activeElement) && document.activeElement !== $('#recherche')) page.focus({ preventScroll: true }) })

const theme = $('#theme'), appliquer = v => { if (v) document.documentElement.dataset.theme = v; else delete document.documentElement.dataset.theme }
theme.value = localStorage.getItem('theme') ?? ''
appliquer(theme.value)
theme.addEventListener('change', () => { localStorage.setItem('theme', theme.value); appliquer(theme.value) })

const panne = v => { $('#panne').hidden = !v }
const flux = new EventSource('/api/events')
flux.onopen = () => { panne(false); charger().catch(() => {}) }
flux.onmessage = () => charger().catch(() => {})
flux.onerror = () => panne(true)
setInterval(dessiner, 60_000)
charger().catch(e => { if (!charge) page.innerHTML = `<p class="erreur">${esc(e.message)}</p>` })
