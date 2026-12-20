// Called by the production build after Prisma migrations, bootstrap and the
// rolled-back smoke test. Never import keys, look up users or change settings
// in a preview, a local build, or before explicit Organizations activation.
import pg from 'pg'
import { databaseUrl } from '../lib/database.mjs'

function check(condition, reason) {
  if (!condition) throw Error(reason)
}

export function productionOrganizations(env) {
  return (
    env.AJ_CLERK_ORGS === 'enabled' && [env.VERCEL_ENV, env.VERCEL_TARGET_ENV].includes('production')
  )
}

// This planner is also exercised offline against the test Clerk transport.
// Adapt only completely unbound legacy teams. Releasing another build must
// never restore a deleted membership, recreate an org, or change a role.
export async function projectTeam(team, members, authority) {
  if (team.clerk_org_id) {
    check(
      members.every((m) => m.clerk_membership_id),
      'partial membership binding',
    )
    return null
  }
  check(!members.some((m) => m.clerk_membership_id), 'partial team binding')
  check(members.length > 0 && members.length <= 20, 'team size')
  const owner = members.filter((m) => m.role === 'owner')
  check(owner.length === 1 && owner[0].user_id === team.owner_id, 'owner binding')
  const users = new Set()
  for (const member of members) {
    check(
      !users.has(member.user_id) && /^user_[a-zA-Z0-9_-]{1,123}$/.test(member.user_id),
      'user binding',
    )
    check(member === owner[0] || member.role === 'recruiter', 'unknown role')
    users.add(member.user_id)
  }
  const { orgId, membershipId } = await authority.create(team.id, team.name, team.owner_id)
  const bindings = new Map([[owner[0].id, membershipId]])
  for (const member of members) {
    if (member.role === 'recruiter') bindings.set(member.id, await authority.add(orgId, member.user_id))
  }
  return { orgId, bindings }
}

async function transaction(client, task) {
  await client.query('BEGIN')
  try {
    const value = await task()
    await client.query('COMMIT')
    return value
  } catch (e) {
    await client.query('ROLLBACK')
    throw e
  }
}

export async function verifyConnections(owner, runtime) {
  // The maintenance policy applies only to the non-runtime migration role.
  const migration = await owner.query(`SELECT
    current_user <> 'anti_jobster_app'
    AND pg_get_userbyid(c.relowner)=current_user
    AND c.relrowsecurity AND c.relforcerowsecurity
    AND (NOT row_security_active(c.oid) OR EXISTS (
      SELECT 1 FROM pg_policy p WHERE p.polrelid=c.oid AND p.polcmd='*'
      AND (SELECT oid FROM pg_roles WHERE rolname=current_user)=ANY(p.polroles)
    )) AS ok FROM pg_class c WHERE c.oid='public.aj_team'::regclass`)
  check(migration.rows[0]?.ok, 'maintenance role')
  const restricted = await runtime.query(`SELECT
    NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls)
    AND pg_has_role(current_user,'anti_jobster_member','USAGE')
    AND NOT pg_has_role(current_user,(SELECT relowner FROM pg_class WHERE oid='public.aj_team'::regclass),'MEMBER')
    AND row_security_active('aj_team') AND row_security_active('aj_member')
    AND row_security_active('aj_invite') AND row_security_active('aj_opening')
    AND row_security_active('aj_thread') AND row_security_active('aj_message')
    AND row_security_active('aj_receipt') AS ok
    FROM pg_roles WHERE rolname=current_user`)
  check(restricted.rows[0]?.ok, 'runtime role')
}

// Only the migration connection may populate binding columns. Check the
// roster separately through the restricted application login under the
// recorded owner's transaction-local identity before creating anything.
async function confirmRoster(runtime, team, members) {
  await transaction(runtime, async () => {
    await runtime.query("SELECT set_config('app.user_id',$1,true)", [team.owner_id])
    const result = await runtime.query(
      `SELECT m.id,m.user_id,m.role FROM aj_member m
      JOIN aj_team t ON m.team_id=t.id AND m.owner_id=t.owner_id
      WHERE t.id=$1 AND t.owner_id=aj_actor() ORDER BY m.id`,
      [team.id],
    )
    check(
      result.rows.length === members.length &&
        result.rows.every(
          (row, i) =>
            row.id === members[i].id &&
            row.user_id === members[i].user_id &&
            row.role === members[i].role,
        ),
      'restricted roster check',
    )
  })
}

