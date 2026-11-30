from pathlib import Path

from pydantic import SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import URL, make_url
from sqlalchemy.exc import ArgumentError


BASE_DIR = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    database_url: SecretStr | None = None
    postgres_db: str | None = None
    postgres_user: str | None = None
    postgres_password: SecretStr | None = None
    postgres_host: str | None = None
    postgres_port: int = 5432
    postgres_sslmode: str | None = None
    postgres_channel_binding: str | None = None
    jwt_secret_key: str
    jwt_access_token_expire_minutes: int = 30
    frontend_url: str = "http://localhost:5173"
    media_root: Path = BASE_DIR / "media"
    attachment_cleanup_enabled: bool | None = None
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_username: str | None = None
    smtp_password: str | None = None
    smtp_from_email: str | None = None
    smtp_use_tls: bool = True
    email_verification_expire_minutes: int = 10
    email_verification_max_attempts: int = 5

    @field_validator("database_url", mode="before")
    @classmethod
    def empty_database_url_is_unset(cls, value: str | None) -> str | None:
        return value or None

    @field_validator("attachment_cleanup_enabled", mode="before")
    @classmethod
    def empty_cleanup_setting_is_unset(cls, value: bool | str | None) -> bool | None:
        return None if value == "" else value

    @field_validator("media_root", mode="before")
    @classmethod
    def resolve_media_root(cls, value: str | Path) -> Path:
        path = Path(value)
        return path if path.is_absolute() else BASE_DIR / path

    @model_validator(mode="after")
    def validate_database_configuration(self) -> "Settings":
        if self.database_url is None:
            missing = [
                name
                for name, value in (
                    ("POSTGRES_DB", self.postgres_db),
                    ("POSTGRES_USER", self.postgres_user),
                    ("POSTGRES_PASSWORD", self.postgres_password),
                    ("POSTGRES_HOST", self.postgres_host),
                )
                if value is None or value == ""
            ]
            if missing:
                raise ValueError(
                    "Set DATABASE_URL or the POSTGRES_DB, POSTGRES_USER, "
                    "POSTGRES_PASSWORD, and POSTGRES_HOST settings."
                )
            url = self._component_database_url()
        else:
            try:
                url = make_url(self.database_url.get_secret_value())
            except (ArgumentError, ValueError):
                raise ValueError("DATABASE_URL must be a valid PostgreSQL URL.") from None
            url = self._normalize_driver(url)

        if not url.host or not url.database or not url.username or url.password is None:
            raise ValueError(
                "The database connection must include a host, database, user, and password."
            )

        if self._is_neon_host(url.host):
            sslmode = self._query_value(url.query.get("sslmode"))
            channel_binding = self._query_value(url.query.get("channel_binding"))
            if sslmode not in {"require", "verify-ca", "verify-full"}:
                raise ValueError(
                    "Neon connections require sslmode=require or a stricter TLS mode."
                )
            if channel_binding != "require":
                raise ValueError("Neon connections require channel_binding=require.")

        if self.attachment_cleanup_enabled is None:
            self.attachment_cleanup_enabled = not self._is_neon_host(url.host)

        return self

    def get_database_url(self) -> URL:
        if self.database_url is not None:
            try:
                return self._normalize_driver(
                    make_url(self.database_url.get_secret_value())
                )
            except (ArgumentError, ValueError):
                raise ValueError("DATABASE_URL must be a valid PostgreSQL URL.") from None
        return self._component_database_url()

    def _component_database_url(self) -> URL:
        query: dict[str, str] = {}
        if self.postgres_sslmode:
            query["sslmode"] = self.postgres_sslmode
        if self.postgres_channel_binding:
            query["channel_binding"] = self.postgres_channel_binding

        return URL.create(
            drivername="postgresql+psycopg",
            username=self.postgres_user,
            password=(
                self.postgres_password.get_secret_value()
                if self.postgres_password is not None
                else None
            ),
            host=self.postgres_host,
            port=self.postgres_port,
            database=self.postgres_db,
            query=query,
        )

    @staticmethod
    def _normalize_driver(url: URL) -> URL:
        if url.drivername in {"postgres", "postgresql"}:
            return url.set(drivername="postgresql+psycopg")
        if url.drivername != "postgresql+psycopg":
            raise ValueError("Use a PostgreSQL URL with the psycopg driver.")
        return url

    @staticmethod
    def _is_neon_host(host: str) -> bool:
        return host.lower().rstrip(".").endswith(".neon.tech")

    @staticmethod
    def _query_value(value: object) -> str | None:
        if isinstance(value, tuple):
            value = value[-1] if value else None
        return str(value).lower() if value is not None else None

    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


settings = Settings()
