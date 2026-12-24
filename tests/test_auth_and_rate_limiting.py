"""Comprehensive test suite for JWT Authentication, Middleware, and Rate Limiting."""
import os
from unittest.mock import patch
import pytest
from fastapi.testclient import TestClient

from api.main import app
from persistence.repository import InMemoryUserRepository, get_default_repository, get_default_user_repository
from services.security import create_access_token, hash_password, verify_password


@pytest.fixture(autouse=True)
def setup_memory_store(monkeypatch):
    monkeypatch.setenv("MINDMORPH_STORE", "memory")
    monkeypatch.setenv("JWT_SECRET_KEY", "test-secret-key-for-testing-12345")
    # Reset in-memory repos
    user_repo = get_default_user_repository()
    if isinstance(user_repo, InMemoryUserRepository):
        user_repo._by_id.clear()
        user_repo._by_email.clear()
    session_repo = get_default_repository()
    if hasattr(session_repo, "_store"):
        session_repo._store.clear()


def test_password_hashing_and_verification():
    raw = "MySecurePassword123!"
    hashed = hash_password(raw)
    assert hashed != raw
    assert verify_password(raw, hashed)
    assert not verify_password("WrongPassword", hashed)


def test_jwt_token_creation_and_decoding():
    token = create_access_token("usr_123", "test@mindmorph.ai")
    assert isinstance(token, str)
    from services.security import decode_access_token
    claims = decode_access_token(token)
    assert claims is not None
    assert claims["sub"] == "usr_123"
    assert claims["email"] == "test@mindmorph.ai"


