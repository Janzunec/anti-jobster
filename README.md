# Anti-Jobster

Give your scrolling a job. Explore 11 public employer boards and direct company openings. Build a shortlist, start private conversations and track applications. Hiring teams can publish roles, invite recruiters and answer candidates.

## Run locally

Use Node.js 22.18 or newer on a supported LTS line and npm. From this folder, run

```sh
npm ci
npm run dev
```

Open [localhost on port 3210](http://localhost:3210/). Use this exact hostname for Clerk. If this port is already serving your workspace preview, you can just open it. For a production build, stop the dev server first and run `npm run build` followed by `npm start`.

- Public discovery needs internet access to employer boards. There are no bundled mock listings. The archive has no account keys or database credentials.
- Fresh installs run as guests until Clerk is configured. Guest activity stays in memory in this tab, disappears on reload or account switch, and never merges into another person's account.
- If Clerk is connected but both supported database configurations are absent, sign-in works and the app labels the session as temporary. When a configured database fails, the interface reports a sync error and offers a retry. There is no filesystem or browser database fallback.
- The workspace preview has a temporary Clerk development instance. Keep the local `.env.local` and `.clerk/` private. The source archive deliberately excludes them.

## Using the app

Swipe left to pass and right to save. Mouse drag and touch both work. Press **←** to pass, **↑** for details, **→** to save, or **Z** to undo. The on-screen buttons perform the same actions. Open the live job count to inspect each employer's source, status, and last successful refresh. The seven-day switch uses employer publication timestamps and excludes stale sources.

Profile accepts a target job and up to 24 comma-separated skills. You can turn off learning or clear passes. Filters accept keywords, one location, work arrangements, job types, comma-separated exclusions and a listed-pay requirement. A selected constraint requires evidence in the listing. Remote jobs can have geographic limits. Location matching uses employer text and aliases. It cannot determine work authorization.

Open **Details** to read the employer's description and follow the external link. **Save** records private interest. **Log application** and subsequent stage changes are manual entries, with editable notes. An interview status reflects what the seeker entered. Imported jobs have no company inbox. Saving or tracking never sends an application, starts a conversation or implies recruiter interest. Missing openings stay in history. If a board is unavailable, the UI treats availability as unknown.

## Job seekers and hiring teams

New members choose **Job seeker** or **Hiring**. A seeker can skip any profile field, go back, review and edit. Drafts resume after sign-in. Existing profiles with saved activity go straight to discovery. Open **Profile** to finish or edit setup. Goals, skills, related training, work modes, locations, schedule and visible pay can boost roles. Work situation changes the guidance only. Hard exclusions come from Filters.

Choose **Hiring workspace** in the sidebar or Profile. Select a team or **Create or join a company**. Owners manage company information, create expiring recruiter links on Team and assign openings. Invite recipients verify the company and recruiter label before acceptance. No mail is sent. **Personal** returns to the job seeker side. Each company is self-registered and unverified.

Save a new opening as a draft, assign an active recruiter and publish. A published opening appears in the feed and **Direct posts** switch on refresh. The candidate must explicitly select **Message team** and provide a display name and first message. The company sees that name, the role, messages, timestamps and read status. A candidate can block further replies. The owner and assigned recruiter can respond in Inbox. Owners retain access when the assignment changes. Closing a role stops new contacts and preserves existing conversations. Company replies use the team identity.

## Free interview practice

Visit [the interview kit](https://anti-jobster.vercel.app/promo) or open `/promo` locally. Enter `ASIANLIVES` for the Asian Lives Matter promo. Anyone can use it without an account. There is no paid entitlement or identity check. The worksheet stays in tab memory until you leave. Print it or download the text file to keep your answers. Run `node tests/promo.mjs --production` for the signed-out release checks.

## Connect Clerk

The app uses the official [Next.js Clerk SDK](https://clerk.com/docs/nextjs/getting-started/quickstart). The existing workspace already has a development instance. On a clean copy without keys, one option is to provision a new, claimable development instance using [Clerk accountless setup](https://clerk.com/blog/accountless-setup-clerk-init-nextjs).

```sh
npx -y clerk@latest init --framework next --pm npm --accountless --no-skills
```

Alternatively put the publishable key and secret key of the **same** Clerk application into `.env.local`, following `.env.example`. Restart after changes. Keep the same Clerk application to preserve the mapping to user IDs. Use a domain-configured production Clerk instance for a public release. The secret never belongs in a client environment variable.

Clerk middleware verifies the session. Server handlers use [auth()](https://clerk.com/docs/nextjs/reference/app-router/auth) to select the owner. Missing authentication returns HTTP 401 on account routes. `lib/session.ts` has the optional future Gold entitlement boundary. Without `CLERK_GOLD_PLAN`, it returns false. If a user plan is configured later, the server can check its slug via `has`. Enforce any future premium action at its server endpoint. No paywall, prices, checkout, charges, or payment provider are active.

## Configure Neon and Vercel

### Vercel Marketplace setup used by Anti-Jobster

The [production app](https://anti-jobster.vercel.app) uses the Next.js preset with the repository root and the default npm build. Production alone is connected to two dedicated resources. No keys belong in the repository or logs.

- The [Clerk integration](https://clerk.com/docs/guides/development/integrations/platforms/vercel-marketplace) supplies the live pair. During deployment the build checks both key types and calls the Clerk Backend API to confirm a production instance. For a stable Vercel subdomain, the SDK proxies the Clerk Frontend API at `/__clerk`. Include the base path and descendants in the middleware matcher. Verify the proxy on Clerk's Domains page after publishing that route. Use the in-app sign-in and sign-up pages since the [hosted Account Portal is unavailable on this hostname](https://clerk.com/docs/guides/development/migrating/vercel#choose-your-production-domain).
- The Neon connection uses the prefix `AJNEON` with sensitive production variables. The production build uses the unpooled URL to deploy Prisma migrations and create a restricted login once. It verifies the pooled login, RLS on private tables, a synthetic company and recruiter exchange, revocation, cross-account isolation and denial with no identity. The probe rolls back. Failed checks stop the build.
- The application uses `anti_jobster_app` on the pooler. Its password is derived in memory by HMAC-SHA256 with a dedicated label, pool hostname and database name under the integration-managed random password. The provider also supplies owner credentials to the server environment. Protect all access to this project and its release code. The request path never connects as the owner. For separate secret scopes use the independent setup below.
- Before rotating the managed password or changing the pool hostname, coordinate rotation of the restricted login during maintenance. The installer will leave an existing role alone. A mismatched login blocks release. Keep previews on separate resources and review migrations for backwards compatibility before pushing to main.
- For production readiness, confirm the signed-out state endpoint rejects requests, `/api/health` reports storage ready, sign-in and sign-up pages load, and the employer feed is current. Review provider quotas, employer reuse terms, and retention and deletion procedures before inviting a wider audience.

### Independent runtime and migration secrets

Use a dedicated database and separate development, preview and production environments. [Neon roles](https://neon.com/docs/manage/roles) created with SQL can be restricted to the required grants. [Prisma PostgreSQL setup](https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/postgresql) describes the two connection strings.

1. In a trusted migration shell, set `DIRECT_URL` to the **direct, unpooled** TLS connection for a schema owner that can create roles. The Prisma CLI reads the shell or a private `.env` file through dotenv. It does not automatically use Next's `.env.local`. Run `npm run db:deploy`. SQL migrations in `prisma/migrations` are authoritative. Use PostgreSQL 15+ for column-specific foreign-key actions. The setup and hiring tables use parameterized Prisma SQL and are intentionally maintained in SQL. Never use `db push` or accept generated table drops against this database.
2. Connect as the administrator. Follow the [Neon restricted login procedure](https://neon.com/docs/manage/roles#create-a-restricted-role-without-exposing-its-password) to create a dedicated restricted role, grant it membership as shown below, and enable its login. For a standalone PostgreSQL test instance that supports psql password setup, the following commands also work.

```sql
CREATE ROLE anti_jobster_app LOGIN INHERIT NOCREATEDB NOCREATEROLE;
GRANT anti_jobster_member TO anti_jobster_app;
\password anti_jobster_app
```

3. Use the **pooled** Neon connection with this restricted login in `DATABASE_URL` for the application. Keep the provider's TLS parameters and encode special characters in credentials. Remove `DIRECT_URL` from the web runtime. Never give the runtime login a privileged role, table ownership, or permission to bypass RLS. The adapter opens at most three connections per warm function instance.
4. For local account sync, put the pooled URL in `.env.local` and restart. For Vercel, import the source root as a Next.js project. Set `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, and the restricted `DATABASE_URL` in the relevant [environment](https://vercel.com/docs/environment-variables/managing-environment-variables). Use `npm ci` and the default [build command](https://vercel.com/docs/builds/configure-a-build) `npm run build`. Apply future migrations in a separate trusted release step before updating the runtime. Never point preview deployments at production user data.
5. Leave the managed AJNEON variables unset for this option. Configure no production secrets in previews.

## Web Analytics

The production layout loads [Vercel Web Analytics](https://vercel.com/docs/analytics/quickstart) through `@vercel/analytics/next`. Enable standard Web Analytics in the project dashboard before deployment. No credentials or extra services are required. The client allows only the home, promo and privacy routes and checks the current URL, event URL and referrer. Pages with queries, fragments or authentication paths are excluded. There are no custom events, account IDs, form fields or job-level metrics. Swiping and switching in-page tabs do not count as additional page views. Keep this allowlist and the privacy page in sync when adding public routes.

## API and isolation

| Route | Behavior |
| --- | --- |
| `GET /api/health` | Public coarse Clerk configuration and restricted database readiness, without account records |
| `GET /api/jobs` | Public summaries and per-board timestamps, counts, and status |
| `GET /api/jobs?id=…` | Full normalized description for a single listing |
| `GET /api/state` | Verified caller's profile, settings, decisions, tracked applications, revision, and entitlement result |
| `GET /api/setup`, `POST /api/setup` | Own setup draft, completion and preference review. Writes use both a setup version and a seeker revision |
| `POST /api/network` | Authenticated company, membership, invitation, opening and mailbox actions. See the strict discriminated union in `lib/teams.ts` |
| `PATCH /api/state` | One validated change at a supplied revision, with a client request UUID for retries |

The PATCH body carries `revision`, `requestId` and one `change` of kind `profile`, `filters`, `choose`, `track`, or `resetPasses`. The shape is defined in `lib/changes.ts`. Same-origin JSON requests include an `x-seeker` consistency check against the verified Clerk session to stop stale tabs from crossing accounts. Clients cannot supply owners, entitlement grants or job snapshots. All private responses use private, no-store caching.

The server sets `app.user_id` transaction-locally with parameterized SQL on the same connection as Prisma queries. It checks active RLS and login privileges. Private tables enforce individual or participant policies for reads and writes. Unbound requests fail closed. RLS is defense in depth against query mistakes. Treat the runtime database credential as trusted server-only material since a database client able to execute arbitrary SQL can also set custom transaction variables.

`Seeker` owns the profile, preferences and revision. `Decision` and `Application` independently reference the seeker with composite keys of owner and public job ID. Saves and applications keep small employer snapshots. Passes keep only the ID. A versioned write and its rows commit together. The client queues optimistic changes in order, retries a lost reply using the same UUID, and restores authoritative progress on a genuine revision conflict. A conflicting tab may have to repeat pending changes. Undo history is limited to the last 100 deck choices in the current view.

**Company access.** The server takes identity only from Clerk. The header catches stale sessions. A membership is unique per account and team. Composite keys constrain recruiter assignment to the owning team. An owner can revoke access, which clears assignments. A new company has no rights over same-name employers. Only a published `native-<uuid>` can receive an initial message. Public projections omit staff, accounts, invitations and messages. The posting ID is independent of company names, URLs and imported jobs.

**Invitation security.** Each link has 32 random bytes, expires after 48 hours and grants recruiter access to the first signed-in person who accepts it. It is a bearer invitation, so share it privately and revoke a misplaced link. Only a digest is stored in Postgres. The fragment is stripped before opening sign-in, with a temporary same-tab handoff. A single restricted function consumes an unexpired invitation and inserts membership atomically. Its migration role owns the two tables without forced RLS. RLS stays active for the runtime login on both. All other private tables force RLS.

**Message privacy.** One thread per seeker and opening. Per-reader cursors move forward. Assignment or membership loss removes access on the server and the next active poll clears visible history. Active threads poll every six seconds, lists every 15 seconds and the navigation badge every 30 seconds. Hidden tabs pause. Sender request IDs deduplicate retries. Limits are 20 messages per minute and 10 new conversations per hour per account. No unsolicited recruiter outreach, attachment delivery, verification claims, automatic applications or external notifications. Company names and titles in threads reflect the first contact.

**Release and rollback.** Migrations 003–005 add tables, policies and functions before the new build starts serving. They preserve the original seeker tables. Restore the preceding Vercel deployment if verification fails. Keep the new tables and use a forward migration to correct issues. The prior version can continue to serve its original data during repair. Production checks use a synthetic transaction that rolls back without committing test records. Do not copy production data into tests.

## Discovery and evaluation

The public inputs are [Greenhouse](https://docs.greenhouse.io/job-board.html) and [Ashby](https://developers.ashbyhq.com/docs/public-job-posting-api) employer feeds. Each warm instance caches public listings for 30 minutes. On failure it can mark an earlier response as cached for up to seven days. Cold instances have no offline copy. The client refreshes on visibility changes or every 30 minutes while open. Titles, posting times and links originate with the boards. Skill tags, shift labels, pay ranges, summaries and some work modes are extracted heuristically. Check requirements, pay period, geography, and active status with the employer.

The first visit rotates employers and favors varied roles and recent listings with useful information. Client-side ranking filters previously decided roles, equivalent URLs, and normalized employer/title/location duplicates. It considers the stated role, level, transferable skills and related fields. Up to 100 recent decisions and 50 logged applications add capped, decaying preferences. A pass has less influence than a save. Clearing a decision removes its signal. Tracked jobs count once. Recent feedback reorders the tail while keeping the next card ready. There are no forced stops or recycled passes. Only an exhausted result set shows a caught-up message.

The ranker receives job information, user-entered preferences and activity. It doesn't request or infer race, names, photos or other identity attributes. An invariance test covers irrelevant identity changes. This test cannot establish equitable real-world outcomes. Coverage still leans toward US and technology employers. The catalog also includes manufacturing, operations, food service, and roles that explicitly accept a diploma or GED. More employers, representative user testing and outcome analysis would help assess remaining barriers.

### Reproduce checks

- `npm run typecheck` and `npm run build` check the TypeScript and App Router build.
- `npm test` runs offline checks. Set `TEST_DATABASE_URL` to a **disposable, migrated** database with a restricted login to include real RLS, Prisma and concurrent-write tests.
- `npm run benchmark -- --live` measures ranking and a local state change on public and generated listings. Without `--live` it only uses synthetic inputs.
- `npx playwright install chromium` then `npm run test:browser` checks the server at port 3210. Set `TEST_PORT` to change the port or `CHROME_CHANNEL=chrome` to use installed Chrome. The optional `npm run test:browser -- --production` checks the public release in fresh signed-out contexts. It loads the forms without submitting them and never opens an employer application.
- For authenticated testing, use a separate Clerk development instance with test mode, email code, and password enabled, plus a disposable PostgreSQL database. Build with the matching development environment, then serve with `npx next start --hostname localhost --port 3211`. Run `RUN_TEST_ACCOUNT=1 npm run test:account` from another terminal. This uses [Clerk's no-email test address](https://clerk.com/docs/guides/development/testing/test-emails-and-phones), simulates a dropped response, tests a return visit, and removes its temporary Clerk user. Discard the test database after testing. No employer forms are submitted.

- `node tests/hiring.mjs` and `node tests/inbox.mjs` use isolated browser fixtures. For the full three-session walkthrough, serve the local production build on localhost port 3211 with development Clerk and a disposable localhost PostgreSQL database. Set `TEST_DATABASE_URL` equal to its restricted `DATABASE_URL`. Run `RUN_TEST_ACCOUNT=1 node --env-file=.env.local tests/two-sided.mjs`. Set `SCREEN_DIR` to an outside directory for optional screenshots. Never point this server at production. The script removes temporary Clerk users. Drop the isolated database after testing.

### Measured locally

All 51 automated checks passed with isolated PostgreSQL 16, including cross-user writes, missing identities, pooled connection reuse, rollback and retries. The production build passed desktop and mobile Chrome tests at eight viewport sizes. The signed-in browser test used Clerk development and isolated PostgreSQL. The Vercel build separately verified the live Clerk instance and a rolled-back isolation check on the Neon pooler. The local sign-in exercise does not establish production delivery of verification emails.

The public sample had 1,044 roles from 11 feeds, with 1,035 after initial deduplication. On this Mac, local re-ranking took 2.40 ms at p95 across 100 measured changes after warmup. A separate signed-out Chrome run on Vercel measured 17.1 ms at p95 from button click to the next animation-frame opportunity, with the next role present and zero additional catalog requests across 70 measured changes. That timing excludes database acknowledgement and does not measure physical display latency.

| Hand-graded synthetic set | Ranker nDCG@5 | Token overlap nDCG@5 | Ranker precision@3 | Token overlap precision@3 |
| --- | ---: | ---: | ---: | ---: |
| 10 development profiles, 48 roles | .935 | .909 | .900 | .861 |
| 6 separate profiles, 32 roles | .906 | .930 | .926 | .944 |

Both methods used the same candidate pools over 12 seeded permutations. nDCG rewards higher placement of graded relevant results. Precision counts relevant results among the first three. The second set exposed a weakness on maintenance roles. These fixtures measure offline behavior only. They provide no placement, interview, fairness or real-user accuracy estimate.
