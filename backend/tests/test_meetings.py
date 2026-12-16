import ast
import unittest
from datetime import date, datetime, timezone, timedelta
from zoneinfo import ZoneInfo
from uuid import uuid4
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

class HTTPException(Exception):
    def __init__(self, status_code, detail): self.status_code = status_code

source = Path(__file__).parents[1] / "app/meetings.py"
tree = ast.parse(source.read_text())
validator = next(n for n in tree.body if isinstance(n, ast.ClassDef)).body[-1]
validator.decorator_list = []
tree.body = [n for n in tree.body if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))] + [validator]
scope = dict(date=date, datetime=datetime, timezone=timezone, ZoneInfo=ZoneInfo, uuid4=uuid4, HTTPException=HTTPException)
exec(compile(tree, str(source), "exec"), scope)

class MeetingTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.db = SimpleNamespace(users=SimpleNamespace(count_documents=AsyncMock(return_value=1)), meetings=SimpleNamespace(insert_one=AsyncMock(), find_one=AsyncMock(), find_one_and_update=AsyncMock()))
        self.payload = SimpleNamespace(title="Reunión", date=date(2026, 1, 1), attendee_ids=["a"], revision=1)
    async def test_create_keeps_actor_and_attendees(self):
        result = await scope["save_meeting"](self.db, self.payload, "staff")
        self.assertEqual(result["attendee_ids"], ["a"])
        self.assertEqual(result["revision"], 1)
        self.assertEqual(self.db.meetings.insert_one.call_args.args[0]["created_by"], "staff")
    async def test_invalid_attendee_rejected(self):
        self.db.users.count_documents.return_value = 0
        with self.assertRaises(HTTPException) as error: await scope["save_meeting"](self.db, self.payload, "staff")
        self.assertEqual(error.exception.status_code, 422)
        self.db.meetings.insert_one.assert_not_awaited()
    async def test_edit_preserves_history_and_checks_revision(self):
        old = {"_id":"m", "title":"Antes", "date":"2026-01-01", "attendee_ids":[], "revision":1, "history":[]}
        self.db.meetings.find_one.return_value = old
        self.db.meetings.find_one_and_update.return_value = {**old, "title":"Después", "revision":2}
        result = await scope["save_meeting"](self.db, self.payload, "staff", "m")
        query, update = self.db.meetings.find_one_and_update.call_args.args
        self.assertEqual(query, {"_id":"m", "revision":1})
        self.assertEqual(update["$push"]["history"]["title"], "Antes")
        self.assertEqual(result["revision"], 2)
    async def test_concurrent_edit_rejected(self):
        self.db.meetings.find_one.return_value = {"_id":"m", "revision":2}
        self.db.meetings.find_one_and_update.return_value = None
        with self.assertRaises(HTTPException) as error: await scope["save_meeting"](self.db, self.payload, "staff", "m")
        self.assertEqual(error.exception.status_code, 409)
    def test_validate_duplicates_and_title(self):
        self.payload.attendee_ids = ["a", "a"]
        self.payload.title = "  Reunión  "
        scope["validate_meeting"](self.payload)
        self.assertEqual(self.payload.attendee_ids, ["a"])
        self.assertEqual(self.payload.title, "Reunión")
    def test_future_or_blank_rejected(self):
        self.payload.date = datetime.now(ZoneInfo("America/Argentina/Salta")).date() + timedelta(days=1)
        with self.assertRaises(ValueError): scope["validate_meeting"](self.payload)
        self.payload.date = date(2026,1,1); self.payload.title = " "
        with self.assertRaises(ValueError): scope["validate_meeting"](self.payload)
    def test_routes_use_staff_dependency(self):
        main = ast.parse((source.parent / "main.py").read_text())
        for name in ["get_meetings", "add_meeting", "edit_meeting"]:
            fn = next(n for n in main.body if isinstance(n, ast.AsyncFunctionDef) and n.name == name)
            self.assertIn("Depends(require_establishment_list_access)", ast.unparse(fn.args))
        fn = next(n for n in main.body if isinstance(n, ast.FunctionDef) and n.name == "require_establishment_list_access")
        fn.args.defaults = []; fn.args.args[0].annotation = None; fn.returns = None
        roles = SimpleNamespace(ADMIN="admin", TOURISM="tourism")
        env = {"HTTPException": lambda **kwargs: HTTPException(kwargs["status_code"], kwargs["detail"]), "UserRole":roles}
        exec(compile(ast.Module(body=[fn], type_ignores=[]), "roles", "exec"), env)
        for role in ["admin", "tourism"]: env["require_establishment_list_access"](SimpleNamespace(role=role))
        for role in ["establishment", "marketing"]:
            with self.assertRaises(HTTPException): env["require_establishment_list_access"](SimpleNamespace(role=role))

if __name__ == "__main__": unittest.main()