export async function bindLegacyTeam(owner, runtime, id, organizations) {
  return transaction(owner, async () => {
    await owner.query("SELECT pg_advisory_xact_lock(hashtextextended('anti-jobster/organizations',0))")
    await owner.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', ['team:' + id])
    const [team] = (
      await owner.query('SELECT id,name,owner_id,clerk_org_id FROM aj_team WHERE id=$1 FOR UPDATE', [id])
    ).rows
    check(team, 'stale team')
    const { rows } = await owner.query(
      `SELECT id,user_id,role,clerk_membership_id FROM aj_member
           WHERE team_id=$1 ORDER BY id FOR UPDATE`,
      [id],
    )
    if (!team.clerk_org_id) await confirmRoster(runtime, team, rows)
    const plan = await projectTeam(team, rows, organizations)
    if (!plan) return false
    const update = await owner.query(
      'UPDATE aj_team SET clerk_org_id=$1 WHERE id=$2 AND clerk_org_id IS NULL',
      [plan.orgId, id],
    )
    check(update.rowCount === 1, 'unexpected team change')
    for (const [memberId, binding] of plan.bindings) {
      const result = await owner.query(
        `UPDATE aj_member SET clerk_membership_id=$1
            WHERE id=$2 AND team_id=$3 AND clerk_membership_id IS NULL`,
        [binding, memberId, id],
      )
      check(result.rowCount === 1, 'unexpected membership change')
    }
    return true
  })
}

export async function backfillOrganizations() {
  if (!productionOrganizations(process.env)) return
  let stage = 'configuration'
  try {
    await prepareOrganizations((step) => {
      stage = step
    })
  } catch (error) {
    // SDK and database errors can contain private information. Log only
    // fixed stage labels and let the release script handle the failure.
    console.error('Clerk Organizations stopped at', stage)
    throw error
  }
}

async function prepareOrganizations(at) {
  const secretKey = process.env.CLERK_SECRET_KEY
  const direct = process.env.AJNEON_DATABASE_URL_UNPOOLED || process.env.DIRECT_URL
  const pooled = databaseUrl()
  check(secretKey?.startsWith('sk_live_') && direct && pooled, 'production configuration')
  at('instance verification')
  const { createClerkClient } = await import('@clerk/backend')
  const api = createClerkClient({ secretKey })
  const instance = await api.instance.get()
  check(instance.environmentType === 'production', 'live Clerk instance')
  at('organization settings')
  const settings = await api.instance.getOrganizationSettings()
  check(settings.enabled, 'Clerk Organizations disabled')
  at('authority import')
  const { tsImport } = await import('tsx/esm/api')
  const { organizations } = await tsImport('../lib/organizations.ts', import.meta.url)
  check(organizations?.create && organizations?.add, 'missing authority')
  at('database connections')
  const options = { connectionTimeoutMillis: 10000 }
  const owner = new pg.Client({ ...options, connectionString: direct })
  const runtime = new pg.Client({ ...options, connectionString: pooled })
  try {
    await owner.connect()
    await runtime.connect()
    at('migration and runtime role verification')
    await verifyConnections(owner, runtime)
    at('organization inventory and capacity')
    const inventory = await owner.query(`SELECT t.id, count(m.id)::int AS seats,
      (t.clerk_org_id IS NULL OR bool_or(m.clerk_membership_id IS NULL)) AS pending
      FROM aj_team t LEFT JOIN aj_member m ON m.team_id=t.id
      GROUP BY t.id ORDER BY t.id`)
    check(
      inventory.rowCount <= 100 && inventory.rows.every((r) => r.seats > 0 && r.seats <= 20),
      'organization capacity',
    )
    let migrated = 0
    at('legacy team and membership binding')
    for (const { id, pending } of inventory.rows) {
      if (!pending) continue
      if (await bindLegacyTeam(owner, runtime, id, organizations)) migrated++
    }
    at('final binding verification')
    const unbound = await owner.query(`SELECT 1 FROM aj_team WHERE clerk_org_id IS NULL
      UNION ALL SELECT 1 FROM aj_member WHERE clerk_membership_id IS NULL LIMIT 1`)
    check(!unbound.rowCount, 'concurrent migration change')
    console.log('Clerk Organizations ready. Newly bound teams:', migrated)
  } finally {
    await Promise.allSettled([runtime.end(), owner.end()])
  }
}
