# Repository Guidelines

## Project Structure & Module Organization

ccfsend is a self-hosted email API and dashboard on Cloudflare Workers.

- `w-frontend/`: Svelte 5 dashboard, HTML entry point, and Vite config. Inside `src/`, routed pages and async data loading live in `pages/`, router mounting in `App.svelte`, session and action state in focused `lib/*.svelte.ts` modules, direct page imports in `lib/router.ts`, reusable components and browser utilities in `lib/`, and styles in `app.css`.
- `w-backend/`: Numbered Turso SQL migrations in `migrations/` and Worker source in `src/`. The Worker entry point is `index.ts` and Hono app composition is in `app.ts`; HTTP handlers live in `routes/` (dashboard routers in `routes/dashboard/`), request middleware in `middleware/`, business logic in `services/`, authorization and cryptography in `security/`, HTTP/pagination utilities in `lib/`, and Turso persistence in `storage/`. The shared Wrangler config is at the repository root.
- `w-shared-libs/`: validation schemas, utilities, and shared account types exported by `@ccfsend/shared-libs`. Use package imports rather than relative imports between application workspaces.
- `tests/`: unit, Worker integration, and browser suites. `docs/`: API, deployment, and security guides.
- `dist/`: generated dashboard assets and Worker build; do not commit it.

## Build, Test, and Development Commands

Use Bun 1.4.3 for repository scripts and tooling, Node.js >=22.12 for Cloudflare development/preview CLIs and Playwright compatibility, and the local libSQL server (`sqld`, bundled with the Turso CLI).

Run the commands below from the repository root. The Bun workspaces share one lockfile and ship together on one Cloudflare Worker.

- `bun install --frozen-lockfile`: install pinned dependencies.
- `bun run dev`: migrate local Turso and start Vite on localhost:5173; configured remote email sending can deliver real mail.
- Offline development: run `bun run dev:offline` (localhost:5174).
- `bun run build`: generate `dist/`.
- `bun run fmt` / `bun run lint`: format with Oxfmt / lint with Oxlint.
- `bun run ci:check`: type, formatting, and lint checks.
- `bun x playwright install chrome`: install the browser required by E2E tests.
- `bun run verify`: run all checks, test suites, and the production build; CI uses this command.

## Security & Schema Changes

Never commit credentials or private message content. Add new migrations instead of rewriting applied ones. Review `docs/SECURITY.md` before changing access boundaries and update API/deployment documentation alongside behavior changes.
