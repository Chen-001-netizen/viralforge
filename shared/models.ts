/**
 * Model-provider catalog shared by the settings UI and the server.
 * Endpoint defaults are intentionally conservative; advanced users can
 * override the base URL and model in the connect form.
 */

export type ModelProviderId = "deepseek" | "openai" | "qwen" | "custom";

export interface ModelProviderPreset {
  id: ModelProviderId;
  label: string;
  /** Short one-line pitch shown in the provider picker. */
  description: string;
  baseUrl: string;
  model: string;
  keyPlaceholder: string;
  apiKeyUrl?: string;
  apiKeyLinkLabel?: string;
  /** Local public asset; falls back to a generic badge when omitted. */
  icon?: string;
  color: string;
  vision: boolean;
  custom?: boolean;
}

export const MODEL_PROVIDERS: Record<ModelProviderId, ModelProviderPreset> = {
  deepseek: {
    id: "deepseek",
    label: "DeepSeek",
    description: "粘贴 DeepSeek 开放平台的 API Key，使用 deepseek-chat",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
    keyPlaceholder: "sk-...",
    apiKeyUrl: "https://platform.deepseek.com/api_keys",
    apiKeyLinkLabel: "去 DeepSeek 开放平台复制 API Key",
    icon: "/provider-icons/deepseek.svg",
    color: "#4D6BFE",
    vision: false,
  },
  openai: {
    id: "openai",
    label: "OpenAI",
    description: "粘贴 OpenAI API Key，默认使用 gpt-4o-mini",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    keyPlaceholder: "sk-...",
    apiKeyUrl: "https://platform.openai.com/api-keys",
    apiKeyLinkLabel: "去 OpenAI 平台复制 API Key",
    color: "#10a37f",
    vision: true,
  },
  qwen: {
    id: "qwen",
    label: "通义千问",
    description: "阿里云百炼 OpenAI 兼容接口，默认使用 qwen-plus",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "qwen-plus",
    keyPlaceholder: "sk-...",
    apiKeyUrl: "https://bailian.console.aliyun.com/",
    apiKeyLinkLabel: "去阿里云百炼控制台复制 API Key",
    icon: "/provider-icons/qwen.svg",
    color: "#615CED",
    vision: false,
  },
  custom: {
    id: "custom",
    label: "其他 OpenAI 兼容接口",
    description: "自建网关、本地模型或其他兼容 /chat/completions 的服务",
    baseUrl: "",
    model: "",
    keyPlaceholder: "sk-...（如果服务不需要密钥，可填任意非空值）",
    color: "#8b7cff",
    vision: true,
    custom: true,
  },
};

export const MODEL_PROVIDER_ORDER: ModelProviderId[] = ["deepseek", "openai", "qwen", "custom"];

export interface ModelSettingsPublic {
  connected: boolean;
  providerId: ModelProviderId;
  label: string;
  model: string;
  baseUrl: string;
  vision: boolean;
  /** Masked key like sk-…a1b2; never the full secret. */
  keyHint?: string;
  /** true when connected from the in-app settings (data/settings.json). */
  fromSettings: boolean;
  /** Optional note for the UI (e.g. env-configured connection). */
  note?: string;
}

export interface ModelConnectInput {
  providerId: ModelProviderId;
  /** Leave empty only when editing the already-connected provider. */
  apiKey?: string;
  baseUrl?: string;
  model?: string;
}

export function inferProviderId(baseUrl: string, model = ""): ModelProviderId {
  const base = baseUrl.toLowerCase();
  if (base.includes("deepseek")) return "deepseek";
  if (base.includes("openai.com")) return "openai";
  if (base.includes("dashscope") || base.includes("aliyuncs")) return "qwen";
  if (/deepseek-(chat|reasoner)/i.test(model)) return "deepseek";
  return "custom";
}

export function providerSupportsVision(providerId: ModelProviderId, model = ""): boolean {
  if (providerId === "deepseek") return false;
  if (providerId === "openai") return true;
  if (providerId === "qwen") return /(?:^|[-/])(?:qvq|qwen.*vl|qwen.*omni)/i.test(model);
  // Custom gateways: try vision unless the model clearly looks text-only.
  return !/deepseek-(chat|reasoner)/i.test(model);
}

export function maskApiKey(key?: string): string | undefined {
  const value = String(key ?? "").trim();
  if (!value) return undefined;
  if (value.length <= 8) return "••••••";
  return `${value.slice(0, 3)}••••${value.slice(-4)}`;
}
