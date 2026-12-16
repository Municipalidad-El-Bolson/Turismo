"""Unit-test real auth functions without network/database or extra dependencies."""
import ast
import asyncio
import hashlib
import hmac
import re
import secrets
import unittest
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

class HTTPException(Exception):
    def __init__(self, status_code, detail):
        self.status_code = status_code

class Users:
    def __init__(self, rows): self.rows = rows
    async def find_one(self, query):
        return next((r for r in self.rows if all(r.get(k) == v for k,v in query.items())), None)
    def find(self, query):
        self.matches = [r for r in self.rows if r.get('role') == query['role'] and isinstance(r.get('habilitation_number'), str) and re.search(query['habilitation_number']['$regex'], r['habilitation_number'])]
        return self
    def limit(self, n): self.matches = self.matches[:n]; return self
    async def to_list(self, length): return self.matches[:length]

class LoginTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.db = SimpleNamespace(users=Users([]), login_attempts=SimpleNamespace(find_one_and_update=AsyncMock(return_value={'count':1,'expires_at':datetime.now(UTC)+timedelta(minutes=15)}), delete_one=AsyncMock(), update_one=AsyncMock()), auth_sessions=SimpleNamespace(insert_one=AsyncMock()))
        async def pool(fn, *args): return fn(*args)
        scope = dict(UTC=UTC, datetime=datetime, timedelta=timedelta, hashlib=hashlib, hmac=hmac, re=re, secrets=secrets, HTTPException=HTTPException, run_in_threadpool=pool, get_database=lambda:self.db)
        tree = ast.parse((Path(__file__).parents[1]/'app/auth.py').read_text())
        tree.body = [n for n in tree.body if isinstance(n,(ast.FunctionDef,ast.AsyncFunctionDef))]
        exec(compile(tree,'auth.py','exec'),scope)
        self.auth=scope['authenticate']; self.hash=scope['hash_password']
    def merchant(self, id='internal-1', number='0012/2026'):
        return {'_id':id,'role':'establishment','habilitation_number':number}
    async def denied(self, number):
        with self.assertRaises(HTTPException) as result: await self.auth(number,None,True)
        self.assertEqual(result.exception.status_code,401)
        self.db.auth_sessions.insert_one.assert_not_awaited()
    async def test_number_keeps_internal_history_key(self):
        self.db.users.rows=[self.merchant()]
        user,_=await self.auth('0012/2026',None,True)
        self.assertEqual(user['_id'],'internal-1')
        self.assertEqual(self.db.auth_sessions.insert_one.call_args.args[0]['user_id'],'internal-1')
    async def test_id_mode_accepts_old_id_with_duplicate_hc(self):
        self.db.users.rows=[self.merchant(id="123"), self.merchant(id="456")]
        user,_=await self.auth("123",None,True,by_id=True)
        self.assertEqual(user["_id"],"123")
    async def test_id_mode_accepts_missing_hc(self):
        self.db.users.rows=[self.merchant(id="123",number="")]
        user,_=await self.auth("123",None,True,by_id=True)
        self.assertEqual(user["_id"],"123")
    async def test_collision_resolved_by_explicit_mode(self):
        self.db.users.rows=[self.merchant(id="123",number="999"), self.merchant(id="456",number="123")]
        user,_=await self.auth("123",None,True,by_id=True)
        self.assertEqual(user["_id"],"123")
        user,_=await self.auth("123",None,True)
        self.assertEqual(user["_id"],"456")
    async def test_id_cannot_access_staff(self):
        self.db.users.rows=[dict(self.merchant(id="123"),role="admin")]
        with self.assertRaises(HTTPException): await self.auth("123",None,True,by_id=True)
    async def test_old_id_rejected_in_hc_mode(self):
        self.db.users.rows=[self.merchant(id='123')]; await self.denied('123')
    async def test_duplicate_rejected(self):
        self.db.users.rows=[self.merchant(),self.merchant('other')]; await self.denied('0012/2026')
    async def test_blank_rejected(self):
        self.db.users.rows=[self.merchant(number='')]; await self.denied(' ')
    async def test_regex_not_interpreted(self):
        self.db.users.rows=[self.merchant()]; await self.denied('.*')
    async def test_leading_zero_not_removed(self):
        self.db.users.rows=[self.merchant()]; await self.denied('12/2026')
    async def test_surrounding_whitespace(self):
        self.db.users.rows=[self.merchant(number=' 0012/2026 ')]; await self.auth('0012/2026',None,True)
    async def test_agency_cannot_use_merchant_login(self):
        self.db.users.rows=[dict(self.merchant(),role='admin')]; await self.denied('0012/2026')
    async def test_agency_password_preserved(self):
        self.db.users.rows=[{'_id':'staff','role':'admin','username':'staff','password_hash':self.hash('a-long-test-password')}]
        user,_=await self.auth('staff','a-long-test-password',False)
        self.assertEqual(user['_id'],'staff')
    async def test_rate_limit_preserved(self):
        self.db.login_attempts.find_one_and_update.return_value['count']=11
        with self.assertRaises(HTTPException) as result: await self.auth('0012/2026',None,True)
        self.assertEqual(result.exception.status_code,429)

if __name__ == '__main__': unittest.main()
