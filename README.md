# Anti-Jobster

Give your scrolling a job. Explore 11 public employer boards and direct company openings. Save a private shortlist, share a recruiter card if you choose, and track applications. Hiring teams can publish openings, discover people who opted in, send introductions and review direct applications.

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
- Keep local `.env.local` and `.clerk/` files private. The source archive deliberately excludes them.

## Using the app

Swipe left to pass and right to save. Mouse drag and touch both work. Press **←** to pass, **↑** for details, **→** to save, or **Z** to undo. The on-screen buttons perform the same actions. Open the live job count to inspect each employer's source, status, and last successful refresh. The seven-day switch uses employer publication timestamps and excludes stale sources.

Profile accepts a target job and up to 24 comma-separated skills. You can turn off learning or clear passes. Filters accept keywords, one location, work arrangements, job types, comma-separated exclusions and a listed-pay requirement. A selected constraint requires evidence in the listing. Remote jobs can have geographic limits. Location matching uses employer text and aliases. It cannot determine work authorization.

Open **Details** for the full listing. Imported jobs link to the employer’s own site. Saving, passing and manually logging an application keep the activity private. Missing openings stay in history. If a board is unavailable, the UI treats availability as unknown.

## Job seekers and hiring teams

### Personal workspace

New members can choose **Job seeker** or **Hiring**. A seeker can skip setup fields, resume a draft and edit answers in Profile. Goals, skills, related training, work modes, locations, schedule and visible pay can boost the personal deck. Work situation changes the guidance only. The deck enforces exclusions from Filters.

**Recruiter visibility is off by default.** Choose to share a card during setup or open **Profile → Recruiter visibility**. Review the generated alias, target role and skills before sharing. The shared fields are a separate copy. Updating private goals leaves that copy unchanged. **Edit card** changes what matching teams see. **Hide card** clears the shared role and skills, preserves the alias and stops new introductions. Teams may be unverified.

| Action                                 | What happens                                                                                                                                                                                                      |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Save, pass, undo or log an application | Only the personal deck or tracker changes. The team receives no signal.                                                                                                                                           |
| Message team                           | A signed-in seeker starts an in-app conversation using a display name and message.                                                                                                                                |
| Submit application                     | For a published direct opening, one application note of 20–2,000 characters goes to the company inbox. A new tracker entry starts at applied. Existing tracker stages and notes survive.                          |
| Reply to a company introduction        | The team can follow up in that thread. Reading or ignoring the introduction keeps follow-ups paused. An application in that thread also permits follow-up.                                                        |
| Block in Inbox                         | The block applies to every opening at the company, including after reassignment. It hides the shared card from that team and stops messages and new direct applications until unblocked. History stays available. |

Messaging and applying work with a hidden card. An existing conversation supplies its display name. Changing a tracker stage or removing the entry does not withdraw a submitted application. An introduction does not establish mutual interest. No automated submissions, outbound recruiter emails or attachments are part of these flows.

### Hiring workspace

Use the workspace switch above desktop navigation or in the mobile header to choose **Personal workspace**, a company or **Create or join a company**. Create a company or open a recruiter invitation. Check the company, verification status, recruiter alias and expiry before accepting. A copied link is single-use, expires after 48 hours and grants recruiter access to the first eligible signed-in person who accepts it. Share it privately. Owners can revoke a pending link.

- **Owner** manages company information, the roster, invitations, assignments and up to 100 direct openings. Draft, publish, close or republish on **Openings**. A published opening appears in the feed and **Direct posts** on refresh. Owners can see all their team’s conversations.
- **Recruiter** sees assigned openings, the people eligible for those published openings and their conversations. A change of assignment moves access to existing history. Removing a recruiter clears assignments and revokes team access. Replies use the company identity.
- **People** opens first. Select a published opening and search volunteered roles or skills. Each card includes the alias, shared target, skills and concrete overlaps. The list is ordered by alias. There is no candidate score. Use **Message** to write one introduction, or open the existing conversation. The company can have one unanswered introduction per person across all its openings.
- **Inbox** shows messages and application notes. Closing an opening prevents new introductions, contacts and applications while preserving existing conversations. Company registration gives no rights over same-name employers or imported jobs.

