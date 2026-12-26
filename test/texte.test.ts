import assert from 'node:assert/strict'
import { test } from 'node:test'
// @ts-expect-error module du navigateur, sans types
import { age, md } from '../web/texte.js'

test('le Markdown des tickets ne peut pas injecter de HTML', () => {
  for (const s of ['<img src=x onerror=a()>', '- <script>', '`<b>`', '```\n</pre><i>\n```', '# <u>', '**<s>**', 'https://a.fr/"onclick="x']) assert.doesNotMatch(md(s), /<(img|script|u|s|i)[ >]|"onclick=/)
  assert.doesNotMatch(md('javascript:alert(1)'), /href/)
})
test('met en forme listes, code, gras et liens', () => {
  assert.equal(md('**Fait**\n\n- un\n  suite\n- `a**b**`\n\nfin'), '<p><b>Fait</b></p><ul><li>un suite</li><li><code>a**b**</code></li></ul><p>fin</p>')
  assert.equal(md('2. b\n3. c'), '<ol start="2"><li>b</li><li>c</li></ol>')
  assert.match(md('voir https://a.fr/x.'), /href="https:\/\/a\.fr\/x\."/)
})
test('écrit les durées simplement', () => {
  const il = (min: number) => age(new Date(1e12 - min * 60_000).toISOString(), 1e12)
  assert.deepEqual([0, 5, 90, 1500, 4400].map(il), ['à l’instant', '5 min', '1 h', 'hier', '3 j'])
})
