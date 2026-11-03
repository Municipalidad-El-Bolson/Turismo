"""Run only against a disposable MongoDB database named turismo_integration_check."""
import asyncio
import secrets
from datetime import UTC, timedelta
from app.auth import hash_password, token_digest
from datetime import datetime
from fastapi.testclient import TestClient
from app.main import app
from app.database import get_database
from app.config import settings

password = secrets.token_urlsafe(24)
assert settings.mongodb_db == "turismo_integration_check", "Disposable DB required"
async def seed():
    db = get_database()
    assert await db.users.count_documents({}) == 0, "Fresh DB required"
    for role in ["admin", "tourism", "marketing"]:
        await db.users.insert_one(dict(_id="test-"+role, username="test-"+role, role=role, display_name="Test "+role, password_hash=hash_password(password)))

with TestClient(app) as c:
    c.portal.call(seed)
    assert c.get("/health").status_code == 200
    assert c.get("/establishments?userId=test-admin").status_code == 401
    assert c.post("/auth/login", json=dict(username="test-admin", password="incorrect-password")).status_code == 401
    r = c.post("/auth/login", json=dict(username="test-admin", password=password))
    assert r.status_code == 200, r.text
    admin_token = r.json()["access_token"]
    c.headers["Authorization"] = "Bearer " + admin_token
    print("PASS real login and rejection of anonymous admin impersonation")
    payload = dict(parcel_number="test", accommodation_name="Integration hotel", address="Test address", phone="12345678")
    r = c.post("/admin/establishments?userId=test-admin", json=payload)
    assert r.status_code == 201, r.text
    eid = r.json()["id"]
    print("PASS API create + MongoDB persistence")
    payload["temporary_leave_history"] = [dict(start="2026-03-01", end="2026-03-05"), dict(start="2026-10-31", end="2026-11-01")]
    for _ in range(2):
        r = c.put(f"/admin/establishments/{eid}?userId=test-admin", json=payload)
        assert r.status_code == 200, r.text
        assert len(r.json()["temporary_leave_history"]) == 2
    payload["temporary_leave_history"] = []
    r = c.put(f"/admin/establishments/{eid}?userId=test-admin", json=payload)
    assert len(r.json()["temporary_leave_history"]) == 2
    print("PASS historical periods preserved and deduplicated across writes")
    payload["temporary_leave_history"] = [dict(start="2026-11-05", end="2026-11-01")]
    assert c.put(f"/admin/establishments/{eid}?userId=test-admin", json=payload).status_code == 422
    print("PASS invalid dates rejected")
    for agency_id in ["test-admin", "test-tourism", "test-marketing"]:
        assert c.post("/auth/login", json=dict(user_id=agency_id)).status_code == 401
    assert c.post("/auth/login", json=dict(username="test-admin")).status_code == 401
    assert c.post("/auth/login", json=dict(user_id="00000000")).status_code == 401
    r = c.post("/auth/login", json=dict(user_id=eid))
    assert r.status_code == 200, r.text
    merchant_token = r.json()["access_token"]
    c.headers["Authorization"] = "Bearer " + merchant_token
    assert c.get("/establishments?userId=test-admin").status_code == 403
    assert c.get("/establishments?userId="+eid).status_code == 403
    for day in ["2026-10-30", "2026-11-01", "2026-11-02"]:
        r = c.post(f"/establishments/{eid}/entries?userId={eid}", json=dict(week_start=day, occupied_places=0, occupied_units=0))
        assert r.status_code == 200, r.text
    c.headers["Authorization"] = "Bearer " + admin_token
    r = c.get("/establishments?userId=test-admin")
    assert r.status_code == 200, r.text
    item = next(i for i in r.json() if i["id"] == eid)
    assert item["responded_days"] == 1, item
    assert item["active_days"] >= 1
    print("PASS ranking excludes October and November leave; zero occupancy counts")
    for role in ["tourism", "marketing"]:
        r = c.post("/auth/login", json=dict(username="test-"+role, password=password))
        assert r.status_code == 200
        c.headers["Authorization"] = "Bearer " + r.json()["access_token"]
        assert c.post("/admin/establishments", json=payload).status_code == 403
        assert c.get("/establishments").status_code == (200 if role == "tourism" else 403)
        assert c.get("/admin/stats/availability").status_code == (200 if role == "marketing" else 403)
    c.headers["Authorization"] = "Bearer " + merchant_token
    assert c.post("/auth/logout").status_code == 200
    assert c.get("/establishments").status_code == 401
    c.headers["Authorization"] = "Bearer " + admin_token
    async def expire():
        await get_database().auth_sessions.update_one({"_id": token_digest(admin_token)}, {"$set": {"expires_at": datetime.now(UTC) - timedelta(seconds=1)}})
    c.portal.call(expire)
    assert c.get("/establishments").status_code == 401
    c.headers["Authorization"] = ""
    assert c.get("/establishments?userId=test-admin").status_code == 401
    for i in range(11):
        r = c.post("/auth/login", json=dict(username="nonexistent", password="invalid-password"))
    assert r.status_code == 429
    print("PASS roles, impersonation, logout, expiration and login rate limit")
