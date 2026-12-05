from datetime import datetime
from typing import ClassVar

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


def _validate_password_strength(value: str) -> str:
    if " " in value:
        raise ValueError("Password must not contain spaces")
    if not any(character.isupper() for character in value):
        raise ValueError("Password must contain an uppercase letter")
    if not any(character.islower() for character in value):
        raise ValueError("Password must contain a lowercase letter")
    if not any(character.isdigit() for character in value):
        raise ValueError("Password must contain a number")
    if not any(not character.isalnum() for character in value):
        raise ValueError("Password must contain a special character")
    return value


class UserCreate(BaseModel):
    username: str = Field(min_length=3, max_length=30, pattern=r"^[A-Za-z0-9_-]+$")
    email: EmailStr
    password: str = Field(min_length=8)
    first_name: str | None = Field(default=None, min_length=1, max_length=80)
    last_name: str | None = Field(default=None, min_length=1, max_length=80)

    @field_validator("first_name", "last_name")
    @classmethod
    def validate_optional_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        if not value:
            raise ValueError("Name cannot be empty")
        return value

    @field_validator("password")
    @classmethod
    def validate_password(cls, value: str) -> str:
        return _validate_password_strength(value)


class UserCreateWithInvitation(UserCreate):
    token: str = Field(min_length=20, max_length=200)
    first_name: str = Field(min_length=1, max_length=80)
    last_name: str = Field(min_length=1, max_length=80)

    @field_validator("first_name", "last_name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Name cannot be empty")
        return value


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    email: EmailStr
    first_name: str | None
    last_name: str | None
    created_at: datetime
    updated_at: datetime
    last_login_at: datetime | None = None
    avatar_url: str | None = None
    about_me: str | None = None
    onboarding_purposes: list[str] | None = None
    onboarding_completed: bool = False
    onboarding_required: bool


class UserProfileUpdate(BaseModel):
    first_name: str = Field(min_length=1, max_length=80)
    last_name: str = Field(min_length=1, max_length=80)
    about_me: str | None = Field(default=None, max_length=300)

    @field_validator("first_name", "last_name")
    @classmethod
    def validate_profile_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Name cannot be empty")
        return value

    @field_validator("about_me")
    @classmethod
    def validate_about_me(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None


class OnboardingWorkspaceResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    team_type: str | None = None
    team_size: str | None = None
    workspace_type: str | None = None
    description: str | None = None


class UserOnboardingResponse(BaseModel):
    first_name: str
    last_name: str
    about_me: str | None = None
    purposes: list[str] = Field(default_factory=list)
    avatar_url: str | None = None
    onboarding_completed: bool
    onboarding_required: bool
    workspace: OnboardingWorkspaceResponse


class UserOnboardingUpdate(BaseModel):
    first_name: str = Field(min_length=1, max_length=80)
    last_name: str = Field(min_length=1, max_length=80)
    about_me: str | None = Field(default=None, max_length=300)
    purposes: list[str] = Field(default_factory=list, max_length=8)
    team_type: str | None = Field(default=None, max_length=40)
    team_size: str | None = Field(default=None, max_length=20)
    workspace_name: str = Field(min_length=1, max_length=100)
    workspace_type: str | None = Field(default=None, max_length=40)
    workspace_description: str | None = Field(default=None, max_length=300)
    complete: bool = False

    PURPOSES: ClassVar[set[str]] = {
        "Project management", "Task management", "Team collaboration",
        "Testing and bug tracking", "Team communication", "Meeting planning",
        "Student projects", "Other",
    }
    TEAM_TYPES: ClassVar[set[str]] = {
        "Company", "Startup", "Project team", "Student team", "Freelancer", "Other",
    }
    TEAM_SIZES: ClassVar[set[str]] = {"1", "2–5", "6–10", "11–25", "26+"}
    WORKSPACE_TYPES: ClassVar[set[str]] = {"Company", "Startup", "Team", "Student project", "Other"}

    @field_validator("first_name", "last_name", "workspace_name")
    @classmethod
    def validate_required_onboarding_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be empty")
        return value

    @field_validator("about_me", "workspace_description")
    @classmethod
    def normalize_optional_onboarding_text(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None

    @field_validator("purposes")
    @classmethod
    def validate_purposes(cls, values: list[str]) -> list[str]:
        if len(values) != len(set(values)) or any(value not in cls.PURPOSES for value in values):
            raise ValueError("Select valid usage purposes")
        return values

    @field_validator("team_type")
    @classmethod
    def validate_team_type(cls, value: str | None) -> str | None:
        if value is not None and value not in cls.TEAM_TYPES:
            raise ValueError("Select a valid team type")
        return value

    @field_validator("team_size")
    @classmethod
    def validate_team_size(cls, value: str | None) -> str | None:
        if value is not None and value not in cls.TEAM_SIZES:
            raise ValueError("Select a valid team size")
        return value

    @field_validator("workspace_type")
    @classmethod
    def validate_workspace_type(cls, value: str | None) -> str | None:
        if value is not None and value not in cls.WORKSPACE_TYPES:
            raise ValueError("Select a valid workspace type")
        return value


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)

    @field_validator("new_password")
    @classmethod
    def validate_new_password(cls, value: str) -> str:
        return _validate_password_strength(value)


class LoginRequest(BaseModel):
    identifier: str
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str


class AccountVerificationResponse(TokenResponse):
    message: str


class RegistrationPendingResponse(BaseModel):
    email: EmailStr
    verification_required: bool = True
    email_sent: bool
    resend_after_seconds: int = 60


class EmailCodeRequest(BaseModel):
    email: EmailStr
    code: str = Field(pattern=r"^\d{6}$")


class EmailCodeOnlyRequest(BaseModel):
    code: str = Field(pattern=r"^\d{6}$")


class PendingEmailChangeResponse(BaseModel):
    pending_email: EmailStr | None = None
    expires_at: datetime | None = None
    resend_after_seconds: int = 0


class ResendVerificationRequest(BaseModel):
    email: EmailStr


class EmailChangeRequest(BaseModel):
    email: EmailStr
    current_password: str = Field(min_length=1, max_length=128)


class InvitationRegistrationResponse(UserResponse, TokenResponse):
    pass
