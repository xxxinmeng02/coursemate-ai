"""Chat model boundary: any OpenAI-compatible endpoint, JSON output, call telemetry."""
from contextvars import ContextVar
from dataclasses import dataclass, field
import json
import os
import re
import time
from typing import TypeVar

import httpx
from pydantic import BaseModel, ValidationError
from sqlalchemy.orm import Session

from app.i18n import t
from app.models.learning import LLMCall
from app.providers import PROVIDERS

T = TypeVar("T", bound=BaseModel)
MAX_OUTPUT_TOKENS = 8000


class LLMError(RuntimeError):
    """Safe to show to the user; never carries provider payloads or keys."""


class LLMNotConfiguredError(LLMError):
    """No chat model has been set up."""


class InvalidLLMSettingsError(LLMError):
    """The browser sent a service, model or key that cannot be used."""


@dataclass(frozen=True)
class LLMConfig:
    base_url: str
    api_key: str = field(repr=False)
    model: str
    input_price: float | None = None  # per million tokens, in yuan
    output_price: float | None = None
    # Sent when the service accepts them, dropped when it answers 400.
    optional: dict = field(default_factory=dict)
    token_field: str = "max_tokens"

    def cost(self, input_tokens: int, output_tokens: int) -> float | None:
        if self.input_price is None or self.output_price is None:
            return None
        return (input_tokens * self.input_price + output_tokens * self.output_price) / 1_000_000


_request_config: ContextVar[LLMConfig | None] = ContextVar("request_llm_config", default=None)


def use_request_config(provider: str | None, model: str | None, api_key: str | None) -> None:
    """Use the caller's own key for the rest of this request. It is never stored."""
    if not (provider or model or api_key):
        _request_config.set(None)
        return
    service = PROVIDERS.get(provider or "")
    if service is None:
        raise InvalidLLMSettingsError(t("不支持这个大模型服务，请在“连接大模型”页面重新选择"))
    if not re.fullmatch(r"[A-Za-z0-9_.:/-]{1,100}", model or ""):
        raise InvalidLLMSettingsError(t("模型名称不正确，请在“连接大模型”页面检查"))
    if not re.fullmatch(r"[\x21-\x7e]{8,500}", api_key or ""):
        raise InvalidLLMSettingsError(t("密钥格式不正确，请在“连接大模型”页面重新粘贴"))
    _request_config.set(LLMConfig(
        service.base_url, api_key, model, *service.price_in_cny(model),
        optional=service.optional, token_field=service.token_field))


def _server_config() -> LLMConfig | None:
    base_url, api_key, model = (
        os.getenv(name, "").strip() for name in ("LLM_BASE_URL", "LLM_API_KEY", "LLM_MODEL"))
    if not (base_url and api_key and model):
        return None
    try:
        prices = [float(value) if value else None for value in (
            os.getenv("LLM_INPUT_PRICE", "").strip(), os.getenv("LLM_OUTPUT_PRICE", "").strip())]
        extra = json.loads(os.getenv("LLM_EXTRA_BODY", "").strip() or "{}")
        if not isinstance(extra, dict):
            raise ValueError
    except ValueError:
        raise LLMError(t("模型配置有误：请检查 LLM_INPUT_PRICE、LLM_OUTPUT_PRICE 和 LLM_EXTRA_BODY")) from None
    return LLMConfig(base_url.rstrip("/"), api_key, model, *prices, optional={
        "temperature": 0.2, "response_format": {"type": "json_object"}, **extra})


def get_llm_config() -> LLMConfig | None:
    """The caller's own key first, then the optional server-wide one."""
    return _request_config.get() or _server_config()


@dataclass
class Completion:
    parsed: BaseModel
    model: str
    prompt_version: str
    input_tokens: int
    output_tokens: int
    latency_ms: int
    cost: float | None

    def telemetry(self) -> dict:
        return {"model": self.model, "prompt_version": self.prompt_version,
                "input_tokens": self.input_tokens, "output_tokens": self.output_tokens,
                "latency_ms": self.latency_ms, "cost": self.cost}


def _parse(text: str, schema: type[T]) -> T:
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.S).strip()
    fenced = re.fullmatch(r"```(?:json)?\s*(.*?)\s*```", text, flags=re.S)
    return schema.model_validate_json(fenced.group(1) if fenced else text)


