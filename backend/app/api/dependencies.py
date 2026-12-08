from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import InvalidTokenError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.jwt import ALGORITHM
from app.db.session import get_db
from app.models.user import User
import jwt


security = HTTPBearer()


def get_authenticated_user(
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: Session = Depends(get_db),
) -> User:
    token = credentials.credentials

    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[ALGORITHM],
        )

        user_id = payload.get("sub")

        if user_id is None:
            raise HTTPException(
                status_code=401,
                detail="Invalid token",
            )

    except InvalidTokenError:
        raise HTTPException(
            status_code=401,
            detail="Invalid token",
        )

    user = db.scalar(
        select(User).where(User.id == int(user_id))
    )

    if user is None:
        raise HTTPException(
            status_code=401,
            detail="User not found",
        )

    if user.email_verification_required and user.email_verified_at is None:
        raise HTTPException(
            status_code=403,
            detail="Email verification is required before you can use this account",
        )

    return user


def get_current_user(
    current_user: User = Depends(get_authenticated_user),
) -> User:
    if current_user.onboarding_required and not current_user.onboarding_completed:
        raise HTTPException(
            status_code=403,
            detail="Complete onboarding before using the application",
        )
    return current_user
