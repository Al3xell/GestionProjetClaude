import { lstat, mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

export const lf = (s: string) => s.replace(/\r\n/g, '\n')
export const errorCode = (e: unknown) => (e as NodeJS.ErrnoException).code

/** Un lien symbolique ferait lire ou écrire hors du projet. */
export async function refuseSymlinks(root: string, paths: string[]) {
  for (const p of paths) {
    const info = await lstat(join(root, p)).catch(() => null)
    if (info?.isSymbolicLink()) throw new Error(`${p} est un lien symbolique : opération refusée`)
  }
}

/** Remplace un fichier d'un coup : un lecteur ne voit jamais un fichier à moitié écrit. */
export async function writeAtomic(file: string, content: string) {
  await mkdir(dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
  try {
    await writeFile(temp, content, { flag: 'wx' })
    for (let attempt = 0; ; attempt++) {
      try { return await rename(temp, file) } catch (e) {
        // Windows refuse le remplacement tant qu'un autre programme lit le fichier.
        if (attempt >= 20 || !['EPERM', 'EACCES', 'EBUSY'].includes(errorCode(e) ?? '')) throw e
        await wait(15)
      }
    }
  } finally { await rm(temp, { force: true }) }
}
