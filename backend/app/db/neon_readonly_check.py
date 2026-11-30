"""Read-only preflight for the restored OCHIVA Neon development database."""

from sqlalchemy import text

from app.core.config import settings
from app.db.session import engine


EXPECTED_DATABASE = "project_management"
EXPECTED_REVISION = "61902890840b"
EXPECTED_POSTGRES_MAJOR = 16


def main() -> int:
    url = settings.get_database_url()
    if not url.host or not settings._is_neon_host(url.host):
        raise SystemExit("Refusing check: configured database host is not Neon.")
    if "-pooler." in url.host.lower():
        raise SystemExit("Use the direct Neon endpoint for this read-only transaction check.")

    with engine.connect() as connection:
        connection.execute(text("SET TRANSACTION READ ONLY"))

        identity = connection.execute(
            text(
                "SELECT current_database(), current_user, "
                "current_setting('server_version_num')"
            )
        ).one()
        revision = connection.execute(
            text("SELECT version_num FROM alembic_version")
        ).scalar_one()
        select_result = connection.execute(text("SELECT 1")).scalar_one()
        user_count = connection.execute(text("SELECT count(*) FROM users")).scalar_one()
        read_only = connection.execute(
            text("SELECT current_setting('transaction_read_only')")
        ).scalar_one()
        connection.rollback()

    database_name, role_name, version_num = identity
    postgres_major = int(version_num) // 10000

    print(f"database={database_name}")
    print(f"role={role_name}")
    print(f"postgres_major={postgres_major}")
    print(f"alembic_revision={revision}")
    print(f"select_1={select_result}")
    print(f"users_count={user_count}")
    print(f"transaction_read_only={read_only}")

    if database_name != EXPECTED_DATABASE:
        raise SystemExit("Read-only check failed: unexpected database name.")
    if postgres_major != EXPECTED_POSTGRES_MAJOR:
        raise SystemExit("Read-only check failed: unexpected PostgreSQL major version.")
    if revision != EXPECTED_REVISION:
        raise SystemExit("Read-only check failed: unexpected Alembic revision.")
    if select_result != 1 or read_only != "on":
        raise SystemExit("Read-only check failed: transaction was not read-only.")

    print("result=read-only Neon preflight passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
