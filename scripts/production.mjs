import { backfillOrganizations } from './orgs.mjs'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { createClerkClient } from '@clerk/backend'
import pg from 'pg'
import { memberUrl } from '../lib/database.mjs'

const {
  VERCEL_ENV,
  VERCEL_TARGET_ENV,
  AJNEON_DATABASE_URL: pool,
  AJNEON_DATABASE_URL_UNPOOLED: direct,
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: publishableKey,
  CLERK_SECRET_KEY: secretKey,
} = process.env
let stage = 'configuration'
function check(value) {
  if (!value) throw Error()
}

async function transaction(connectionString, fn, commit = false) {
  const client = new pg.Client({ connectionString, connectionTimeoutMillis: 12000 })
  try {
    await client.connect()
    await client.query('BEGIN')
    await fn(client)
    await client.query(commit ? 'COMMIT' : 'ROLLBACK')
  } finally {
    await client.end()
  }
}

async function prepare() {
  if (![VERCEL_ENV, VERCEL_TARGET_ENV].includes('production')) return
  if (pool || direct) {
    check(pool && direct)
    const runtime = memberUrl(pool)
    stage = 'Prisma migrations'
    const result = spawnSync('prisma', ['migrate', 'deploy'], {
      env: { ...process.env, DIRECT_URL: direct },
      encoding: 'utf8',
      timeout: 90000,
    })
    if (result.status !== 0) {
      const codes = (result.stdout + result.stderr).match(/\bP[0-9]{4}\b|\b[0-9]{5}\b/g)
      if (codes) console.error('Migration status codes', codes.slice(0, 4))
      throw Error()
    }
    console.log('Production database migrations applied.')
    stage = 'restricted role setup'
    await transaction(
      direct,
      async (db) => {
        await db.query("SELECT pg_advisory_xact_lock(hashtext('anti-jobster/roles'))")
        const { rowCount } = await db.query("SELECT 1 FROM pg_roles WHERE rolname='anti_jobster_app'")
        if (rowCount) return
        // Keep secrets out of SQL text, arguments, build logs and query history.
        await db.query("SELECT set_config('app.bootstrap', $1, true) IS NOT NULL", [
          new URL(runtime).password,
        ])
        await db.query(`DO $do$
        BEGIN
          EXECUTE format('CREATE ROLE anti_jobster_app LOGIN INHERIT NOCREATEDB NOCREATEROLE PASSWORD %L',
            current_setting('app.bootstrap'));
        END $do$`)
        await db.query('GRANT anti_jobster_member TO anti_jobster_app')
      },
      true,
    )
    stage = 'restricted pool connection and rollback check'
    for (let attempt = 0; ; attempt++) {
      try {
        await transaction(runtime, smoke)
        break
      } catch (e) {
        if (attempt >= 3 || !['28P01', '28000', '57P03', 'ECONNRESET'].includes(e?.code)) throw e
        await delay(1000 * (attempt + 1))
      }
    }
    console.log('Restricted pooled role, write, cross-account isolation and rollback verified.')
  }
  if (publishableKey || secretKey || process.env.AJ_CLERK_ORGS === 'enabled') {
    stage = 'live Clerk key pair required'
    check(/^pk_live_\S+$/.test(publishableKey) && /^sk_live_\S+$/.test(secretKey))
    stage = 'Clerk production instance verification'
    const instance = await createClerkClient({ secretKey, publishableKey }).instance.get()
    check(instance.environmentType === 'production')
    console.log('Clerk production instance confirmed via Backend API.')
    stage = 'Clerk Organizations'
    await backfillOrganizations()
  }
}