def test_auth_registration_and_login_flow():
    client = TestClient(app)

    # 1. Register new user
    reg_resp = client.post(
        "/auth/register",
        json={"email": "alice@example.com", "password": "supersecretpassword", "full_name": "Alice Wonderland"},
    )
    assert reg_resp.status_code == 201
    data = reg_resp.json()
    assert data["email"] == "alice@example.com"
    token = data["access_token"]
    user_id = data["user_id"]

    # 2. Duplicate registration rejected
    dup_resp = client.post(
        "/auth/register",
        json={"email": "alice@example.com", "password": "supersecretpassword"},
    )
    assert dup_resp.status_code == 400

    # 3. Login with correct password
    login_resp = client.post(
        "/auth/login",
        json={"email": "alice@example.com", "password": "supersecretpassword"},
    )
    assert login_resp.status_code == 200
    assert "access_token" in login_resp.json()

    # 4. Login with invalid password
    bad_login = client.post(
        "/auth/login",
        json={"email": "alice@example.com", "password": "wrongpassword123"},
    )
    assert bad_login.status_code == 401

    # 5. Access /auth/me with Bearer token
    me_resp = client.get("/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me_resp.status_code == 200
    me_data = me_resp.json()
    assert me_data["id"] == user_id
    assert me_data["email"] == "alice@example.com"


def test_middleware_blocks_unauthenticated_protected_routes():
    client = TestClient(app)

    # Health check is public
    health = client.get("/health")
    assert health.status_code == 200

    # Protected sessions route without token -> 401
    resp = client.get("/sessions/usr_random")
    assert resp.status_code == 401
    assert "detail" in resp.json()

    # Protected sessions route with garbage token -> 401
    resp_bad = client.get("/sessions/usr_random", headers={"Authorization": "Bearer invalid.token.payload"})
    assert resp_bad.status_code == 401


def test_multi_tenant_isolation_returns_403():
    client = TestClient(app)

    # Register User A
    resp_a = client.post(
        "/auth/register",
        json={"email": "userA@example.com", "password": "password1234"},
    )
    token_a = resp_a.json()["access_token"]
    user_a = resp_a.json()["user_id"]

    # Register User B
    resp_b = client.post(
        "/auth/register",
        json={"email": "userB@example.com", "password": "password1234"},
    )
    token_b = resp_b.json()["access_token"]
    user_b = resp_b.json()["user_id"]

    # User B attempts to list User A's sessions -> 403 Forbidden
    cross_list = client.get(f"/sessions/{user_a}", headers={"Authorization": f"Bearer {token_b}"})
    assert cross_list.status_code == 403
    assert "Forbidden" in cross_list.json()["detail"]


def test_rate_limiting_enforced():
    client = TestClient(app)
    reg = client.post(
        "/auth/register",
        json={"email": "ratelimit@example.com", "password": "password1234"},
    )
    token = reg.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    user_id = reg.json()["user_id"]

    with patch("persistence.neo4j_graph.write_session_progress"):
        # Test rate limiting on /sessions/{user_id}/assessment which has a 15/minute limit
        # Or test hitting 429 when threshold exceeded
        responses = []
        for _ in range(35):
            r = client.post(
                f"/sessions/{user_id}/session123/lessons/node_test",
                headers=headers,
            )
            responses.append(r.status_code)

        assert 429 in responses


def test_public_probes_and_admin_funnel_middleware_routing(monkeypatch):
    """Unauthenticated k8s/Docker probes and token-gated admin funnel must bypass JWT middleware,
    while /capabilities and path-confusion probes remain JWT-enforced."""
    from persistence import db

    client = TestClient(app)

    # /health and /ready work with NO Authorization header
    assert client.get("/health").status_code == 200
    assert client.get("/ready").status_code == 200

    monkeypatch.setenv("MINDMORPH_STORE", "postgres")
    monkeypatch.setattr(db, "check_ready", lambda: (_ for _ in ()).throw(RuntimeError("db down")))
    assert client.get("/ready").status_code == 503  # NOT 401
    monkeypatch.setenv("MINDMORPH_STORE", "memory")

    # /admin/funnel works with X-Admin-Token and no JWT; missing/wrong token returns 403/503 (NOT 401)
    monkeypatch.delenv("MINDMORPH_ADMIN_TOKEN", raising=False)
    assert client.get("/admin/funnel").status_code == 503
    monkeypatch.setenv("MINDMORPH_ADMIN_TOKEN", "ops-secret-token")
    assert client.get("/admin/funnel").status_code == 403
    assert client.get("/admin/funnel", headers={"X-Admin-Token": "wrong"}).status_code == 403
    ok_funnel = client.get("/admin/funnel", headers={"X-Admin-Token": "ops-secret-token"})
    assert ok_funnel.status_code == 200
    assert "total_sessions" in ok_funnel.json()

    # /capabilities stays authenticated
    assert client.get("/capabilities").status_code == 401
    token = create_access_token("usr_cap", "cap@example.com")
    assert client.get("/capabilities", headers={"Authorization": f"Bearer {token}"}).status_code == 200

    # Path confusion must never bypass JWT middleware
    assert client.get("/ready/../sessions/usr_random").status_code == 401
    assert client.get("/healthz").status_code == 401


def test_jwt_secret_key_dynamic_and_production_guard(monkeypatch):
    from datetime import timedelta
    import jwt as pyjwt
    from services.security import (
        decode_access_token,
        get_jwt_secret_key,
        hash_password,
        verify_password,
    )

    # Unset secret in dev/test uses ephemeral secret (never the old static hardcoded literal)
    monkeypatch.delenv("JWT_SECRET_KEY", raising=False)
    monkeypatch.delenv("MINDMORPH_ENV", raising=False)
    monkeypatch.delenv("MINDMORPH_REQUIRE_JWT_SECRET", raising=False)
    dev_key = get_jwt_secret_key()
    assert dev_key and dev_key != "mindmorph-dev-secret-key-change-in-prod-1234567890"
    tok = create_access_token("u1", "u1@example.com")
    assert decode_access_token(tok)["sub"] == "u1"

    # Changing JWT_SECRET_KEY takes effect dynamically (not cached at import time)
    monkeypatch.setenv("JWT_SECRET_KEY", "another-secret-key-at-least-32-bytes!!")
    assert decode_access_token(tok) is None
    tok2 = create_access_token("u1", "u1@example.com")
    assert decode_access_token(tok2)["sub"] == "u1"

    # Expired, blank, missing-exp, and alg=none tokens are rejected
    expired = create_access_token("u1", "u1@example.com", expires_delta=timedelta(seconds=-5))
    assert decode_access_token(expired) is None
    assert decode_access_token("") is None
    assert decode_access_token("   ") is None
    no_exp = pyjwt.encode({"sub": "u1"}, "another-secret-key-at-least-32-bytes!!", algorithm="HS256")
    assert decode_access_token(no_exp) is None
    alg_none = pyjwt.encode({"sub": "u1", "exp": 9999999999}, None, algorithm="none")
    assert decode_access_token(alg_none) is None

    # Production requires strong non-default secret
    monkeypatch.setenv("MINDMORPH_ENV", "production")
    monkeypatch.delenv("JWT_SECRET_KEY", raising=False)
    with pytest.raises(RuntimeError):
        get_jwt_secret_key()
    monkeypatch.setenv("JWT_SECRET_KEY", "mindmorph-dev-secret-key-change-in-prod-1234567890")
    with pytest.raises(RuntimeError):
        get_jwt_secret_key()
    monkeypatch.setenv("JWT_SECRET_KEY", "too-short")
    with pytest.raises(RuntimeError):
        get_jwt_secret_key()
    monkeypatch.setenv("JWT_SECRET_KEY", "prod-secret-key-that-is-over-32-bytes-long!")
    assert get_jwt_secret_key() == "prod-secret-key-that-is-over-32-bytes-long!"

    # Password validation guards
    with pytest.raises(ValueError):
        hash_password("")
    with pytest.raises(ValueError):
        hash_password("        ")
    with pytest.raises(ValueError):
        hash_password("x" * 73)
    hashed = hash_password("validPassword123")
    assert verify_password("", hashed) is False
    assert verify_password("   ", hashed) is False
    assert verify_password("validPassword123", "not-a-bcrypt-hash") is False


def test_auth_input_validation_and_error_handling(monkeypatch):
    from sqlalchemy.exc import OperationalError

    client = TestClient(app)

    # Blank/whitespace emails and passwords rejected cleanly with 422
    assert client.post("/auth/register", json={"email": "   ", "password": "password123"}).status_code == 422
    assert client.post("/auth/register", json={"email": "a@example.com", "password": "        "}).status_code == 422
    assert client.post("/auth/register", json={"email": "a@example.com", "password": "a" * 73}).status_code == 422
    assert client.post("/auth/login", json={"email": "   ", "password": "password123"}).status_code == 422
    assert client.post("/auth/login", json={"email": "a@example.com", "password": ""}).status_code == 422
    assert client.post("/auth/login", json={"email": "a@example.com", "password": "   "}).status_code == 422

    # Whitespace & mixed-case emails normalize consistently
    reg = client.post(
        "/auth/register",
        json={"email": "  Alice.Dev@Example.COM ", "password": "password123", "full_name": "  Alice  "},
    )
    assert reg.status_code == 201
    assert reg.json()["email"] == "alice.dev@example.com"

    dup = client.post("/auth/register", json={"email": "alice.dev@example.com", "password": "password123"})
    assert dup.status_code == 400

    login = client.post("/auth/login", json={"email": "  ALICE.DEV@EXAMPLE.COM  ", "password": "password123"})
    assert login.status_code == 200

    # Concurrent duplicate ValueError/IntegrityError -> 400; DB failure -> safe 503
    class _RaceRepo:
        def get_by_email(self, email):
            return None

        def create(self, **kwargs):
            raise ValueError("duplicate")

    monkeypatch.setattr("api.auth_routes.get_default_user_repository", lambda: _RaceRepo())
    race = client.post("/auth/register", json={"email": "race@example.com", "password": "password123"})
    assert race.status_code == 400

    class _BrokenRepo:
        def get_by_email(self, email):
            raise OperationalError("SELECT 1", {}, Exception("db secret password"))

    monkeypatch.setattr("api.auth_routes.get_default_user_repository", lambda: _BrokenRepo())
    down = client.post("/auth/login", json={"email": "race@example.com", "password": "password123"})
    assert down.status_code == 503
    assert "db secret" not in down.text


@pytest.mark.parametrize("method,path_tpl,body,limit", [
    ("POST", "/sessions/{uid}/s1/lessons/n1/practice", {"request_id": "req1"}, 10),
    ("POST", "/sessions/{uid}/s1/run?node_id=n1", {"solution": "print(1)", "run_id": "r1"}, 30),
    ("POST", "/exercises/{uid}/ex1/run", {"solution": "print(1)", "run_id": "r1"}, 30),
    ("POST", "/exercises/{uid}/ex1/grade", {"solution": "print(1)"}, 15),
])
def test_rate_limits_on_heavy_endpoints_and_headers(method, path_tpl, body, limit):
    from api.limiter import limiter

    limiter.reset()
    client = TestClient(app)
    uid = f"usr_rl_{limit}"
    token = create_access_token(uid, f"{uid}@example.com")
    headers = {"Authorization": f"Bearer {token}"}
    path = path_tpl.format(uid=uid)

    # Normal 200 response emits X-RateLimit-* headers
    list_resp = client.get(f"/sessions/{uid}", headers=headers)
    assert list_resp.status_code == 200
    assert "X-RateLimit-Limit" in list_resp.headers
    assert "X-RateLimit-Remaining" in list_resp.headers
    assert "X-RateLimit-Reset" in list_resp.headers

    # Exceeding the per-route limit returns 429 with detail + Retry-After header
    statuses = []
    last_resp = None
    for i in range(limit + 2):
        last_resp = client.request(method, path, json=body, headers=headers)
        statuses.append(last_resp.status_code)

    assert all(s != 429 for s in statuses[:limit])
    assert statuses[limit] == 429
    assert "Retry-After" in last_resp.headers
    assert int(last_resp.headers["Retry-After"]) >= 1
    assert "detail" in last_resp.json()

    # /health and /ready are exempt from rate limits
    for _ in range(105):
        assert client.get("/health").status_code == 200
        assert client.get("/ready").status_code == 200
