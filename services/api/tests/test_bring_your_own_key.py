"""Each caller pays with their own key, which must not leak, persist or be shared."""
import json

import httpx
import pytest
from fastapi.testclient import TestClient

from app import evaluation, llm
from app.database import get_db, get_session_factory
from app.main import app
from app.models.learning import LLMCall
from app.providers import PROVIDERS

KEY = "sk-user-key-do-not-log"


def headers(provider="qwen", model="qwen3.8-flash", key=KEY):
    return {"X-LLM-Provider": provider, "X-LLM-Model": model, "X-LLM-Key": key}


@pytest.fixture()
def client(sqlite_factory, monkeypatch, sign_in):
    for name in ("LLM_BASE_URL", "LLM_API_KEY", "LLM_MODEL", "LLM_INPUT_PRICE", "LLM_OUTPUT_PRICE", "LLM_EXTRA_BODY"):
        monkeypatch.delenv(name, raising=False)

    def session():
        with sqlite_factory() as db:
            yield db

    app.dependency_overrides[get_db] = session
    app.dependency_overrides[get_session_factory] = lambda: sqlite_factory
    yield sign_in(TestClient(app))
    app.dependency_overrides.clear()


@pytest.fixture()
def service(monkeypatch):
    """A fake chat service: queue status codes, inspect the requests."""
    statuses, requests = [], []

    def handle(request):
        requests.append(request)
        status = statuses.pop(0) if statuses else 200
        if status != 200:
            return httpx.Response(status, json={"error": f"provider detail {KEY}"})
        return httpx.Response(200, json={"choices": [{"message": {"content": '```json\n{"ok": true}\n```'}}],
                                         "usage": {"prompt_tokens": 1_000_000, "completion_tokens": 0}})

    monkeypatch.setattr(llm.httpx, "post", httpx.Client(transport=httpx.MockTransport(handle)).post)
    return type("Service", (), {"statuses": statuses, "requests": requests})


@pytest.mark.parametrize("name", PROVIDERS)
def test_every_service_gets_the_callers_key_at_its_own_address(client, service, name):
    provider = PROVIDERS[name]
    model = provider.models[0].id
    response = client.post("/llm/test", headers=headers(name, model))
    assert response.status_code == 200 and response.json()["model"] == model
    request = service.requests[0]
    assert str(request.url) == f"{provider.base_url}/chat/completions"
    assert request.headers["authorization"] == f"Bearer {KEY}"
    body = json.loads(request.content)
    assert body["model"] == model and body[provider.token_field] > 0
    if name == "claude":  # Its compatible endpoint answers 400 to these.
        assert "response_format" not in body and "temperature" not in body
    if name == "openai":
        assert "max_tokens" not in body and "temperature" not in body


def test_the_key_is_used_for_one_request_only(client, service):
    assert client.get("/status", headers=headers()).json()["llm"] == "qwen3.8-flash"
    assert client.get("/status").json()["llm"] is None
    assert client.post("/llm/test").status_code == 409
    assert service.requests == []


def test_the_callers_key_wins_over_the_server_key(client, service, monkeypatch):
    monkeypatch.setenv("LLM_BASE_URL", "https://server.example/v1")
    monkeypatch.setenv("LLM_API_KEY", "server-key")
    monkeypatch.setenv("LLM_MODEL", "server-model")
    client.post("/llm/test", headers=headers())
    client.post("/llm/test")
    assert [r.headers["authorization"] for r in service.requests] == [f"Bearer {KEY}", "Bearer server-key"]


def test_calls_are_recorded_without_the_key(client, service, sqlite_factory, caplog):
    client.post("/llm/test", headers=headers())
    with sqlite_factory() as db:
        call = db.query(LLMCall).one()
        assert call.feature == "connection_test" and call.cost == pytest.approx(0.8)
        assert all(KEY not in str(getattr(call, c.name)) for c in LLMCall.__table__.columns)
    assert KEY not in caplog.text
    llm.use_request_config("qwen", "qwen3.8-flash", KEY)
    try:
        assert KEY not in repr(llm.get_llm_config())
    finally:
        llm.use_request_config(None, None, None)


def test_a_model_without_a_known_price_has_an_unknown_cost(client, service, sqlite_factory):
    assert client.post("/llm/test", headers=headers(model="qwen-future")).status_code == 200
    with sqlite_factory() as db:
        assert db.query(LLMCall).one().cost is None


def test_optional_fields_are_dropped_when_the_model_rejects_them(client, service):
    service.statuses.append(400)
    assert client.post("/llm/test", headers=headers()).status_code == 200
    first, second = (json.loads(r.content) for r in service.requests)
    assert "enable_thinking" in first and set(second) == {"model", "messages", "max_tokens"}


@pytest.mark.parametrize("status,hint", [(401, "密钥"), (402, "充值"), (403, "免费额度"), (404, "模型名称"), (429, "余额")])
def test_failures_say_what_to_do_and_hide_provider_details(client, service, status, hint):
    service.statuses.extend([status, status])
    response = client.post("/llm/test", headers=headers())
    assert response.status_code == 502 and hint in response.json()["detail"]
    assert KEY not in response.text and len(service.requests) == 1


@pytest.mark.parametrize("bad", [
    headers(provider="http://169.254.169.254"), headers(model="a b"), headers(key="short"),
    headers(key="has a space inside"), {"X-LLM-Key": KEY},
])
def test_unusable_settings_are_refused_before_any_call(client, service, bad):
    assert client.post("/llm/test", headers=bad).status_code == 400
    assert service.requests == []


def test_an_evaluation_keeps_the_callers_key_in_the_background(client, monkeypatch):
    course = client.post("/demo-course").json()["id"]
    seen = []
    monkeypatch.setattr(evaluation, "execute_run", lambda factory, run_id: seen.append(llm.get_llm_config()))
    payload = {"course_id": course, "config": {"strategy": "keyword", "generate": True}}
    assert client.post("/admin/evals", json=payload).status_code == 409
    response = client.post("/admin/evals", json=payload, headers=headers())
    assert response.status_code == 202 and KEY not in response.text
    assert [config.api_key for config in seen] == [KEY]


def test_the_catalogue_lists_prices_in_one_currency(client):
    data = client.get("/llm/providers").json()
    assert set(data["providers"]) == set(PROVIDERS)
    assert all(m["output_price"] > 0 for models in data["providers"].values() for m in models)
    assert data["providers"]["openai"][0]["input_price"] == pytest.approx(0.7)
