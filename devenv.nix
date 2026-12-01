{ pkgs, ... }:

{
  # Runtime tools available inside `devenv shell`. `gh` supplies the pipeline's
  # GITHUB_TOKEN; `duckdb` is for poking at the Parquet it writes.
  packages = [ pkgs.bun pkgs.gh pkgs.duckdb ];

  # The data pipeline in pipeline/. Entering the shell runs `uv sync` there, so
  # its dependencies are installed and `uv run` / `python` use them.
  languages.python = {
    enable = true;
    package = pkgs.python313;
    directory = "./pipeline";
    venv.enable = true;
    uv = {
      enable = true;
      sync.enable = true;
    };
  };

  # Optional Postgres for the app-state DB (the source is always a Parquet
  # snapshot read through DuckDB). One instance backs both `bun dev` and
  # `bun test:e2e`, isolated by database name: e2e test mode wipes the app DB
  # it's connected to on every server start, so dev dashboards on `waymark_app`
  # stay untouched while e2e wipes `waymark_app_e2e` (and its per-worker copies).
  services.postgres = {
    enable = true;
    package = pkgs.postgresql_16;
    listen_addresses = "127.0.0.1";
    port = 5433;

    initialDatabases = [
      { name = "waymark_app"; }
      { name = "waymark_app_e2e"; }
    ];

    # Superuser so test/globalSetup.ts can create the per-worker e2e databases.
    # Password is decorative: connections come from localhost under trust auth.
    initialScript = ''
      CREATE ROLE waymark WITH LOGIN PASSWORD 'waymark' SUPERUSER;
    '';
  };

  # `devenv up -d` runs process-compose in the background; test/globalSetup.ts
  # calls it automatically when Playwright can't reach the postgres port.
}
