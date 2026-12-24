"""Security helpers for JWT authentication, hashing, and token verification."""
import logging
import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional

import bcrypt
import jwt

logger = logging.getLogger(__name__)

_ALLOWED_ALGORITHMS = frozenset({"HS256", "HS384", "HS512"})
_KNOWN_WEAK_SECRETS = frozenset({
    "",
    "mindmorph-dev-secret-key-change-in-prod-1234567890",
    "changeme",
    "secret",
    "dev-secret",
})
_MIN_PROD_SECRET_BYTES = 32
_EPHEMERAL_DEV_SECRET = secrets.token_urlsafe(48)
_warned_ephemeral_secret = False


def _is_production() -> bool:
    env = os.getenv("MINDMORPH_ENV", os.getenv("APP_ENV", os.getenv("ENV", ""))).strip().lower()
    require_secret = os.getenv("MINDMORPH_REQUIRE_JWT_SECRET", "").strip().lower() in {"1", "true", "yes"}
    return env in {"prod", "production"} or require_secret


def get_jwt_secret_key() -> str:
    """Resolve the signing secret dynamically from the environment.

    In production (MINDMORPH_ENV=production or MINDMORPH_REQUIRE_JWT_SECRET=1), a strong
    JWT_SECRET_KEY (>= 32 bytes, non-default) is mandatory. Outside production, missing or blank
    JWT_SECRET_KEY falls back to a per-process ephemeral random secret instead of a static key.
    """
    global _warned_ephemeral_secret
    raw = os.getenv("JWT_SECRET_KEY", "").strip()
    if _is_production():
        if raw in _KNOWN_WEAK_SECRETS or len(raw.encode("utf-8")) < _MIN_PROD_SECRET_BYTES:
            raise RuntimeError(
                "JWT_SECRET_KEY must be set to a strong non-default secret (>= 32 bytes) in production."
            )
        return raw
    if raw:
        return raw
    if not _warned_ephemeral_secret:
        _warned_ephemeral_secret = True
        logger.warning(
            "JWT_SECRET_KEY is not set; using an ephemeral per-process secret for dev/test. "
            "Set JWT_SECRET_KEY in production."
        )
    return _EPHEMERAL_DEV_SECRET


def get_jwt_algorithm() -> str:
    alg = os.getenv("JWT_ALGORITHM", "HS256").strip().upper() or "HS256"
    if alg not in _ALLOWED_ALGORITHMS:
        raise ValueError(f"Unsupported JWT_ALGORITHM {alg!r}; allowed: {sorted(_ALLOWED_ALGORITHMS)}")
    return alg


def get_access_token_expire_minutes() -> int:
    raw = os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "1440").strip() or "1440"
    minutes = int(raw)
    if minutes <= 0:
        raise ValueError("ACCESS_TOKEN_EXPIRE_MINUTES must be positive")
    return minutes


# Preserved for backward-compatible inspection; runtime helpers read env dynamically.
JWT_ALGORITHM = os.getenv("JWT_ALGORITHM", "HS256")
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "1440") or "1440")


def hash_password(password: str) -> str:
    """Hash a plaintext password with bcrypt."""
    if not isinstance(password, str) or not password or not password.strip():
        raise ValueError("Password cannot be empty or whitespace only")
    pw_bytes = password.encode("utf-8")
    if len(pw_bytes) > 72:
        raise ValueError("Password cannot exceed 72 bytes")
    salt = bcrypt.gensalt()
    return bcrypt.hashpw(pw_bytes, salt).decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify a plaintext password against a bcrypt hash."""
    if (
        not isinstance(plain_password, str)
        or not isinstance(hashed_password, str)
        or not plain_password
        or not plain_password.strip()
        or not hashed_password
    ):
        return False
    try:
        pw_bytes = plain_password.encode("utf-8")[:72]
        hash_bytes = hashed_password.encode("utf-8")
        return bcrypt.checkpw(pw_bytes, hash_bytes)
    except Exception:
        return False


def create_access_token(
    user_id: str,
    email: str,
    expires_delta: Optional[timedelta] = None,
    extra_claims: Optional[dict] = None,
) -> str:
    """Create a signed JWT access token containing subject identity and expiration."""
    if not isinstance(user_id, str) or not user_id.strip():
        raise ValueError("user_id is required to create an access token")

    now = datetime.now(timezone.utc)
    if expires_delta is not None:
        expire = now + expires_delta
    else:
        expire = now + timedelta(minutes=get_access_token_expire_minutes())

    to_encode = {
        "sub": str(user_id).strip(),
        "email": str(email or "").strip().lower(),
        "iat": int(now.timestamp()),
        "exp": int(expire.timestamp()),
    }
    if extra_claims:
        to_encode.update(extra_claims)

    encoded_jwt = jwt.encode(to_encode, get_jwt_secret_key(), algorithm=get_jwt_algorithm())
    return encoded_jwt


def decode_access_token(token: str) -> Optional[dict]:
    """Decode and validate a signed JWT access token.

    Returns claims dictionary if valid and not expired, else None.
    """
    if not isinstance(token, str) or not token.strip():
        return None
    try:
        payload = jwt.decode(
            token.strip(),
            get_jwt_secret_key(),
            algorithms=[get_jwt_algorithm()],
            options={"require": ["exp", "sub"]},
        )
        if not str(payload.get("sub", "")).strip():
            return None
        return payload
    except (jwt.PyJWTError, Exception):
        return None

