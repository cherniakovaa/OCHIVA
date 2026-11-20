from datetime import datetime, timedelta
import hashlib
import hmac
import math
import secrets

from fastapi import HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.email_token import EmailToken


TOKEN_PURPOSE_VERIFY = "verify_email"
TOKEN_PURPOSE_CHANGE = "change_email"
TOKEN_COOLDOWN = timedelta(seconds=60)
CODE_LENGTH = 6


def resend_after_seconds(record: EmailToken | None) -> int:
    if record is None or record.last_sent_at is None:
        return 0
    remaining = (record.last_sent_at + TOKEN_COOLDOWN - datetime.utcnow()).total_seconds()
    return max(0, math.ceil(remaining))


def _code_hash(*, user_id: int, purpose: str, pending_email: str | None, code: str) -> str:
    message = f"{user_id}:{purpose}:{(pending_email or '').lower()}:{code}".encode("utf-8")
    return hmac.new(settings.jwt_secret_key.encode("utf-8"), message, hashlib.sha256).hexdigest()


def clear_inactive_pending_email(db: Session, email: str) -> None:
    now = datetime.utcnow()
    inactive_records = db.scalars(
        select(EmailToken)
        .where(
            func.lower(EmailToken.pending_email) == email.lower(),
            or_(EmailToken.used_at.is_not(None), EmailToken.expires_at <= now),
        )
        .with_for_update()
    ).all()
    for record in inactive_records:
        record.pending_email = None
    if inactive_records:
        db.flush()


def prepare_email_code(
    db: Session,
    *,
    user_id: int,
    purpose: str,
    pending_email: str | None = None,
    enforce_cooldown: bool = False,
) -> tuple[str | None, EmailToken]:
    now = datetime.utcnow()
    normalized_email = pending_email.strip().lower() if pending_email else None
    record = db.scalar(
        select(EmailToken)
        .where(EmailToken.user_id == user_id, EmailToken.purpose == purpose)
        .with_for_update()
    )
    if enforce_cooldown and record and record.last_sent_at and now - record.last_sent_at < TOKEN_COOLDOWN:
        return None, record

    previous_hash = None
    previous_email = None
    if record is not None and record.used_at is None and record.expires_at > now:
        previous_hash = record.token_hash
        previous_email = record.pending_email
    while True:
        code = f"{secrets.randbelow(10**CODE_LENGTH):0{CODE_LENGTH}d}"
        if previous_hash is not None:
            previous_code_hash = _code_hash(
                user_id=user_id,
                purpose=purpose,
                pending_email=previous_email,
                code=code,
            )
            if hmac.compare_digest(previous_hash, previous_code_hash):
                continue
        digest = _code_hash(user_id=user_id, purpose=purpose, pending_email=normalized_email, code=code)
        break
    expires_at = now + timedelta(minutes=settings.email_verification_expire_minutes)
    if record is None:
        record = EmailToken(
            user_id=user_id,
            purpose=purpose,
            token_hash=digest,
            pending_email=normalized_email,
            created_at=now,
            expires_at=expires_at,
            attempt_count=0,
            last_sent_at=now,
        )
        db.add(record)
    else:
        record.token_hash = digest
        record.pending_email = normalized_email
        record.created_at = now
        record.expires_at = expires_at
        record.used_at = None
        record.attempt_count = 0
        record.last_sent_at = now
    return code, record


def get_pending_email_code(db: Session, *, user_id: int, purpose: str) -> EmailToken | None:
    return db.scalar(
        select(EmailToken)
        .where(EmailToken.user_id == user_id, EmailToken.purpose == purpose)
        .with_for_update()
    )


def verify_email_code(
    db: Session,
    *,
    user_id: int,
    purpose: str,
    code: str,
    pending_email: str | None = None,
) -> EmailToken:
    record = get_pending_email_code(db, user_id=user_id, purpose=purpose)
    if record is None:
        raise HTTPException(status_code=400, detail="Verification code is invalid or has already been used")
    if record.attempt_count >= settings.email_verification_max_attempts:
        raise HTTPException(status_code=429, detail="Too many incorrect codes. Request a new code.")
    if record.used_at is not None:
        raise HTTPException(status_code=400, detail="Verification code is invalid or has already been used")
    if record.expires_at <= datetime.utcnow():
        raise HTTPException(status_code=410, detail="Verification code has expired")

    normalized_email = pending_email.strip().lower() if pending_email else None
    expected_hash = _code_hash(
        user_id=user_id,
        purpose=purpose,
        pending_email=normalized_email,
        code=code,
    )
    if not hmac.compare_digest(record.token_hash, expected_hash):
        record.attempt_count += 1
        if record.attempt_count >= settings.email_verification_max_attempts:
            record.used_at = datetime.utcnow()
        db.commit()
        if record.attempt_count >= settings.email_verification_max_attempts:
            raise HTTPException(status_code=429, detail="Too many incorrect codes. Request a new code.")
        raise HTTPException(status_code=400, detail="Verification code is incorrect")
    return record