PROBLEMS = {
    401: "模型服务不接受这个密钥，请检查是否复制完整、是否已失效",
    402: "模型账户余额不足，请到服务商的网站充值",
    403: "模型服务拒绝了请求。可能是密钥没有权限、免费额度已用完，或当前地区不能使用",
    404: "找不到这个模型。请检查模型名称，并确认账户已开通它",
    429: "请求太频繁，或者额度、余额已用完。请稍后重试，并到服务商的网站查看余额",
}


def _send(config: LLMConfig, body: dict) -> httpx.Response:
    return httpx.post(f"{config.base_url}/chat/completions", json=body, timeout=120.0,
                      headers={"Authorization": f"Bearer {config.api_key}"})


def _post(config: LLMConfig, messages: list[dict]) -> tuple[str, int, int]:
    body = {"model": config.model, "messages": messages, config.token_field: MAX_OUTPUT_TOKENS}
    try:
        response = _send(config, body | config.optional)
        if response.status_code in (400, 422) and config.optional:
            response = _send(config, body)  # This model may not accept every optional field.
    except httpx.TimeoutException:
        raise LLMError(t("模型响应超时，请稍后重试")) from None
    except (httpx.HTTPError, httpx.InvalidURL):
        raise LLMError(t("连不上模型服务。请检查网络，以及你所在的地区能否使用这个服务")) from None
    if response.status_code >= 400:
        raise LLMError(t(PROBLEMS.get(
            response.status_code, "模型服务返回错误（HTTP {status}），请检查密钥和模型名称，或稍后重试"), status=response.status_code))
    try:
        body = response.json()
        text = body["choices"][0]["message"]["content"] or ""
        usage = body.get("usage") or {}
        return text, int(usage.get("prompt_tokens") or 0), int(usage.get("completion_tokens") or 0)
    except (ValueError, KeyError, IndexError, TypeError):
        raise LLMError(t("模型服务返回了无法识别的内容")) from None


def complete(
    db: Session, *, feature: str, prompt_version: str, system: str, user: str,
    schema: type[T], course_id: int | None = None,
) -> Completion:
    """Ask for JSON matching ``schema``, repairing invalid output once.

    Every call commits one telemetry row, including failures, so callers must
    not hold unrelated uncommitted work in ``db``.
    """
    config = get_llm_config()
    if config is None:
        raise LLMNotConfiguredError(t("还没有连接大模型。请先在“连接大模型”页面填写你自己的密钥"))
    messages = [{"role": "system", "content": system}, {"role": "user", "content": user}]
    started = time.perf_counter()
    input_tokens = output_tokens = 0
    parsed, error = None, None
    try:
        for attempt in range(2):
            text, used_in, used_out = _post(config, messages)
            input_tokens += used_in
            output_tokens += used_out
            try:
                parsed = _parse(text, schema)
                break
            except ValidationError as exc:
                if attempt:
                    raise LLMError(t("模型输出的格式不正确，请重试")) from None
                problems = "; ".join(
                    f"{'.'.join(map(str, item['loc']))}: {item['msg']}" for item in exc.errors()[:5])
                messages += [{"role": "assistant", "content": text[:20000]},
                             {"role": "user", "content": f"Your JSON was invalid ({problems}). "
                                                         "Return only the corrected JSON object."}]
    except LLMError as exc:
        error = str(exc)
        raise
    finally:
        latency_ms = round((time.perf_counter() - started) * 1000)
        cost = config.cost(input_tokens, output_tokens)
        db.add(LLMCall(
            course_id=course_id, feature=feature, prompt_version=prompt_version, model=config.model,
            input_tokens=input_tokens, output_tokens=output_tokens, cost=cost,
            latency_ms=latency_ms, ok=parsed is not None, error=error and error[:200]))
        db.commit()
    return Completion(parsed, config.model, prompt_version, input_tokens, output_tokens, latency_ms, cost)


class _Ping(BaseModel):
    ok: bool


def test_connection(db: Session) -> Completion:
    """One tiny request that proves the key, the model and JSON output all work."""
    return complete(db, feature="connection_test", prompt_version="v1", schema=_Ping,
                    system="Reply with JSON only.", user='Return exactly this JSON object: {"ok": true}')
