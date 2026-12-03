"""Authentication utilities (PBKDF2 passwords, HS256 JWT tokens, and RBAC dependencies)."""

import base64
import hashlib
import hmac
import json
import os
import time
from typing import Any
import uuid

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from src.backend.core.config import Settings, get_settings
from src.backend.db.models import RevokedJwt, User
from src.backend.db.session import get_db

_bearer_scheme = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    """Hash a password with PBKDF2-HMAC-SHA256 and a random 16-byte salt."""
    salt = os.urandom(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 120_000)
    return f"{base64.urlsafe_b64encode(salt).decode()}${base64.urlsafe_b64encode(digest).decode()}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Constant-time verification against a stored PBKDF2 hash."""
    try:
        salt_b64, digest_b64 = stored_hash.split("$", 1)
        salt = base64.urlsafe_b64decode(salt_b64.encode())
        expected = base64.urlsafe_b64decode(digest_b64.encode())
        actual = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 120_000)
        return hmac.compare_digest(actual, expected)
    except (ValueError, TypeError):
        return False


def _b64_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64_decode(txt: str) -> bytes:
    pad = "=" * ((4 - len(txt) % 4) % 4)
    return base64.urlsafe_b64decode((txt + pad).encode("ascii"))


def create_access_token(user_id: str, role: str, settings: Settings | None = None) -> str:
    """Issue a signed HS256 JWT token."""
    cfg = settings or get_settings()
    now = int(time.time())
    header = _b64_encode(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode())
    payload = _b64_encode(
        json.dumps(
            {"sub": user_id, "role": role, "jti": uuid.uuid4().hex, "iat": now, "exp": now + cfg.jwt_expire_minutes * 60},
            separators=(",", ":"),
        ).encode()
    )
    signing_input = f"{header}.{payload}".encode("ascii")
    sig = hmac.new(cfg.jwt_secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
    return f"{header}.{payload}.{_b64_encode(sig)}"


def decode_access_token(token: str, settings: Settings | None = None) -> dict[str, Any]:
    """Verify HS256 JWT signature and expiration claims."""
    cfg = settings or get_settings()
    parts = token.split(".")
    if len(parts) != 3:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Malformed bearer token")
    header_b64, payload_b64, sig_b64 = parts
    try:
        header = json.loads(_b64_decode(header_b64))
        if header.get("alg") != "HS256":
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unsupported token algorithm")
        expected_sig = hmac.new(
            cfg.jwt_secret.encode("utf-8"), f"{header_b64}.{payload_b64}".encode("ascii"), hashlib.sha256
        ).digest()
        if not hmac.compare_digest(expected_sig, _b64_decode(sig_b64)):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token signature")
        claims = json.loads(_b64_decode(payload_b64))
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid bearer token") from exc

    if int(claims.get("exp", 0)) < int(time.time()):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token expired")
    return claims


def get_current_user(
    creds: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    """Resolve authenticated user from Bearer JWT credentials."""
    if not creds or creds.scheme.lower() != "bearer":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")
    claims = decode_access_token(creds.credentials)
    jti = claims.get("jti")
    if jti and db.get(RevokedJwt, jti):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session signed out")
    user = db.get(User, claims.get("sub"))
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")
    return user


def get_optional_user(
    creds: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
    db: Session = Depends(get_db),
) -> User | None:
    """Resolve user when Bearer token is valid, otherwise return None."""
    if not creds or creds.scheme.lower() != "bearer":
        return None
    try:
        return get_current_user(creds, db)
    except HTTPException:
        return None


def require_roles(*allowed_roles: str):
    """Enforce role-based access control across protected routes."""

    def _guard(user: User = Depends(get_current_user)) -> User:
        if user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Role '{user.role}' lacks permission ({', '.join(allowed_roles)})",
            )
        return user

    return _guard
