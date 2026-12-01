# Dev Waymark

A simple website that helps software and data engineering teams continuously surface bottlenecks and experiment with relevant and novel engineering practices.

## Getting Started

## Configuration

Copy `.env.example` to `.env` and configure as needed. All settings have defaults for local development.

```bash
# Copy example configuration to .env file, then configure as needed.
# All default settings are set up for local development.
# Do the same for the end to end test configuration file.
cp .env.example .env
cp .env.e2e.example .env.e2e
```

Make sure to have [nix package manager](https://nixos.org/download/) installed on your computer. `devenv shell` provides bun; `bun install` refuses a bun older than `engines.bun` in `package.json`.

Then run the relevant bun install commands.

```bash
# Install deps
bun install

# Install git hooks
bun install-hooks

# Build JS/CSS assets
bun b

# Development with hot reload
bun dev

# Run unit tests
bun test

# Run E2E tests (Note: You may need to run `bunx playwright install` first)
bun test:e2e

# Build for production
bun b:prod

# Start app from dist
bun start
```

Unless otherwise configured, the server runs at `http://localhost:4040`

## Database

### Source database

The source is a pipeline snapshot of Parquet files, read through DuckDB: a bucket root with a `latest.json`, a snapshot manifest, or a plain folder of `<table>.parquet` files, set with `DEV_WAYMARK_SOURCE_URL`. Its tables are defined in [`pipeline/CONTRACT.md`](pipeline/CONTRACT.md); `entities` and `entity_metadata` must be there when the app starts.

Dev Waymark never writes to the source. Its test data comes as committed pipeline snapshots instead: the golden dataset (see [Golden dataset](#golden-dataset)), and a tiny e2e one in `fixtures/e2e/bucket/`, which every Playwright server reads.

### Data pipeline

[`pipeline/`](pipeline/README.md) is a separate Python project that extracts GitHub and Jira and builds the `entities` and `entity_metadata` tables as Parquet snapshots in a bucket, with row-level lineage back to the raw records. Point the DuckDB adapter at the bucket to read it:

```bash
DEV_WAYMARK_SOURCE_URL=/tmp/waymark-bucket bun dev
```

Lineage pages live at `/lineage/<table>/<_row_id>`. Start with the pipeline's [quick start](pipeline/README.md#quick-start); [`pipeline/CONTRACT.md`](pipeline/CONTRACT.md) defines the tables it writes.

### App-state database

Dev Waymark owns and manages the app-state database schema. Migrations run automatically at startup via `appStateRepo.migrate()`. To run them explicitly without starting the server:

```bash
bun migrate
```

### Golden dataset

With no source configured, `bun dev` reads the golden dataset: a committed pipeline snapshot in `fixtures/golden/bucket/`, read through DuckDB. Its values are frozen in `fixtures/golden/values/`; its raw Jira and GitHub records are invented, in the shapes those APIs return, so every value has lineage to drill into. It's test data for the app, not output of the pipeline's jobs.

`bun test:e2e` reads a tiny dataset built the same way, in `fixtures/e2e/bucket/`, from the values in `src/db/source/goldenFixture/e2eValues.ts`.

After changing either's values or `src/db/source/goldenFixture/`, regenerate both with `bun scripts/generate-golden-fixture.ts` and commit the result. `bun test` fails while a committed snapshot is stale.

### Running the app-state database on Postgres locally

The app-state database defaults to SQLite; Postgres is optional. `devenv.nix` declares a single Postgres 16 instance on port `5433` with two databases pre-created: `waymark_app` (for `bun dev`) and `waymark_app_e2e` (for `bun test:e2e`, which adds a `_worker_N` copy per Playwright worker). Isolation between the two workflows is by database name, not by process, so both can run simultaneously against the same devenv session.

```bash
devenv up -d      # background postgres via process-compose
bun dev
```

The connection URL is set in `.env` (see `.env.example`, Example B). App-state migrations run automatically at startup, so `bun migrate` is not required.

Stop the devenv processes with `devenv processes down` when you're done for the day. Nix and devenv must be installed — see [devenv.sh](https://devenv.sh/getting-started/) for platform install instructions.

#### Automatic activation via direnv

This repo ships an `.envrc` that loads the devenv shell automatically when you `cd` into it. Install [direnv](https://direnv.net/docs/installation.html), then allow it once per checkout:

```bash
direnv allow
```

Because trust is scoped to the directory, **each new git worktree needs its own `direnv allow`** — allowing it in `dev-waymark` doesn't carry over to `dev-waymark/some-worktree`. Without direnv, `devenv`/`bun test:e2e` still work as long as `devenv` is otherwise on `PATH` (e.g. a login shell that sources the nix profile); `test/globalSetup.ts` falls back to `nix run nixpkgs#devenv` if a bare `devenv` isn't found.

#### First-run gotcha: `insteadOf` git rewrite

If your global git config rewrites GitHub HTTPS URLs to SSH:

```
[url "git@github.com:"]
    insteadOf = https://github.com/
```

The first `devenv` command in this repo will fail with `authentication required but no callback set`. Nix's flake fetcher uses libgit2, libgit2 honors the rewrite, and libgit2 can't speak to your SSH agent — so the fetch of `github:cachix/devenv-nixpkgs` gets dropped into a protocol it can't authenticate.

Bootstrap once with a fresh `HOME` so libgit2 doesn't see the rewrite:

```bash
mkdir -p /tmp/nix-home-$USER
HOME=/tmp/nix-home-$USER devenv up -d
```

That single successful run writes `devenv.lock` (already checked into the repo), which pins the flake inputs — every subsequent `devenv` / `bun test:e2e` invocation reads from the lock and never re-fetches, so your normal shell works from then on. If you ever bump inputs with `devenv update`, use the same `HOME` trick for that one command.

## Testing

### Unit tests

```bash
bun test
# single file
bun test path/to/file.test.ts
```

### End-to-end tests

```bash
bun test:e2e
# single file, optionally filtered
bun test:e2e -- path/to/spec.ts -g "test name pattern"
```

Playwright starts its own server on port `4080` — don't start `bun dev` first.

Every test server reads the committed e2e snapshot in `fixtures/e2e/bucket/`; that isn't configurable. The app-state database is: the webServer environment is loaded from `.env.e2e` (gitignored) if present, layered on top of an in-memory SQLite app DB so behavior is unchanged when the file is absent. Copy the example to customise:

```bash
cp .env.e2e.example .env.e2e
```

The example keeps the app DB in in-memory SQLite. To run e2e against Postgres instead, switch to the Postgres block in `.env.e2e`. Then `test/globalSetup.ts` runs `devenv up -d` if the Postgres port isn't already listening and waits for it to accept connections. `test/globalTeardown.ts` calls `devenv processes down` — but only when this run was the one that started devenv (tracked via a `.devenv-e2e-owned` marker file). If your `bun dev` session already has devenv running, e2e reuses it and leaves it alone at the end.

With SQLite, globalSetup skips the devenv lifecycle entirely.

## Architecture

Server-side rendered web app built with **Hono** + **Bun**, JSX templating, no client-side framework.

### Two-database design

Dev Waymark separates **source data** from **application state**:

| Concern                           | Owner             | Storage                                 | Default                  |
| --------------------------------- | ----------------- | --------------------------------------- | ------------------------ |
| Source data (entities + metadata) | Pipeline / client | Parquet snapshot, always read by DuckDB | `fixtures/golden/bucket` |
| App state (presets, views, etc.)  | Dev Waymark / app | SQLite or Postgres                      | `dev-waymark-app.sqlite` |

The two are configured independently. The source isn't pluggable: it is always a pipeline snapshot (see [`pipeline/CONTRACT.md`](pipeline/CONTRACT.md)), and the repositories write DuckDB SQL against it. Dev Waymark never creates, migrates or writes to it.

### Data flow

```
Pipeline snapshot (Parquet)
    ↓  DuckdbSourceAdapter (src/db/source/duckdb.ts)
entityRepository (EAV queries, filters, chart aggregation)
    ↓
Handlers → Page Components → HTML
```

Application state writes flow through `AppStateRepository`; the source is read-only from the app's standpoint.

### Layer responsibilities

- **`index.tsx`** — Entry point. Loads config, opens the source and app-state stores, wires routes.
- **`src/config.ts`** — Centralised environment config. Single place to read all env vars.
- **`src/db/source/`** — Opens a pipeline snapshot in DuckDB (`duckdb.ts`), plus the golden and test fixtures.
- **`src/db/appState/`** — `AppStateRepository` interface + SQLite / Postgres implementations.
- **`src/db/appState/migrations/`** — App-state migration files (one per feature).
- **`src/db/entityRepository.ts`** — EAV query logic in DuckDB SQL: filters, paging, and the grouped series behind each chart.
- **`src/handlers/`** — Thin route handlers: parse request, call repo, render page.
- **`src/domain/`** — Pure business logic.
- **`src/schemas/`** — Shared Zod schemas and inferred types.
- **`src/frontend/`** — JSX page/component templates and client-side scripts.
- **`pipeline/`** — The Python data pipeline that builds the source tables. Separate from the app; see [Data pipeline](#data-pipeline).

### Adding a new app state adapter

1. Create `src/db/appState/<name>.ts` implementing `AppStateRepository`.
2. Add the adapter name to `AppDbAdapterSchema` in `src/config.ts`.
3. Add a case to `createAppStateRepo()` in `src/db/appState/factory.ts`.

### Adding an app-state migration

1. Create `src/db/appState/migrations/migration-<timestamp>.ts` with `sqlite` and `postgres` exports, each containing `up` and `down` SQL strings.
2. Register it in `src/db/appState/migrations/index.ts`.