### Company verification

New companies start unverified. Owners save an HTTPS website in **Company**, then use **Request verification** to open [company review](https://anti-jobster.vercel.app/review) and provide public evidence of representation. Keep passwords, private documents and sensitive details out of the review. The owner and platform reviewer can see the dated review history. A reviewer can approve, reject or revoke verification. A name or website change clears the badge. The badge concerns company representation. Check each opening and offer independently.

## Free interview practice

Visit [the interview kit](https://anti-jobster.vercel.app/promo) or open `/promo` locally. Enter `ASIANLIVES` for the Asian Lives Matter promo. Anyone can use it without an account. There is no paid entitlement or identity check. The worksheet stays in tab memory until you leave. Print it or download the text file to keep your answers. Run `node tests/promo.mjs --production` for the signed-out release checks.

## Connect Clerk

The app uses the official [Next.js Clerk SDK](https://clerk.com/docs/nextjs/getting-started/quickstart). For a clean local copy without keys, one option is to provision a new, claimable development instance using [Clerk accountless setup](https://clerk.com/blog/accountless-setup-clerk-init-nextjs).

```sh
npx -y clerk@latest init --framework next --pm npm --accountless --no-skills
```

Alternatively put the publishable key and secret key of the **same** Clerk application into `.env.local`, following `.env.example`. Restart after changes. Keep the same Clerk application to preserve the mapping to user IDs. Use a domain-configured production Clerk instance for a public release. The secret never belongs in a client environment variable.

Clerk middleware verifies the session. Server handlers use [auth()](https://clerk.com/docs/nextjs/reference/app-router/auth) to identify the caller. Missing authentication returns HTTP 401 on account routes. `lib/session.ts` has the optional future Gold entitlement boundary. Without `CLERK_GOLD_PLAN`, it returns false. If a user plan is configured later, the server can check its slug via `has`. Enforce any future premium action at its server endpoint. No paywall, prices, checkout, charges, or payment provider are active.

### Clerk Organizations and review access

The workspace switch selects an app context. It never grants a role. Clerk identifies the signed-in user and the server checks the team and assignment in Neon. For linked companies, the app also verifies the live Clerk Organization, user, role and membership ID. The owner maps to `org:admin` and an invited recruiter maps to `org:member`. One person can have different roles at different companies. Access to one company never grants access to the seeker’s private tracker.

| Server setting          | Purpose                                                                                                                                                                                                                                                 |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AJ_CLERK_ORGS=enabled` | Enables the server-side Organizations integration in `lib/organizations.ts` and `lib/org-bridge.ts`. Enable Organizations on the same Clerk application before setting this flag.                                                                       |
| `AJ_PLATFORM_ADMIN_ID`  | Clerk user ID of the designated company reviewer. The review endpoint also checks the live account, verified primary email and absence of a ban or lock. Without a reviewer ID, owners can request review but nobody can grant a badge through the app. |
| `CLERK_GOLD_PLAN`       | Optional future entitlement slug. Leave unset for the current experience.                                                                                                                                                                               |

Company creation, renaming, accepting an invitation and removing a recruiter use Clerk’s backend API when enabled. The app supplies the company name, team identifier, membership identities and roles. The app checks live membership for linked workspaces. An unmatched role, changed membership ID, unavailable provider or missing binding cannot grant access. A removed flag never turns a linked company into an unlinked one. With Organizations disabled, only wholly unlinked teams use the original Neon membership path. Use this mode for local database tests.

The designated platform reviewer is independent of company roles. `GET /api/review` and `POST /api/review` authorize the caller separately from the navigation link. Requests and decisions carry a version and a 12–1,800 character explanation. PostgreSQL stores the event history, restricts badge edits and resets verification on name or website changes.

## Configure Neon and Vercel

### Vercel Marketplace setup used by Anti-Jobster

The [production app](https://anti-jobster.vercel.app) uses the Next.js preset with the repository root and the default npm build. The production setup uses dedicated Clerk and Neon resources. Keep production credentials out of previews, repository files and logs.

- The [Clerk integration](https://clerk.com/docs/guides/development/integrations/platforms/vercel-marketplace) supplies the live pair. During deployment the build checks both key types and calls the Clerk Backend API to confirm a production instance. For a stable Vercel subdomain, the SDK proxies the Clerk Frontend API at `/__clerk`. Include the base path and descendants in the middleware matcher. Verify the proxy on Clerk's Domains page after publishing that route. Use the in-app sign-in and sign-up pages since the [hosted Account Portal is unavailable on this hostname](https://clerk.com/docs/guides/development/migrating/vercel#choose-your-production-domain).
- The Neon Marketplace prefix `AJNEON` supplies `AJNEON_DATABASE_URL` for the pooler and `AJNEON_DATABASE_URL_UNPOOLED` for migrations. Both are sensitive production variables. The production build uses the unpooled URL to deploy Prisma migrations and create a restricted login once. It verifies the pooled login, RLS on private tables, a synthetic company and recruiter exchange, revocation, cross-account isolation and denial with no identity. The probe rolls back. Failed checks stop the build.
- The application uses `anti_jobster_app` on the pooler. Its password is derived in memory by HMAC-SHA256 with a dedicated label, pool hostname and database name under the integration-managed random password. The provider also supplies owner credentials to the server environment. Protect all access to this project and its release code. The request path never connects as the owner. For separate secret scopes use the independent setup below.
- Before rotating the managed password or changing the pool hostname, coordinate rotation of the restricted login during maintenance. The installer will leave an existing role alone. A mismatched login blocks release. Keep previews on separate resources and review migrations for backwards compatibility before pushing to main.
- On a production build with live Clerk keys and `AJ_CLERK_ORGS=enabled`, `scripts/production.mjs` calls `scripts/orgs.mjs` after the database and Clerk checks. It confirms the live instance and Organizations setting, cross-checks each unlinked roster through the restricted login and binds legacy teams to Clerk. It skips fully linked teams and rejects partial bindings. These writes persist. The app caps this integration at 100 organizations and 20 members per organization. Each account can own up to five companies. Pending invitations count against the 19 recruiter seats per company.
- The organization migration uses the unpooled owner connection and a distinct restricted connection. For an independent build, this step needs `DIRECT_URL` during the trusted build and `DATABASE_URL` for the runtime login. Verify that migrations are current before enabling the flag. Local and preview builds skip the organization migration. Keep real Clerk Organizations disabled for synthetic database tests.
- For production readiness, confirm `/api/state` returns 401 when signed out, `/api/health` reports production auth and ready storage, sign-in and sign-up pages load, and the employer feed is current. Health checks cover Clerk key mode and restricted storage access. Check organization activation and the reviewer account separately. Review provider quotas, employer reuse terms, and retention and deletion procedures before inviting a wider audience.

### Independent runtime and migration secrets

Use a dedicated database and separate development, preview and production environments. [Neon roles](https://neon.com/docs/manage/roles) created with SQL can be restricted to the required grants. [Prisma PostgreSQL setup](https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/postgresql) describes the two connection strings.

1. In a trusted migration shell, set `DIRECT_URL` to the **direct, unpooled** TLS connection for a schema owner that can create roles. The Prisma CLI reads the shell or a private `.env` file through dotenv. It does not automatically use Next's `.env.local`. Run `npm run db:deploy`. SQL migrations in `prisma/migrations` are authoritative. Use PostgreSQL 15+ for column-specific foreign-key actions. The setup and hiring tables use parameterized Prisma SQL and are intentionally maintained in SQL. Never use `db push` or accept generated table drops against this database.
2. Connect as the administrator. Follow the [Neon restricted login procedure](https://neon.com/docs/manage/roles#create-a-restricted-role-without-exposing-its-password) to create a dedicated restricted role, grant it membership as shown below, and enable its login. For a standalone PostgreSQL test instance that supports psql password setup, the following commands also work.

```sql
CREATE ROLE anti_jobster_app LOGIN INHERIT NOCREATEDB NOCREATEROLE;
GRANT anti_jobster_member TO anti_jobster_app;
\password anti_jobster_app
```

3. Use the **pooled** Neon connection with this restricted login in `DATABASE_URL` for the application. Keep the provider's TLS parameters and encode special characters in credentials. Keep `DIRECT_URL` out of the web runtime. The optional Organizations backfill requires a trusted build-time owner connection. Never give the runtime login a privileged role, table ownership, or permission to bypass RLS. The adapter opens at most three connections per warm function instance.
4. For local account sync, put the pooled URL in `.env.local` and restart. For Vercel, import the source root as a Next.js project. Set `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, and the restricted `DATABASE_URL` in the relevant [environment](https://vercel.com/docs/environment-variables/managing-environment-variables). Use `npm ci` and the default [build command](https://vercel.com/docs/builds/configure-a-build) `npm run build`. Apply future migrations in a separate trusted release step before updating the runtime. Never point preview deployments at production user data.
5. Leave the managed AJNEON variables unset for this option. Configure no production secrets in previews.

## Web Analytics

The production layout loads [Vercel Web Analytics](https://vercel.com/docs/analytics/quickstart) through `@vercel/analytics/next`. Enable standard Web Analytics in the project dashboard before deployment. No credentials or extra services are required. The client allows only the home, promo and privacy routes and checks the current URL, event URL and referrer. Pages with queries, fragments or authentication paths are excluded. There are no custom events, account IDs, form fields or job-level metrics. Swiping and switching in-page tabs do not count as additional page views. Keep this allowlist and the privacy page in sync when adding public routes.

## API and isolation

| Route                                 | Behavior                                                                                                                                                                       |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/health`                     | Public coarse Clerk configuration and restricted database readiness, without account records                                                                                   |
| `GET /api/jobs`                       | Public summaries and per-board timestamps, counts, and status                                                                                                                  |
| `GET /api/jobs?id=…`                  | Full normalized description for a single listing                                                                                                                               |
| `GET /api/state`                      | Verified caller's profile, settings, decisions, tracked applications, revision, and entitlement result                                                                         |
| `GET /api/setup`, `POST /api/setup`   | Own setup draft, completion and preference review. Writes use both a setup version and a seeker revision                                                                       |
| `POST /api/network`                   | Authenticated company, membership, invitation, opening, visibility, candidate discovery, application and mailbox actions. See the strict discriminated union in `lib/teams.ts` |
| `GET /api/review`, `POST /api/review` | Company owner requests and review history, plus platform reviewer decisions                                                                                                    |
| `PATCH /api/state`                    | One validated change at a supplied revision, with a client request UUID for retries                                                                                            |

The PATCH body carries `revision`, `requestId` and one `change` of kind `profile`, `filters`, `choose`, `track`, or `resetPasses`. The shape is defined in `lib/changes.ts`. Same-origin JSON requests include an `x-seeker` consistency check against the verified Clerk session to stop stale tabs from crossing accounts. Clients cannot supply owners, entitlement grants or job snapshots. All private responses use private, no-store caching.

The server sets `app.user_id` transaction-locally with parameterized SQL on the same connection as Prisma queries. It checks active RLS and login privileges. Private tables enforce individual or participant policies for reads and writes. Unbound requests fail closed. RLS is defense in depth against query mistakes. Treat the runtime database credential as trusted server-only material since a database client able to execute arbitrary SQL can also set custom transaction variables.

`Seeker` owns the profile, preferences and revision. `Decision` and `Application` independently reference the seeker with composite keys of owner and public job ID. Saves and applications keep small employer snapshots. Passes keep only the ID. A versioned write and its rows commit together. The client queues optimistic changes in order, retries a lost reply using the same UUID, and restores authoritative progress on a genuine revision conflict. A conflicting tab may have to repeat pending changes. Undo history is limited to the last 100 deck choices in the current view.

### Company access

The server takes identity only from Clerk. The header catches stale sessions. A membership is unique per account and team. Composite keys constrain recruiter assignment to the owning team. An owner can revoke access, which clears assignments. A new company has no rights over same-name employers. Only a published `native-<uuid>` can receive an initial message. Public projections omit staff, accounts, invitations and messages. The posting ID is independent of company names, URLs and imported jobs.

Each invitation contains 32 random bytes and expires after 48 hours. Revoke a misplaced link from Team. Postgres stores a digest of the invitation code. The fragment is stripped before opening sign-in, with a temporary same-tab handoff. A single restricted function consumes an unexpired invitation and inserts membership atomically. Its migration role owns the two tables without forced RLS. RLS stays active for the runtime login on both. All other private tables force RLS.

### Discovery and conversation data

- `visibility` and `setVisibility` read and update an independent `aj_card`. Its version prevents stale updates. Each update rotates the opaque candidate identifier used for each opening. A shared card uses the same display alias across openings. A hidden card has empty shared fields. The server stores private filters and only the selected locations, work modes and job types from setup for matching. Database triggers keep those constraints current while the card is shared.
- `candidates` checks the caller’s company, role, assignment and opening status. The server sets `app.opening_id` for that transaction. RLS excludes the team’s own members and people who blocked the company. `eligibleCard` in `lib/visibility.ts` requires the saved filters, setup constraints and a whole role or skill overlap. It accepts known aliases and location alternatives. The response exposes the display card, overlap evidence, opening-specific identifier and existing conversation ID. It omits Clerk user IDs, private settings and activity. People refreshes every 20 seconds while visible and on focus.
- `outreach` rechecks eligibility and membership at send time. A company can send up to 10 introductions in a rolling 24-hour window and each sender up to 20 across companies. The first message is limited to 1,200 characters. A unique index allows only one pending introduction per company and seeker. A seeker reply or an application in that thread clears the pending state.
- `contact`, `send`, `apply`, `myContacts`, `inbox`, `thread`, `unread`, `read` and `block` use one thread per seeker and direct opening. Sender request IDs deduplicate retries. A unique application message and private tracker update commit in one transaction. Per-reader cursors move forward. The owner and assigned recruiter see display names, messages, application notes, timestamps and read status. Conversations are not end-to-end encrypted. A company-wide block persists in `aj_block`. Sender limits are 20 messages per minute and 10 new seeker-initiated conversations per hour. Active threads poll every six seconds, lists every 15 seconds and the navigation badge every 30 seconds. Hidden tabs pause.

### Release and rollback

Migrations 003–008 add setup, hiring, invitation preview, review history, discovery and Clerk bindings. The production smoke transaction uses synthetic data and rolls back. Database migrations, role creation and organization backfill persist across Vercel rollbacks. Reverting to code that predates the membership or blocking checks can bypass newer safeguards. Keep compatible authorization checks in place and use a forward migration to repair schema issues. Never copy production data into tests.

## Discovery and evaluation

The public inputs are [Greenhouse](https://docs.greenhouse.io/job-board.html) and [Ashby](https://developers.ashbyhq.com/docs/public-job-posting-api) employer feeds. Each warm instance caches public listings for 30 minutes. On failure it can mark an earlier response as cached for up to seven days. Cold instances have no offline copy. The client refreshes on visibility changes or every 30 minutes while open. Titles, posting times and links originate with the boards. Skill tags, shift labels, pay ranges, summaries and some work modes are extracted heuristically. Check requirements, pay period, geography, and active status with the employer.

The first visit rotates employers and favors varied roles and recent listings with useful information. Client-side ranking filters previously decided roles, equivalent URLs, and normalized employer/title/location duplicates. It considers the stated role, level, transferable skills and related fields. Up to 100 recent decisions and 50 logged applications add capped, decaying preferences. A pass has less influence than a save. Clearing a decision removes its signal. Tracked jobs count once. Recent feedback reorders the tail while keeping the next card ready. There are no forced stops or recycled passes. Only an exhausted result set shows a caught-up message.

The ranker receives job information, user-entered preferences and activity. It doesn't request or infer race, names, photos or other identity attributes. An invariance test covers irrelevant identity changes. This test cannot establish equitable real-world outcomes. Coverage still leans toward US and technology employers. The catalog also includes manufacturing, operations, food service, and roles that explicitly accept a diploma or GED. More employers, representative user testing and outcome analysis would help assess remaining barriers.

### Reproduce checks

- `npm run typecheck` and `npm run build` check the TypeScript and App Router build.
- `npm test` runs offline checks. For real RLS, Prisma, discovery, review and application tests, use a **disposable, migrated localhost** PostgreSQL database. Set `TEST_DATABASE_URL` to the restricted login. Add `TEST_DIRECT_URL` for the isolated organization migration checks. Unset the managed Neon variables and `AJ_CLERK_ORGS`. Organization unit tests use a synthetic Clerk transport.
- `npm run benchmark -- --live` measures ranking and a local state change on public and generated listings. Without `--live` it only uses synthetic inputs.
- `npx playwright install chromium` then `npm run test:browser` checks the server at port 3210. Set `TEST_PORT` to change the port or `CHROME_CHANNEL=chrome` to use installed Chrome. The optional `npm run test:browser -- --production` checks the public release in fresh signed-out contexts. It loads the forms without submitting them and never opens an employer application.
- For authenticated testing, use a separate Clerk development instance with test mode, email code, and password enabled, plus a disposable PostgreSQL database. Build with the matching development environment, then serve with `npx next start --hostname localhost --port 3211`. Run `RUN_TEST_ACCOUNT=1 npm run test:account` from another terminal. This uses [Clerk's no-email test address](https://clerk.com/docs/guides/development/testing/test-emails-and-phones), simulates a dropped response, tests a return visit, and removes its temporary Clerk user. Discard the test database after testing. No employer forms are submitted.
- `node tests/hiring.mjs`, `node tests/inbox.mjs`, `node tests/visibility.mjs` and `node tests/apply.mjs` use isolated browser fixtures. For the full three-session walkthrough, serve the local production build on localhost port 3211 with development Clerk and a disposable localhost PostgreSQL database. Set `TEST_DATABASE_URL` equal to its restricted `DATABASE_URL`. Run `RUN_TEST_ACCOUNT=1 node --env-file=.env.local tests/two-sided.mjs` and `RUN_TEST_ACCOUNT=1 node --env-file=.env.local tests/outreach.mjs`. Set `SCREEN_DIR` to an outside directory for optional screenshots. Never point this server at production. The scripts remove temporary Clerk users. Drop the isolated database after testing.

### Earlier discovery benchmark

These measurements cover the job-seeker deck. They do not measure recruiter discovery or establish current production readiness.

The public sample had 1,044 roles from 11 feeds, with 1,035 after initial deduplication. On this Mac, local re-ranking took 2.40 ms at p95 across 100 measured changes after warmup. A separate signed-out Chrome run on Vercel measured 17.1 ms at p95 from button click to the next animation-frame opportunity, with the next role present and zero additional catalog requests across 70 measured changes. That timing excludes database acknowledgement and does not measure physical display latency.

| Hand-graded synthetic set         | Ranker nDCG@5 | Token overlap nDCG@5 | Ranker precision@3 | Token overlap precision@3 |
| --------------------------------- | ------------: | -------------------: | -----------------: | ------------------------: |
| 10 development profiles, 48 roles |          .935 |                 .909 |               .900 |                      .861 |
| 6 separate profiles, 32 roles     |          .906 |                 .930 |               .926 |                      .944 |

Both methods used the same candidate pools over 12 seeded permutations. nDCG rewards higher placement of graded relevant results. Precision counts relevant results among the first three. The second set exposed a weakness on maintenance roles. These fixtures measure offline behavior only. They provide no placement, interview, fairness or real-user accuracy estimate.
