// Lancé en plusieurs exemplaires par tickets.test.ts.
import { FileTicketStore } from '../src/file-store.ts'
import { Tickets } from '../src/tickets.ts'
const [root, project, id, name] = process.argv.slice(2) as [string, string, string, string]
const tickets = new Tickets(new FileTicketStore(root, JSON.parse(project)), 'agent')
for (let i = 0; i < 8; i++) await tickets.comment(id, `${name}-${i}`)
