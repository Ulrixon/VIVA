#!/usr/bin/env bash
# =====================================================================
# init_db.sh: create and initialize the VIVA database
#
# Local (default): starts Supabase in Docker, rebuilds the database from
# the migrations, seeds test users and a test course, and verifies that
# roles appear in login tokens and course data is hidden from non-members.
#
#   ./database/init_db.sh                 # create (or rebuild) and seed
#   ./database/init_db.sh --no-seed       # create (or rebuild) only
#
# Remote: applies migrations to the hosted Supabase project. Never resets
# or drops remote data. Seeding is opt-in.
#
#   SUPABASE_PROJECT_REF=abcd1234 SUPABASE_DB_PASSWORD=... \
#     ./database/init_db.sh --remote
#
#   SUPABASE_PROJECT_REF=abcd1234 SUPABASE_DB_PASSWORD=... \
#   SUPABASE_SERVICE_ROLE_KEY=... SEED_PASSWORD=... \
#     ./database/init_db.sh --remote --seed
#
# Requirements: Docker (local only), Supabase CLI, Python 3.10+
#
# Environment variables
#   SCHEMA_FILE                Schema to install. Default: database/viva_schema.sql
#   SUPABASE_PROJECT_REF       Hosted project ref (remote only)
#   SUPABASE_DB_PASSWORD       Hosted database password (remote only)
#   SUPABASE_SERVICE_ROLE_KEY  Service role key (remote seeding only)
#   SEED_PASSWORD              Password for seeded test users
#                              (required for remote; optional locally)
#   SUPABASE_ANON_KEY          Anon key (remote only). When set with
#                              --seed, the auth setup is verified too.
# =====================================================================
set -euo pipefail

MODE="local"
SEED=""

for arg in "$@"; do
    case "$arg" in
        --remote)  MODE="remote" ;;
        --seed)    SEED="yes" ;;
        --no-seed) SEED="no" ;;
        -h|--help) sed -n '2,32p' "$0"; exit 0 ;;
        *) echo "Unknown option: $arg (use --help)" >&2; exit 1 ;;
    esac
done

# Seed by default locally, never by default remotely.
if [[ -z "$SEED" ]]; then
    [[ "$MODE" == "local" ]] && SEED="yes" || SEED="no"
fi

ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$ROOT"

SCHEMA_FILE="${SCHEMA_FILE:-$ROOT/database/viva_schema.sql}"
MIGRATION_DIR="$ROOT/supabase/migrations"
MIGRATION_FILE="$MIGRATION_DIR/20260928000000_initial_schema.sql"
SEED_SCRIPT="$ROOT/database/seed_dev_data.py"
VERIFY_SCRIPT="$ROOT/database/verify_auth_setup.py"

info() { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33mWARN:\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31mERROR:\033[0m %s\n' "$*" >&2; exit 1; }

require_cmd() {
    command -v "$1" >/dev/null 2>&1 || die "'$1' is not installed. $2"
}

require_env() {
    [[ -n "${!1:-}" ]] || die "Environment variable $1 is required for this mode."
}

# ---------------------------------------------------------------------
# Make sure the Supabase project folder and the initial migration exist.
# The migration file is the version the database is built from. It is
# created from SCHEMA_FILE once; after that, schema changes go in new
# migration files so the hosted database can be upgraded safely.
# ---------------------------------------------------------------------
prepare_migrations() {
    if [[ ! -f "$ROOT/supabase/config.toml" ]]; then
        info "Initializing Supabase project folder"
        printf 'n\nn\n' | supabase init >/dev/null
    fi

    mkdir -p "$MIGRATION_DIR"

    if [[ ! -f "$MIGRATION_FILE" ]]; then
        [[ -f "$SCHEMA_FILE" ]] || die "Schema file not found: $SCHEMA_FILE"
        info "Creating initial migration from $(basename "$SCHEMA_FILE")"
        cp "$SCHEMA_FILE" "$MIGRATION_FILE"
    elif [[ -f "$SCHEMA_FILE" ]] && ! cmp -s "$SCHEMA_FILE" "$MIGRATION_FILE"; then
        warn "$(basename "$SCHEMA_FILE") differs from the initial migration."
        warn "The database is built from the migration files. Put schema"
        warn "changes in a new migration: supabase migration new <name>"
    fi
}

run_seed() {
    require_cmd python3 "Install Python 3.10 or later."
    [[ -f "$SEED_SCRIPT" ]] || die "Seed script not found: $SEED_SCRIPT"
    info "Seeding test users, course, and enrollments"
    python3 "$SEED_SCRIPT"
}

run_verify() {
    [[ -f "$VERIFY_SCRIPT" ]] || die "Verify script not found: $VERIFY_SCRIPT"
    info "Verifying roles in login tokens and course visibility"
    python3 "$VERIFY_SCRIPT"
}

# ---------------------------------------------------------------------
# Local database
# ---------------------------------------------------------------------
init_local() {
    require_cmd docker   "Install Docker Desktop: https://docs.docker.com/get-docker/"
    require_cmd supabase "Install the CLI: https://supabase.com/docs/guides/local-development/cli/getting-started"
    docker info >/dev/null 2>&1 || die "Docker is installed but not running. Start Docker and retry."

    prepare_migrations

    info "Starting local Supabase (first run downloads images and can take a few minutes)"
    supabase start

    info "Rebuilding the local database from migrations (all local data is erased)"
    supabase db reset

    if [[ "$SEED" == "yes" ]]; then
        # Read the local API URL and service role key from the running stack.
        local status_env api_url service_key anon_key
        status_env="$(supabase status -o env)"
        api_url="$(sed -n 's/^API_URL="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p' <<<"$status_env")"
        service_key="$(sed -n 's/^SERVICE_ROLE_KEY="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p' <<<"$status_env")"
        anon_key="$(sed -n 's/^ANON_KEY="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p' <<<"$status_env")"
        [[ -n "$api_url" && -n "$service_key" && -n "$anon_key" ]] \
            || die "Could not read API_URL, SERVICE_ROLE_KEY, or ANON_KEY from 'supabase status'."

        SUPABASE_URL="$api_url" SUPABASE_SERVICE_ROLE_KEY="$service_key" run_seed
        SUPABASE_URL="$api_url" SUPABASE_ANON_KEY="$anon_key" run_verify
    fi

    info "Local database is ready. Run 'supabase status' for URLs and keys."
}

# ---------------------------------------------------------------------
# Hosted database
# ---------------------------------------------------------------------
init_remote() {
    require_cmd supabase "Install the CLI: https://supabase.com/docs/guides/local-development/cli/getting-started"
    require_env SUPABASE_PROJECT_REF
    require_env SUPABASE_DB_PASSWORD   # read by the CLI; never echoed
    if [[ "$SEED" == "yes" ]]; then
        require_env SUPABASE_SERVICE_ROLE_KEY
        require_env SEED_PASSWORD
    fi

    prepare_migrations

    warn "This applies pending migrations to the HOSTED project '$SUPABASE_PROJECT_REF'."
    read -r -p "Type the project ref to continue: " confirm
    [[ "$confirm" == "$SUPABASE_PROJECT_REF" ]] || die "Confirmation did not match. Nothing was changed."

    info "Linking to hosted project"
    supabase link --project-ref "$SUPABASE_PROJECT_REF"

    info "Applying pending migrations"
    supabase db push

    if [[ "$SEED" == "yes" ]]; then
        SUPABASE_URL="https://${SUPABASE_PROJECT_REF}.supabase.co" run_seed
        if [[ -n "${SUPABASE_ANON_KEY:-}" ]]; then
            SUPABASE_URL="https://${SUPABASE_PROJECT_REF}.supabase.co" run_verify
        fi
    fi

    info "Hosted database is up to date."
}

if [[ "$MODE" == "local" ]]; then
    init_local
else
    init_remote
fi
