"""Opaque expiring sessions; persist hashes, never raw passwords or tokens."""
from datetime import UTC, datetime, timedelta
import hashlib
import hmac
import secrets
import re
from fastapi import HTTPException
from starlette.concurrency import run_in_threadpool
from .database import get_database


def hash_password(password):
    if len(password) < 12:
        raise ValueError("La contraseña debe tener al menos 12 caracteres")
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 600000).hex()
    return "$".join(["pbkdf2_sha256", "600000", salt, digest])


def verify_password(password, stored):
    try:
        scheme, rounds, salt, expected = stored.split("$")
        if scheme != "pbkdf2_sha256" or int(rounds) != 600000:
            return False
        actual = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), int(rounds)).hex()
        return hmac.compare_digest(actual, expected)
    except (ValueError, AttributeError):
        return False


def token_digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


async def authenticate(identifier, password, establishment=False, by_id=False):
    db = get_database()
    now = datetime.now(UTC)
    key = token_digest(("establishment:" if establishment else "agency:") + identifier)
    attempt = await db.login_attempts.find_one_and_update(
        {"_id": key}, {"$inc": {"count": 1}, "$setOnInsert": {"expires_at": now + timedelta(minutes=15)}},
        upsert=True, return_document=True,
    )
    if attempt["expires_at"].replace(tzinfo=UTC) < now:
        await db.login_attempts.update_one({"_id": key}, {"$set": {"count": 1, "expires_at": now + timedelta(minutes=15)}})
    elif attempt["count"] > 10:
        raise HTTPException(429, "Demasiados intentos. Espera 15 minutos.")
    if establishment:
        identifier = identifier.strip()
        matches = await db.users.find({
            "role": "establishment",
            "habilitation_number": {"$regex": r"^\s*" + re.escape(identifier) + r"\s*$"},
        }).limit(2).to_list(length=2) if identifier and not by_id else []
        user = await db.users.find_one({"_id": identifier, "role": "establishment"}) if by_id else (matches[0] if len(matches) == 1 else None)
        valid = bool(identifier) and len(identifier) <= 100
    else:
        user = await db.users.find_one({"username": identifier})
        stored = user.get("password_hash", "") if user else ""
        valid = await run_in_threadpool(verify_password, password or "", stored or "pbkdf2_sha256$600000$invalid$invalid")
    if not user or not valid or bool(user.get("role") == "establishment") != establishment:
        raise HTTPException(401, "Credenciales incorrectas")
    await db.login_attempts.delete_one({"_id": key})
    token = secrets.token_urlsafe(32)
    await db.auth_sessions.insert_one({"_id": token_digest(token), "user_id": user["_id"], "expires_at": now + timedelta(hours=8)})
    return user, token


async def session_user(authorization):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Inicia sesión")
    session = await get_database().auth_sessions.find_one({"_id": token_digest(authorization[7:]), "expires_at": {"$gt": datetime.now(UTC)}})
    if not session:
        raise HTTPException(401, "Sesión vencida o inválida")
    user = await get_database().users.find_one({"_id": session["user_id"]})
    if not user:
        raise HTTPException(401, "Usuario no disponible")
    return user
