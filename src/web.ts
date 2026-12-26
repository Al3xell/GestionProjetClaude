// Lance l'interface. `--ouvrir` ouvre aussi le navigateur ; si elle tourne déjà, ne fait que l'ouvrir.
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { APP, createWebServer } from './server.ts'

const port = Number(process.env.GPC_PORT ?? 4680), url = `http://127.0.0.1:${port}/`
const data = process.env.GPC_DATA ?? join(import.meta.dirname, '..', 'data')

function open() {
  if (!process.argv.includes('--ouvrir')) return
  const [command, ...args] = process.platform === 'win32' ? ['rundll32', 'url.dll,FileProtocolHandler', url] : [process.platform === 'darwin' ? 'open' : 'xdg-open', url]
  spawn(command!, args, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref()
}
const server = createWebServer({ colorsFile: join(data, 'couleurs.json') })
server.on('error', async (e: NodeJS.ErrnoException) => {
  const ours = e.code === 'EADDRINUSE' && await fetch(`${url}api/ping`, { signal: AbortSignal.timeout(3000) }).then(r => r.json()).then(v => (v as { app?: string }).app === APP, () => false)
  if (ours) { console.log(`Déjà ouvert : ${url}`); return open() }
  console.error(e.code === 'EADDRINUSE' ? `Le port ${port} est pris par un autre programme : en choisir un autre avec GPC_PORT` : e.message)
  process.exitCode = 1
})
server.listen(port, '127.0.0.1', () => { console.log(`Gestion Projet Claude : ${url}\nFermer cette fenêtre arrête l'application.`); open() })
