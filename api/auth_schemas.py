from typing import Optional
from pydantic import BaseModel, EmailStr, Field, field_validator


def _strip_email_before(value):
    if isinstance(value, str):
        return value.strip()
    return value


def _normalize_email_after(value: EmailStr) -> str:
    return str(value).strip().lower()


class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=8, max_length=72, description="Password must be 8 to 72 characters")
    full_name: Optional[str] = Field(default="", max_length=200, description="Optional display name")

    @field_validator("email", mode="before")
    @classmethod
    def _strip_email(cls, v):
        return _strip_email_before(v)

    @field_validator("email", mode="after")
    @classmethod
    def _norm_email(cls, v: EmailStr) -> str:
        return _normalize_email_after(v)

    @field_validator("password")
    @classmethod
    def _check_password(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Password cannot be blank or whitespace only")
        if len(v.encode("utf-8")) > 72:
            raise ValueError("Password must be at most 72 bytes")
        return v

    @field_validator("full_name", mode="before")
    @classmethod
    def _clean_full_name(cls, v: Optional[str]) -> str:
        if v is None:
            return ""
        if not isinstance(v, str):
            raise ValueError("full_name must be a string")
        return v.strip()


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=1, description="Password is required")

    @field_validator("email", mode="before")
    @classmethod
    def _strip_email(cls, v):
        return _strip_email_before(v)

    @field_validator("email", mode="after")
    @classmethod
    def _norm_email(cls, v: EmailStr) -> str:
        return _normalize_email_after(v)

    @field_validator("password")
    @classmethod
    def _check_password(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Password cannot be blank or whitespace only")
        return v


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user_id: str
    email: str


class UserProfileResponse(BaseModel):
    id: str
    email: str
    full_name: Optional[str] = ""
    created_at: Optional[str] = None