// Synthetic keys exist only inside this rolled-back transaction. Never query real accounts.
async function smoke(db) {
  const id = 'probe-' + randomUUID()
  const checkRole = await db.query(`SELECT NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls)
    AND current_user='anti_jobster_app' AND pg_has_role(current_user,'anti_jobster_member','USAGE')
    AND row_security_active('"Seeker"') AND row_security_active('"Decision"')
    AND row_security_active('"Application"') AND row_security_active('"SeekerSetup"')
        AND row_security_active('aj_team') AND row_security_active('aj_member') AND row_security_active('aj_invite')
        AND row_security_active('aj_opening') AND row_security_active('aj_thread')
        AND row_security_active('aj_review_event') AND row_security_active('aj_card')
        AND row_security_active('aj_block') AND row_security_active('aj_meter') AND row_security_active('aj_message') AND row_security_active('aj_receipt') AS permitted FROM pg_roles WHERE rolname=current_user`)
  check(checkRole.rows[0]?.permitted)
  const as = (identity) => db.query("SELECT set_config('app.user_id', $1, true)", [identity])
  await as(id)
  await db.query('INSERT INTO "Seeker" ("userId","updatedAt") VALUES ($1,now())', [id])
  await db.query(
    `INSERT INTO "Decision" ("userId","jobId","choice","updatedAt") VALUES ($1,'probe','save',now())`,
    [id],
  )
  await db.query(
    `INSERT INTO "Application" ("userId","jobId","snapshot","stage","updatedAt") VALUES ($1,'probe','{}','applied',now())`,
    [id],
  )
  await db.query(`INSERT INTO "SeekerSetup" ("userId",version,step,draft) VALUES ($1,1,1,'{}')`, [id])
  const read = () =>
    db.query(
      `SELECT 1 FROM "Seeker" JOIN "Decision" USING ("userId")
    JOIN "Application" USING ("userId") WHERE "userId"=$1`,
      [id],
    )
  check((await read()).rowCount === 1)
  for (const other of [id + '-other', '']) {
    await as(other)
    for (const table of ['Seeker', 'Decision', 'Application', 'SeekerSetup']) {
      check((await db.query('SELECT 1 FROM "' + table + '" WHERE "userId"=$1', [id])).rowCount === 0)
      check(
        (await db.query('UPDATE "' + table + '" SET "updatedAt"=now() WHERE "userId"=$1', [id]))
          .rowCount === 0,
      )
    }
  }
  // Synthetic rows are never committed and have no corresponding Clerk users.
  await as(id)
  const team = randomUUID(),
    job = 'native-' + randomUUID(),
    thread = randomUUID()
  const actor = id + '-recruiter',
    candidate = id + '-seeker'
  await db.query("INSERT INTO aj_team(id,owner_id,name) VALUES ($1,aj_actor(),'Release check')", [team])
  await db.query(
    "INSERT INTO aj_member(team_id,owner_id,user_id,name,role) VALUES ($1,aj_actor(),aj_actor(),'Fixture','owner')",
    [team],
  )
  const digest = randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', '')
  await db.query(
    "INSERT INTO aj_invite(team_id,owner_id,name,digest) VALUES ($1,aj_actor(),'Fixture',$2)",
    [team, digest],
  )
  await as(actor)
  check((await db.query('SELECT aj_accept_invite($1) AS id', [digest])).rows[0].id === team)
  await as(id)
  await db.query(
    `INSERT INTO aj_opening(id,team_id,owner_id,assignee,title,location,mode,type,description,skills,status,published)
    SELECT $1,$2,aj_actor(),id,'Fixture','Fixture','On-site','Full-time','Temporary release check','{}','published',now()
    FROM aj_member WHERE team_id=$2 AND user_id=$3`,
    [job, team, actor],
  )
  await as(candidate)
  await db.query(
    "INSERT INTO aj_thread(id,team_id,job_id,seeker,alias,company,title) VALUES ($1,$2,$3,aj_actor(),'Fixture','Fixture','Fixture')",
    [thread, team, job],
  )
  const message = (side) =>
    db.query(
      "INSERT INTO aj_message(thread_id,sender,side,body,request_id) VALUES ($1,aj_actor(),$2,'Fixture',gen_random_uuid())",
      [thread, side],
    )
  const count = async () =>
    (await db.query('SELECT 1 FROM aj_message WHERE thread_id=$1', [thread])).rowCount
  await message('seeker')
  await as(actor)
  check((await count()) === 1)
  await message('company')
  await as(id)
  check((await count()) === 2)
  await db.query('DELETE FROM aj_member WHERE team_id=$1 AND user_id=$2', [team, actor])
  for (const other of [actor, id + '-other', '']) {
    await as(other)
    check((await count()) === 0)
  }
  await as(candidate)
  check((await count()) === 2)
}

prepare().catch((e) => {
  const code = /^[0-9A-Z]{5}$/.test(e?.code) ? e.code : ''
  console.error('Release stopped at', stage, code)
  process.exitCode = 1
})
