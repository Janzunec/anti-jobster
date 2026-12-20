import { databaseUrl } from '../lib/database.mjs'
export const dynamic = 'force-dynamic'
import { clerkConfigured, seekerSession } from '../lib/session'
import Workspace from './workspace'
export default async function Home() {
  const session = await seekerSession()
  return (
    <Workspace
      initialUser={session?.userId ?? null}
      clerk={clerkConfigured}
      database={!!databaseUrl()}
    />
  )
}
