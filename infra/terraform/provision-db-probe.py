#!/usr/bin/env python3
"""Create and verify a connection-only Supabase Postgres login.

The password is stored outside the repository in a 0600 file. This script does
not grant table access or change the project's existing postgres password.
"""

import json
import os
from pathlib import Path
import re
import secrets
import stat
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

import psycopg2


PROJECT_REF = "mrfgptvywxcdxqyczxwh"
ROLE = "viva_native_probe"
REPO_ROOT = Path(__file__).resolve().parents[2]
CREDENTIAL_DIR = Path.home() / ".local" / "share" / "viva"
CREDENTIAL_FILE = CREDENTIAL_DIR / "db-native-probe.json"
API_BASE = f"https://api.supabase.com/v1/projects/{PROJECT_REF}"


def local_access_token():
    token = os.environ.get("SUPABASE_ACCESS_TOKEN")
    if token:
        return token
    try:
        lines = (REPO_ROOT / ".env").read_text(encoding="utf-8").splitlines()
    except OSError as error:
        raise RuntimeError("Missing root .env or SUPABASE_ACCESS_TOKEN") from error
    for line in lines:
        match = re.match(r"^\s*(?:export\s+)?Supabase_Key\s*=\s*(.*?)\s*$", line)
        if match:
            value = match.group(1)
            if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
                value = value[1:-1]
            if value:
                return value
    raise RuntimeError("Missing Supabase_Key in root .env")


def api_request(token, path, payload=None):
    body = None if payload is None else json.dumps(payload).encode("utf-8")
    request = Request(
        API_BASE + path,
        data=body,
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        },
        method="GET" if body is None else "POST",
    )
    try:
        with urlopen(request, timeout=20) as response:
            return json.load(response)
    except HTTPError as error:
        # API errors can echo SQL, including the new password. Never print body.
        raise RuntimeError(f"Supabase Management API returned HTTP {error.code}") from None
    except URLError as error:
        raise RuntimeError(f"Supabase Management API network error: {error.reason}") from None


def sql_query(token, query, read_only):
    return api_request(
        token,
        "/database/query",
        {"query": query, "read_only": read_only},
    )


def load_or_create_password():
    os.umask(0o077)
    CREDENTIAL_DIR.mkdir(mode=0o700, parents=True, exist_ok=True)
    if CREDENTIAL_DIR.is_symlink():
        raise RuntimeError("Credential directory must not be a symlink")
    CREDENTIAL_DIR.chmod(0o700)
    if stat.S_IMODE(CREDENTIAL_DIR.stat().st_mode) != 0o700:
        raise RuntimeError("Credential directory must support mode 0700")
    if CREDENTIAL_FILE.exists():
        if CREDENTIAL_FILE.is_symlink():
            raise RuntimeError("Credential file must not be a symlink")
        if stat.S_IMODE(CREDENTIAL_FILE.stat().st_mode) != 0o600:
            raise RuntimeError("Existing credential file must have mode 0600")
        saved = json.loads(CREDENTIAL_FILE.read_text(encoding="utf-8"))
        if saved.get("project_ref") != PROJECT_REF or saved.get("role") != ROLE:
            raise RuntimeError("Existing credential file belongs to another project or role")
        return saved["password"], False

    password = secrets.token_urlsafe(48)
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL
    if hasattr(os, "O_NOFOLLOW"):
        flags |= os.O_NOFOLLOW
    descriptor = os.open(CREDENTIAL_FILE, flags, 0o600)
    with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
        json.dump({"project_ref": PROJECT_REF, "role": ROLE, "password": password}, handle)
        handle.write("\n")
    if stat.S_IMODE(CREDENTIAL_FILE.stat().st_mode) != 0o600:
        CREDENTIAL_FILE.unlink()
        raise RuntimeError("Credential file must support mode 0600")
    return password, True


def pooler_host(token):
    config = api_request(token, "/config/database/pooler")
    entries = config if isinstance(config, list) else config.get("result", [])
    hosts = [entry.get("db_host") for entry in entries if entry.get("db_host")]
    if not hosts or not hosts[0].endswith(".pooler.supabase.com"):
        raise RuntimeError("No recognized Supabase shared-pooler host was returned")
    return hosts[0]


