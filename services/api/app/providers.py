"""Chat services a user can connect with their own key.

Base URLs live here, not in the request, so a caller cannot make this server
send requests to an address of their choosing. Prices are list prices per
million tokens, checked on CHECKED_ON; they only feed cost estimates.
"""
from dataclasses import dataclass, field

from app.i18n import t

CHECKED_ON = "2026-12-26"
CNY_PER_USD = 7.0  # Rough planning rate, so that every estimate is in one currency.


@dataclass(frozen=True)
class Model:
    id: str
    note: str
    input_price: float
    output_price: float


@dataclass(frozen=True)
class Provider:
    base_url: str
    currency: str
    models: tuple[Model, ...]
    token_field: str = "max_tokens"
    # Fields the service may reject; the caller drops them all if it does.
    optional: dict = field(default_factory=dict)

    def price_in_cny(self, model_id: str) -> tuple[float | None, float | None]:
        rate = CNY_PER_USD if self.currency == "USD" else 1.0
        for model in self.models:
            if model.id == model_id:
                return model.input_price * rate, model.output_price * rate
        return None, None


JSON = {"response_format": {"type": "json_object"}}

PROVIDERS: dict[str, Provider] = {
    "qwen": Provider(
        "https://dashscope.aliyuncs.com/compatible-mode/v1", "CNY",
        (Model("qwen3.8-flash", "便宜，适合先试用", 0.8, 2.7),
         Model("qwen3.7-plus", "效果和成本较均衡", 2, 8)),
        optional={**JSON, "temperature": 0.2, "enable_thinking": False}),
    "deepseek": Provider(
        # Peak prices: off-peak calls cost half.
        "https://api.deepseek.com", "USD",
        (Model("deepseek-flash", "便宜，适合日常问答", 0.3, 1.2),
         Model("deepseek-v4-pro", "能力更强，价格更高", 1.32, 3.96)),
        optional={**JSON, "temperature": 0.2, "thinking": {"type": "disabled"}}),
    "doubao": Provider(
        "https://ark.cn-beijing.volces.com/api/v3", "CNY",
        (Model("doubao-seed-2-1-lite-260915", "便宜，适合先试用", 0.8, 2.7),
         Model("doubao-seed-2-1-pro-260915", "能力更强，价格更高", 6, 30)),
        optional={"temperature": 0.2, "thinking": {"type": "disabled"}}),
    "openai": Provider(
        "https://api.openai.com/v1", "USD",
        (Model("gpt-6-luna", "便宜，适合先试用", 0.1, 0.5),
         Model("gpt-6.1-terra", "能力更强，价格更高", 1, 5)),
        token_field="max_completion_tokens",
        optional={**JSON, "reasoning_effort": "none"}),
    "claude": Provider(
        # The compatible endpoint rejects json_object and low temperatures.
        "https://api.anthropic.com/v1", "USD",
        (Model("claude-haiku-5-5", "便宜，适合先试用", 0.1, 0.5),
         Model("claude-sonnet-5-6", "能力更强，价格更高", 2, 10))),
    "gemini": Provider(
        # gemini-3.8-flash uses the price that applies from 2027-01-01.
        "https://generativelanguage.googleapis.com/v1beta/openai", "USD",
        (Model("gemini-3.5-flash-lite", "便宜，适合先试用", 0.3, 2.5),
         Model("gemini-3.8-flash", "能力更强，价格更高", 1.5, 7.5)),
        optional={**JSON, "reasoning_effort": "low"}),
}


def describe() -> dict:
    return {"checked_on": CHECKED_ON, "providers": {
        key: [{"id": model.id, "note": t(model.note),
               "input_price": provider.price_in_cny(model.id)[0],
               "output_price": provider.price_in_cny(model.id)[1]} for model in provider.models]
        for key, provider in PROVIDERS.items()}}
