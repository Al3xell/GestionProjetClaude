// Mise en forme des textes. Tout ce qui vient d'un ticket est échappé ici.
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

export function age(iso, now = Date.now()) {
  const min = Math.floor((now - Date.parse(iso)) / 60_000)
  if (min < 1) return 'à l’instant'
  if (min < 60) return `${min} min`
  if (min < 24 * 60) return `${Math.floor(min / 60)} h`
  const jours = Math.floor(min / 1440)
  return jours === 1 ? 'hier' : jours < 30 ? `${jours} j` : new Date(iso).toLocaleDateString('fr-FR')
}

const ligne = s => s.split(/(`[^`]+`)/).map(x => /^`[^`]+`$/.test(x) ? `<code>${esc(x.slice(1, -1))}</code>`
  : x.split(/(https?:\/\/[^\s<>"')]+)/).map((y, i) => i % 2 ? `<a href="${esc(y)}" target="_blank" rel="noreferrer">${esc(y)}</a>` : esc(y).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')).join('')).join('')

/** Markdown courant : titres, listes, code, gras et liens. */
export function md(source) {
  const out = []
  let liste = null, para = []
  const finPara = () => { if (para.length) out.push(`<p>${para.map(ligne).join('<br>')}</p>`); para = [] }
  const finListe = () => { if (liste) out.push(`<${liste.type}${liste.debut > 1 ? ` start="${liste.debut}"` : ''}>${liste.items.map(i => `<li>${ligne(i)}</li>`).join('')}</${liste.type}>`); liste = null }
  const fin = () => { finPara(); finListe() }
  const lignes = String(source ?? '').split('\n')
  for (let i = 0; i < lignes.length; i++) {
    const l = lignes[i]
    if (/^\s*```/.test(l)) {
      fin()
      const code = []
      while (++i < lignes.length && !/^\s*```/.test(lignes[i])) code.push(lignes[i])
      out.push(`<pre>${esc(code.join('\n'))}</pre>`)
      continue
    }
    const titre = /^#{1,6}\s+(.*)/.exec(l), item = /^\s*(?:[-*]|(\d+)[.)])\s+(.*)/.exec(l)
    if (!l.trim()) finPara()
    else if (titre) { fin(); out.push(`<h4>${ligne(titre[1])}</h4>`) }
    else if (item) {
      finPara()
      const type = item[1] ? 'ol' : 'ul'
      if (liste?.type !== type) { finListe(); liste = { type, debut: Number(item[1] ?? 1), items: [] } }
      liste.items.push(item[2])
    } else if (liste && /^\s+/.test(l)) liste.items[liste.items.length - 1] += ' ' + l.trim()
    else { finListe(); para.push(l) }
  }
  fin()
  return out.join('')
}
