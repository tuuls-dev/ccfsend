# ccfsend

**Keep the Resend SDK. Send from your own Cloudflare account.**

ccfsend is a self-hosted, Resend-compatible email API for Cloudflare Workers.
Send welcome messages, password resets, and receipts through Cloudflare Email
Sending. Already using Resend for transactional email? Point the SDK at your
ccfsend instance with a ccfsend API key and keep your supported calls as they are.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/tuuls-dev/ccfsend)

[Try it locally](#try-it-locally) · [See the SDK example](#send-with-the-resend-sdk) · [Check compatibility](docs/API.md)

## Why ccfsend?

- **Keep your integration.** Use the official Resend JavaScript SDK for single
  and batch sends. Send HTML or plain text, and attach files to individual emails.
- **Run it in your Cloudflare account.** The API and dashboard run on one Worker
  and send through Cloudflare's native Email Sending binding.
- **Give each team its own workspace.** Manage domains, API keys, and email
  history per organization in a passkey-protected dashboard. Scope sending
  keys to a single domain when an app doesn't need access to the others.

## What works with Resend?

ccfsend supports sending, reading email history, and selected domain and API key
operations with the unmodified SDK, tested with `resend@6.32.1`. It isn't a full
replacement for Resend: it doesn't verify sender domains or track delivery,
bounces, opens, or clicks. Check the
[supported methods and fields](docs/API.md#supported-methods) before switching.

## Send with the Resend SDK

If you already use Resend, change the API key and base URL; supported calls like
`resend.emails.send()` stay the same. For a new server-side project, install the
tested SDK version:

```sh
npm install resend@6.32.1
```

Set `CCFSEND_API_KEY` to the sending key from the ccfsend dashboard. Set
`CCFSEND_BASE_URL` to your Worker's root origin, such as `https://mail.example.com`
or `http://localhost:5174` in offline mode. Don't append `/api` or `/emails`.

```js
import { Resend } from "resend";

const resend = new Resend(process.env.CCFSEND_API_KEY, {
	baseUrl: process.env.CCFSEND_BASE_URL,
});

const { data, error } = await resend.emails.send({
	from: "Example <hello@example.com>",
	to: "recipient@example.com",
	subject: "Hello from ccfsend",
	text: "This email was sent using the Resend SDK.",
});

if (error) throw new Error(error.message);
console.log(data.id);
```

Replace the sender with an address on a domain registered in your organization.
For a real send, use a sender Cloudflare permits and a recipient you control.
Keep the API key server-side.

A successful live send means Cloudflare **accepted** the message, not that it
was delivered. ccfsend does not retry automatically. See
[acceptance and failures](docs/API.md#acceptance-and-failures) and
[idempotency](docs/API.md#idempotency-and-limits) before adding retries.

## Deploy to Cloudflare

Use the **Deploy to Cloudflare** button above, or choose **Use this template** on
GitHub and deploy from your own checkout. Both paths require a Turso database
and a sender domain configured for Cloudflare Email Sending. The button does
not provision or migrate Turso.

Follow the [deployment guide](docs/DEPLOYMENT.md) to set up those resources,
deploy the Worker, and protect it before the initial migration. The first
successful passkey registration claims instance ownership.

Registering a domain in ccfsend doesn't configure DNS or grant Cloudflare sending
permission. Organizations have separate domains, keys, and history inside one
trusted Cloudflare account, but share its sending permissions and provider limits.

## Try it locally

You'll need Bun **1.4.3**, Node.js **22.12 or later**, the Turso CLI with its
bundled `sqld` server (`turso dev --version`), and a browser and authenticator
that support passkeys. From the repository root:

```sh
bun install --frozen-lockfile
bun run dev:offline
```

Open <http://localhost:5174>. Offline mode starts and migrates a local libSQL
database in `.wrangler/turso-migratrom` and simulates sends. No Cloudflare account is
needed, and no email is delivered.

1. Choose a handle and register a passkey. The first registration creates the
   instance owner and a default organization.
2. Add a backup passkey under **Security**. After setup, new accounts need an
   invitation.
3. Register a sender domain under **Domains**, then create a sending key under
   **Keys**. Save the key when it's shown; you won't see it again.
4. Run the [SDK example](#send-with-the-resend-sdk) against the local origin and
   check the result under **Emails**. Use sample content: the simulator may
   print it.

To develop against the configured Cloudflare account, run `bun run dev` and
open <http://localhost:5173>. That mode enables the remote binding and can send
real email.

## Contributing

Run commands from the repository root. Install Chrome for Playwright and run
the same checks used by CI:

```sh
bun x playwright install chrome
bun run verify
```

`verify` runs type, formatting, and lint checks, unit and Worker integration
tests, a production build, and browser tests. Tests use local databases and
disable remote bindings; no Turso login is needed. On Linux CI, install Chrome
and system dependencies with `bun x playwright install --with-deps chrome`.

| Path             | Contents                                        |
| ---------------- | ----------------------------------------------- |
| `w-frontend/`    | Svelte dashboard and Vite configuration         |
| `w-backend/`     | Hono Worker, API routes, and Turso migrations   |
| `w-shared-libs/` | Shared validation schemas, utilities, and types |
| `tests/`         | Unit, Worker integration, and browser suites    |

See [AGENTS.md](AGENTS.md) for repository conventions and commands. Add new
numbered Migratrom migrations rather than editing migrations that have already run.

## Documentation and support

- [API compatibility](docs/API.md): supported routes, payloads, and send behavior.
- [Deployment](docs/DEPLOYMENT.md): setup, releases, and monitoring.
- [Security model](docs/SECURITY.md): access boundaries, credentials, recovery, and retention.

Open a GitHub issue for bugs or feature requests. Include reproduction steps
and versions, but omit credentials, recipient addresses, and private messages.

## License

[MIT](LICENSE).
