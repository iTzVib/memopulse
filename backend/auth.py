"""SQL-backed user authentication and bearer session token management."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import re
import secrets
import sqlite3
from typing import Any
import uuid

from fastapi import Header, HTTPException

from database import get_connection, hash_password, init_db

SESSION_TTL_DAYS = 14
USERNAME_RE = re.compile(r"^[a-zA-Z0-9_.-]{3,32}$")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def verify_password(password: str, stored_hash: str) -> bool:
    """Verify a plaintext password against a stored PBKDF2-HMAC-SHA256 hash."""
    try:
        scheme, iter_str, salt_hex, digest_hex = stored_hash.split("$", 3)
        if scheme != "pbkdf2_sha256":
            return False
        iterations = int(iter_str)
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(digest_hex)
    except Exception:
        return False

    actual = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt,
        iterations,
    )
    return hmac.compare_digest(actual, expected)


def _serialize_user(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "username": row["username"],
        "email": row["email"],
        "full_name": row["full_name"],
        "created_at": row["created_at"],
    }


def _create_session(conn: sqlite3.Connection, user_id: str) -> str:
    now = datetime.now(timezone.utc)
    expires = now + timedelta(days=SESSION_TTL_DAYS)
    token = secrets.token_urlsafe(32)
    conn.execute(
        """
        INSERT INTO sessions (token, user_id, created_at, expires_at)
        VALUES (?, ?, ?, ?)
        """,
        (token, user_id, now.isoformat(), expires.isoformat()),
    )
    return token


def register_user(
    *,
    username: str,
    email: str,
    full_name: str,
    password: str,
) -> dict[str, Any]:
    init_db()
    clean_username = username.strip()
    clean_email = email.strip().lower()
    clean_name = full_name.strip()

    if not USERNAME_RE.match(clean_username):
        raise HTTPException(
            status_code=400,
            detail="Username must be 3-32 characters (letters, numbers, _, ., -).",
        )
    if not EMAIL_RE.match(clean_email):
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")
    if len(clean_name) < 2:
        raise HTTPException(status_code=400, detail="Full name must be at least 2 characters.")
    if len(password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")

    user_id = f"user-{uuid.uuid4().hex[:10]}"
    now_iso = datetime.now(timezone.utc).isoformat()
    pw_hash = hash_password(password)

    with get_connection() as conn:
        existing = conn.execute(
            "SELECT username, email FROM users WHERE username = ? OR email = ?",
            (clean_username, clean_email),
        ).fetchone()
        if existing is not None:
            if existing["username"].lower() == clean_username.lower():
                raise HTTPException(status_code=409, detail="Username is already taken.")
            raise HTTPException(status_code=409, detail="An account with this email already exists.")

        conn.execute(
            """
            INSERT INTO users (id, username, email, full_name, password_hash, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (user_id, clean_username, clean_email, clean_name, pw_hash, now_iso),
        )
        token = _create_session(conn, user_id)
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()

    return {
        "token": token,
        "user": _serialize_user(row),
    }


def login_user(*, identifier: str, password: str) -> dict[str, Any]:
    init_db()
    clean_id = identifier.strip()
    if not clean_id or not password:
        raise HTTPException(status_code=400, detail="Username/email and password are required.")

    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM users WHERE username = ? OR email = ?",
            (clean_id, clean_id.lower()),
        ).fetchone()
        if row is None or not verify_password(password, row["password_hash"]):
            raise HTTPException(status_code=401, detail="Invalid username/email or password.")
        token = _create_session(conn, row["id"])

    return {
        "token": token,
        "user": _serialize_user(row),
    }


def logout_session(token: str | None) -> None:
    if not token:
        return
    init_db()
    with get_connection() as conn:
        conn.execute("DELETE FROM sessions WHERE token = ?", (token,))


def extract_bearer_token(authorization: str | None) -> str | None:
    if not authorization:
        return None
    parts = authorization.strip().split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return None
    return parts[1].strip() or None


def resolve_user_from_token(token: str | None) -> dict[str, Any] | None:
    if not token:
        return None
    init_db()
    now = datetime.now(timezone.utc)
    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT u.*, s.expires_at
            FROM sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.token = ?
            """,
            (token,),
        ).fetchone()
        if row is None:
            return None
        expires = datetime.fromisoformat(row["expires_at"])
        if expires.tzinfo is None:
            expires = expires.replace(tzinfo=timezone.utc)
        if expires <= now:
            conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
            return None
        return _serialize_user(row)


def get_current_user(
    authorization: str | None = Header(default=None),
) -> dict[str, Any]:
    token = extract_bearer_token(authorization)
    user = resolve_user_from_token(token)
    if user is None:
        raise HTTPException(
            status_code=401,
            detail="Authentication required. Please sign in.",
        )
    return user


def get_optional_user(
    authorization: str | None = Header(default=None),
) -> dict[str, Any] | None:
    token = extract_bearer_token(authorization)
    return resolve_user_from_token(token)