def ensure_role(token, password, password_was_created):
    rows = sql_query(
        token,
        f"select exists(select 1 from pg_roles where rolname = '{ROLE}') as present",
        True,
    )
    exists = bool(rows[0]["present"])
    if exists and password_was_created:
        raise RuntimeError(
            "Role already exists, but no matching saved credential existed; "
            "refusing to rotate it automatically"
        )
    if exists:
        return False

    # The role name is constant; the generated URL-safe password is SQL quoted.
    quoted_password = "'" + password.replace("'", "''") + "'"
    sql_query(
        token,
        f"CREATE ROLE {ROLE} WITH LOGIN PASSWORD {quoted_password} "
        "NOSUPERUSER NOINHERIT NOCREATEDB NOCREATEROLE "
        "NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 1",
        False,
    )
    sql_query(token, f"ALTER ROLE {ROLE} SET default_transaction_read_only = on", False)
    sql_query(token, f"GRANT CONNECT ON DATABASE postgres TO {ROLE}", False)
    return True


def verify_native_connection(host, password):
    ca_cert = os.environ.get("SUPABASE_DB_CA_CERT")
    if ca_cert and not Path(ca_cert).is_file():
        raise RuntimeError("SUPABASE_DB_CA_CERT does not point to a readable file")
    ssl_options = (
        {"sslmode": "verify-full", "sslrootcert": ca_cert}
        if ca_cert
        else {"sslmode": "require"}
    )
    last_error = None
    for attempt in range(4):
        try:
            with psycopg2.connect(
                host=host,
                port=5432,
                dbname="postgres",
                user=f"{ROLE}.{PROJECT_REF}",
                password=password,
                connect_timeout=8,
                application_name="viva-native-probe",
                **ssl_options,
            ) as connection:
                if not connection.info.ssl_in_use:
                    raise RuntimeError("PostgreSQL connection did not negotiate TLS")
                with connection.cursor() as cursor:
                    cursor.execute(
                        "select current_database(), current_user, "
                        "current_setting('transaction_read_only'), "
                        "has_schema_privilege(current_user, 'public', 'CREATE'), "
                        "has_database_privilege(current_user, current_database(), 'CREATE')"
                    )
                    database, user, read_only, schema_create, database_create = cursor.fetchone()
                    return {
                        "database": database,
                        "user": user,
                        "default_transaction_read_only": read_only,
                        "can_create_in_public_schema": schema_create,
                        "can_create_database_objects": database_create,
                        "tls_active": connection.info.ssl_in_use,
                        "tls_protocol": connection.info.ssl_attribute("protocol"),
                        "server_certificate_verified": bool(ca_cert),
                        "transport": "PostgreSQL wire protocol over TLS via session pooler",
                    }
        except psycopg2.Error as error:
            last_error = error.pgcode or error.__class__.__name__
            if attempt < 3:
                time.sleep(2)
    raise RuntimeError(f"Native PostgreSQL connection failed ({last_error})")


def main():
    token = local_access_token()
    host = pooler_host(token)
    rows = sql_query(
        token,
        f"select exists(select 1 from pg_roles where rolname = '{ROLE}') as present",
        True,
    )
    if rows[0]["present"] and not CREDENTIAL_FILE.is_file():
        raise RuntimeError(
            "Role already exists but this machine has no saved credential; "
            "refusing to create a replacement password file or rotate the role"
        )
    password, created_file = load_or_create_password()
    created_role = ensure_role(token, password, created_file)
    result = verify_native_connection(host, password)
    print(
        json.dumps(
            {
                "role_created": created_role,
                "project_ref": PROJECT_REF,
                "pooler_host": host,
                "port": 5432,
                "credential_file": str(CREDENTIAL_FILE),
                "credential_file_mode": oct(stat.S_IMODE(CREDENTIAL_FILE.stat().st_mode)),
                "connection": result,
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, OSError, ValueError, KeyError) as error:
        print(f"Database probe failed: {error}", file=sys.stderr)
        sys.exit(1)
