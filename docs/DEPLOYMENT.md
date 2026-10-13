# Deployment

## 1. Provision Turso and Email Sending

For a new deployment, create a fresh Turso database using the libSQL engine and
a database-scoped read/write token. Do not apply migrations yet. With the Turso
CLI installed, run these commands in a private working directory:

```sh
turso auth login
turso db create ccfsend-production --wait
umask 077
printf 'TURSO_AUTH_TOKEN=' > .env.turso.secrets
turso db tokens create ccfsend-production >> .env.turso.secrets
cp .env.turso.secrets .env.turso
printf 'TURSO_DATABASE_URL=%s\n' "$(turso db show ccfsend-production --url)" >> .env.turso
```

These commands create two ignored files: `.env.turso` contains the URL and token
for migrations; `.env.turso.secrets` contains only the token for the terminal
deploy command. Do not commit either file or use a group-wide token.

In the Cloudflare account where the Worker will run, [onboard your sender domain
for Email Sending](https://developers.cloudflare.com/email-service/get-started/send-emails/).
Cloudflare must host the domain's DNS. The Workers Free plan can send only to
verified destinations; sending to other recipients requires Workers Paid. Keep
the native binding named `EMAIL`; no runtime Cloudflare API token is needed.

## 2. Deploy the Worker

Choose one path below. Both use the same Worker for the dashboard and API.

### Deploy to Cloudflare button

Click the button in the [README](../README.md) and select your GitHub and
Cloudflare accounts. Cloudflare creates a repository and deploys it with Workers
Builds. In the setup form, set:

| Setting              | Value                                                                                                                |
| -------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `TURSO_DATABASE_URL` | Your database's `libsql://` URL from `.env.turso`.                                                                   |
| `TURSO_AUTH_TOKEN`   | The token from `.env.turso.secrets`, entered as a Worker secret, not a build variable.                               |
| `DASHBOARD_ORIGIN`   | The final HTTPS origin, for example `https://ccfsend.example-account.workers.dev`, without a path or trailing slash. |

The default hostname is `<worker-name>.<account-subdomain>.workers.dev`. Pick the
final hostname before enrolling passkeys. If using a custom domain, set it as
`DASHBOARD_ORIGIN`, add it to `routes` in the generated repository's
`wrangler.jsonc`, and set `workers_dev` to `false` before first-owner setup.
Keep the two non-secret values in that repository's `wrangler.jsonc` so future
builds use the same settings. Store the runtime token as a Worker secret, not
in the generated repository.

Keep the Workers Builds root at the repository root. Use `bun run build` as the
build command and `bun run deploy:built` as the deploy command. The project pins
Bun in `package.json`, and Workers Builds installs from `bun.lock`.

### Deploy from the terminal

Use **Use this template** on GitHub and clone your copy. In its root
`wrangler.jsonc`, set `name`, `vars.TURSO_DATABASE_URL`, and
`vars.DASHBOARD_ORIGIN` to match your deployment. For a custom domain in your
Cloudflare account, add it to `routes` (for example,
`[{ "pattern": "mail.example.com", "custom_domain": true }]`) and set
`workers_dev` to `false`. Keep `TURSO_AUTH_TOKEN` in `secrets.required` and out
of the config's `vars`. Put `.env.turso.secrets` at the repository root.

```sh
bun install --frozen-lockfile
bun run wrangler login
bun run deploy --secrets-file .env.turso.secrets
```

If you have multiple Cloudflare accounts, select the intended account by setting
`CLOUDFLARE_ACCOUNT_ID`. The deploy command uploads the token with the new Worker
version. Use separate resources for staging and production.

## 3. Protect the Worker, migrate, and register the owner

Before applying the initial migration, [protect the Worker with Cloudflare Access](https://developers.cloudflare.com/workers/configuration/cloudflare-access/)
and allow only the intended owner. Confirm that a signed-out browser cannot reach
the Worker on its final hostname. The first successful passkey registration claims
ownership, so don't open the initialized instance to the public until setup is complete.

From your local checkout, put `.env.turso` at the repository root and confirm
it points to the same database as the deployed Worker. Then run:

```sh
bun install --frozen-lockfile
bun run db:migrate:remote
```

Sign in through Access, open the exact `DASHBOARD_ORIGIN`, and register the owner
passkey. Setup creates a default organization. Add a backup passkey from **Security**;
there is no anonymous owner-reset route. Once setup is complete, additional accounts
require invitations. Remove the temporary Access policy if the dashboard and SDK
API should be publicly reachable, or keep it for a private deployment.

In **Domains**, register your Cloudflare-approved sender domain, then create a
sending key in **Keys** and send a test message to an address you control. ccfsend
domain registration does not configure DNS or grant Cloudflare sending permission.

## Storage design

Turso is the only persistent application store. Email metadata stays in `emails`;
HTML/text bodies are serialized as JSON in ordered `email_body_chunks` rows. Each
chunk holds at most 256 Ki UTF-16 code units (768 KiB of UTF-8), with surrogate
pairs kept intact. The existing bounded chunk format and 5 MiB message limit
are preserved.
Metadata, chunks, and the authorization revision guard commit in one atomic Turso write batch
before provider sending. Foreign-key cascading removes chunks with their email.
Attachment bytes are not retained.

The initial schema targets fresh databases only. Existing databases using an
earlier schema are not supported; there is no data migration or compatibility
layer. Do not apply this schema to an existing deployment expecting an upgrade.

## Worker layout

Wrangler enters through `w-backend/src/index.ts`, which constructs a request-scoped
Turso adapter for Hono's fetch handler and each scheduled cleanup invocation.
The adapter uses `@libsql/client/web`; no native SQLite module runs inside Workers.
Run release commands from the repository root. Vite builds the dashboard and Worker
together from `wrangler.jsonc`, and Wrangler deploys them using the generated
`dist/worker/wrangler.json`. Run `bun run types:worker` when changing binding declarations.

## Local development and tests

Install the Turso CLI with its bundled `sqld` executable on `PATH`; verify with
`turso dev --version`. CI uses libSQL server 0.24.32. `bun run dev` starts a local
database and enables the configured remote email binding; it can send real mail.
`bun run dev:offline` uses the same persistent local database with simulated
email sending on localhost:5174. Neither command uses production Turso credentials.
Local database state lives in `.wrangler/turso`. The wrapper starts the server on
a loopback-only port, waits for readiness, applies migrations, and stops it on exit.
If you use an optional Worker `.dev.vars` file, keep it beside `wrangler.jsonc` at
the repository root. The checked-in `.dev.vars.example` lists secret names for
the Deploy to Cloudflare wizard; never put credentials in it.
`bun run db:migrate:local` initializes or updates this database without starting Vite.
`bun run preview` uses Wrangler to serve built output against the same local
database; the explicit local URL overrides the production build configuration.

Worker, migration, and browser tests use temporary local databases and synthetic
messages. Test wrappers override remote database credentials and disable remote
Cloudflare bindings. No Turso login is required to run `bun run verify`.

## Subsequent releases

Run `bun run verify`, then apply new migrations and deploy built output. Commit
new numbered SQL migrations with dependent code; never rewrite migrations already applied to
a shared database. The migration runner records filenames in `schema_migrations`,
skips applied files, and commits each file and its record atomically.
The initial Turso revision guard serializes authorization-dependent
writes; under contention clients may receive 409 and should refresh/retry known
pre-send failures. Do not automatically retry uncertain email outcomes.

When upgrading an existing instance, carry forward its Cloudflare account,
Worker name, routes, Turso connection, and token. Set `DASHBOARD_ORIGIN` to its
existing HTTPS origin before redeploying. Do not point it at a fresh database.
Owners who predate default organization creation can add their first organization
from **Instance**, using their own handle to grant membership without an invitation.

Passkeys are bound to the dashboard hostname derived from the browser location.
Changing hostnames requires new passkeys; keep the hostname stable when upgrading. Back up configuration and Turso according to your
operational requirements. Restoring old authorization/idempotency data requires
review before reopening access.

## Monitoring

Worker logs and sampled traces are enabled. Use Cloudflare's sending logs for
actual delivery, bounces, provider quotas, or uncertain outcomes. ccfsend does not
consume delivery webhooks. Do not add payload bodies or credential attributes to
traces. Local sending simulation may print messages; production application logs
are intentionally redacted.

Application logs are JSON with `event` and `level` fields. Errors use `console.log`
with `level: "error"`; filter on that field rather than console severity alone.
Expected API rejections (validation, authentication, authorization, rate limits,
and conflicts) use `console.warn`. Unhandled/API server failures, provider
rejections, history update failures, and cleanup failures emit redacted error
events. Request errors include the method and registered route pattern, never the
raw URL. Exception messages/stacks and raw provider codes are omitted.

`email_send_completed` reports aggregate sent/failed/uncertain/validation-rejected
counts once per send request (info on success, warning on partial failure).
Idempotency replays and completed retention cleanup emit info events; cleanup
also warns when stale attempts become uncertain. Successful reads and individual
successful emails do not emit application logs.

Monitor Worker errors, 429s, Turso revision conflicts, scheduled cleanup events, Turso
storage growth, and old `processing`/`uncertain` attempts. Cleanup marks attempts
older than five minutes uncertain, without retrying them. Increase cleanup
frequency/capacity if more than 500 records expire between cleanup invocations.
The checked-in schedule runs daily at 00:00 UTC.

`GET /health` returns `{ "name": "ccfsend", "status": "ok" }`. It is a public
liveness endpoint, not a readiness or email-deliverability check. A staging smoke
test should use a sender configured in the staging Cloudflare account and a
recipient you control; ordinary local tests never send real mail.
