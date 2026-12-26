import type { Translate } from "../translate";

/** What a student needs to know before choosing a service. Facts were checked on the date the API reports. */
export type Step = { title: string; text: string; link?: { label: string; href: string } };
export type ProviderGuide = {
  id: string; name: string; company: string; summary: string;
  /** Whether the service officially supports mainland China. */
  mainland: boolean;
  /** Short label for the list, or null when there is no known free quota. */
  free: string | null;
  steps: Step[]; notes: string[];
};

const SEPARATE = "聊天网页的会员和 API 分开计费，买了会员通常也要另外充值。";
const REGION = "官方支持地区不包括中国大陆和香港。请先确认你所在的地区可以使用。";

export const PROVIDERS: ProviderGuide[] = [
  {
    id: "qwen", name: "千问", company: "阿里云百炼", mainland: true, free: "部分模型有免费额度",
    summary: "中文说明完整，支持支付宝。qwen3.8-flash 有新人免费额度，适合第一次使用。",
    steps: [
      { title: "注册并实名", text: "登录阿里云，开通“百炼”，按提示完成实名认证。", link: { label: "打开百炼控制台", href: "https://bailian.console.aliyun.com/" } },
      { title: "先防止意外扣费", text: "在控制台的“免费额度”页面，给 qwen3.8-flash 打开“免费额度用完即停”。它有 100 万 Token 新人额度，90 天内有效，以控制台显示为准。", link: { label: "查看免费额度规则", href: "https://help.aliyun.com/zh/model-studio/new-free-quota" } },
      { title: "需要时再充值", text: "免费额度够用就不必充值。用完后，或者想用 qwen3.7-plus，再给阿里云账户充值。", link: { label: "查看充值方法", href: "https://help.aliyun.com/zh/user-center/add-funds-1" } },
      { title: "创建密钥", text: "在北京地域的 API Key 页面点“创建 API Key”，权限选“全部”。完整密钥只显示一次，请马上复制。", link: { label: "打开 API Key 页面", href: "https://bailian.console.aliyun.com/cn-beijing/model/settings/api-key" } },
    ],
    notes: ["只支持北京地域创建的密钥，其他地域的不能用。", "qwen3.7-plus 没有免费额度，一用就会计费。"],
  },
  {
    id: "deepseek", name: "DeepSeek", company: "深度求索", mainland: true, free: null,
    summary: "价格低，账号和充值流程简单。先充值再使用，余额用完就停。",
    steps: [
      { title: "注册账号", text: "打开 DeepSeek 开放平台并登录。", link: { label: "打开开放平台", href: "https://platform.deepseek.com/" } },
      { title: "充值", text: "在充值页面选择金额并付款。只是试用的话，充最小的金额就够。", link: { label: "打开充值页面", href: "https://platform.deepseek.com/top_up" } },
      { title: "创建密钥", text: "在 API keys 页面新建一个密钥，并马上复制保存。", link: { label: "打开 API keys 页面", href: "https://platform.deepseek.com/api_keys" } },
    ],
    notes: ["这里按高峰时段的价格估算，其他时段是半价。"],
  },
  {
    id: "doubao", name: "豆包", company: "火山引擎方舟", mainland: true, free: "新账号有免费额度",
    summary: "字节跳动的模型。新账号有免费推理额度，各模型的数量以控制台显示为准。",
    steps: [
      { title: "注册账号", text: "注册并登录火山引擎。新账号可以先用免费额度，用完后需要实名认证。", link: { label: "打开火山引擎", href: "https://console.volcengine.com/" } },
      { title: "先防止意外扣费", text: "开通任何模型之前，先打开“安心体验模式”。额度快用完时会停止服务，不会扣费。", link: { label: "查看安心体验模式", href: "https://ark.volcengine.com/region:cn-beijing/docs/free-tokens-only-mode" } },
      { title: "需要时再开通和充值", text: "免费额度用完后，完成实名认证，在“开通管理”里开通要用的模型，再给账户充值。", link: { label: "查看充值方法", href: "https://www.volcengine.com/docs/6269/100434" } },
      { title: "创建密钥", text: "在 API Key 页面点“创建 API Key”，并妥善保存。", link: { label: "打开 API Key 页面", href: "https://ark.volcengine.com/region:cn-beijing/apikey" } },
    ],
    notes: ["模型名称带有日期，更新后可能变化。如果提示找不到模型，请从控制台复制最新名称。"],
  },
  {
    id: "openai", name: "ChatGPT", company: "OpenAI", mainland: false, free: null,
    summary: "使用 OpenAI 的 API，需要预先充值，最低 5 美元。",
    steps: [
      { title: "注册平台账号", text: "登录 OpenAI 的 API 平台。它和 ChatGPT 网页是两个入口。", link: { label: "打开 API 平台", href: "https://platform.openai.com/" } },
      { title: "充值", text: "在 Billing 页面购买额度，最低 5 美元，通常一年内有效。不想自动扣款，请确认自动充值是关闭的。需要一张支持外币付款的银行卡。", link: { label: "打开 Billing 页面", href: "https://platform.openai.com/settings/organization/billing/overview" } },
      { title: "创建密钥", text: "在 API keys 页面新建密钥，并马上复制保存。", link: { label: "打开 API keys 页面", href: "https://platform.openai.com/api-keys" } },
    ],
    notes: [REGION, "ChatGPT Plus 和 API 分开计费。Pro 和 Business 会员可能有附赠的 API 额度，可以在 Billing 页面查看。"],
  },
  {
    id: "claude", name: "Claude", company: "Anthropic", mainland: false, free: null,
    summary: "使用 Anthropic 的 API，需要预先购买额度。",
    steps: [
      { title: "注册平台账号", text: "登录 Claude 开发者平台。它和 Claude 聊天网页是两个入口。", link: { label: "打开开发者平台", href: "https://platform.claude.com/" } },
      { title: "充值", text: "在 Billing 页面点“Buy credits”购买额度。额度一年内有效，不能退款。不想自动扣款，请不要打开自动充值。需要一张支持外币付款的银行卡。", link: { label: "打开 Billing 页面", href: "https://platform.claude.com/spending/billing" } },
      { title: "创建密钥", text: "在 API keys 页面新建密钥，并马上复制保存。", link: { label: "打开 API keys 页面", href: "https://platform.claude.com/keys/api-keys" } },
    ],
    notes: [REGION, SEPARATE, "Claude 会先思考再回答，思考也按输出计费，实际费用会比估算高。"],
  },
  {
    id: "gemini", name: "Gemini", company: "Google", mainland: false, free: "有免费档",
    summary: "不绑定银行卡也能用免费档，但有次数限制，而且内容会被用来改进 Google 的产品。",
    steps: [
      { title: "登录 Google AI Studio", text: "用 Google 账号登录，并接受服务条款。新账号默认是免费档。", link: { label: "打开 AI Studio", href: "https://aistudio.google.com/" } },
      { title: "创建密钥", text: "在 API Keys 页面创建并复制密钥。用免费档的话，到这里就可以了。", link: { label: "打开 API Keys 页面", href: "https://aistudio.google.com/apikey" } },
      { title: "需要时再充值", text: "想提高次数限制，或者不希望内容被用于改进产品，就在项目旁点“Set up billing”。最低预付 5 美元，12 个月内有效。需要一张支持外币付款的银行卡。", link: { label: "查看付费说明", href: "https://ai.google.dev/gemini-api/docs/billing" } },
    ],
    notes: [REGION, "用免费档时，不要上传不能公开的课件。", "Gemini 会先思考再回答，思考也按输出计费，付费时实际费用会比估算高。"],
  },
];

export const findProvider = (id: string) => PROVIDERS.find((item) => item.id === id);

export type ModelPrice = { id: string; note: string; input_price: number; output_price: number };
export type Catalogue = { checked_on: string; providers: Record<string, ModelPrice[]> };

/** About 3,000 tokens of question and passages in, about 700 tokens of answer out. */
export function questionCost(model: ModelPrice) {
  return (3000 * model.input_price + 700 * model.output_price) / 1_000_000;
}

export function yuan(value: number, t: Translate) {
  return t(value < 0.01 ? "不到 1 分钱" : "约 {fen} 分钱", { fen: (value * 100).toFixed(value < 0.1 ? 1 : 0).replace(/\.0$/, ""), yuan: value.toFixed(value < 0.1 ? 3 : 2) });
}
