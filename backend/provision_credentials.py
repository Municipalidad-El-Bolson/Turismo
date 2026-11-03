"""Explicit per-account provisioning. Outputs secrets only to a new private file outside the repository."""
import argparse
import asyncio
import json
import os
from pathlib import Path
import secrets
from app.auth import hash_password
from app.database import connect_database, close_database, get_database


async def main(args):
    target = Path(args.output).resolve()
    code_dir = Path(__file__).resolve().parent
    repo = code_dir.parent if code_dir.name == "backend" else code_dir
    if target.is_relative_to(repo):
        raise ValueError("El archivo privado debe quedar fuera del repositorio")
    await connect_database()
    try:
        db = get_database()
        user = await db.users.find_one({"_id": args.user_id, "role": args.role})
        if not user:
            raise ValueError("La cuenta y el rol indicados no existen; no se modificó nada")
        if args.role != "establishment" and not user.get("username"):
            raise ValueError("La cuenta no tiene nombre de usuario")
        password = secrets.token_urlsafe(24)
        # Exclusive creation prevents overwriting a previous credential handoff.
        fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as output:
            json.dump({"user_id": user["_id"], "username": user.get("username"), "role": user["role"], "password": password}, output)
            output.flush()
            os.fsync(output.fileno())
        await db.users.update_one({"_id": user["_id"], "role": args.role}, {"$set": {"password_hash": hash_password(password)}, "$unset": {"password": ""}})
        await db.auth_sessions.delete_many({"user_id": user["_id"]})
        print("Credencial actualizada; entrega privada en el archivo indicado. Sesiones anteriores revocadas.")
    finally:
        await close_database()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--user-id", required=True)
    parser.add_argument("--role", choices=["admin", "tourism", "marketing", "establishment"], required=True)
    parser.add_argument("--output", required=True)
    asyncio.run(main(parser.parse_args()))
