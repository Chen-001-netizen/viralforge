import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import { config } from "./config.ts";
import { HttpError } from "./store.ts";
import { shortError } from "./utils.ts";
import {
  MODEL_PROVIDERS,
  inferProviderId,
  maskApiKey,
  providerSupportsVision,
  type ModelConnectInput,
  type ModelProviderId,
  type ModelSettingsPublic,
} from "../shared/models.ts";

interface LlmRuntime {
  baseUrl: string;
  apiKey: string;
  model: string;
  enabled: boolean;
  providerId?: string;
  label?: string;
  vision?: boolean;
}

interface SavedModelSettings {
  providerId: ModelProviderId;
  label: string;
  baseUrl: string;
  model: string;
  apiKey: string;
  vision: boolean;
  updatedAt: string;
}

const DEFAULT_PROVIDER: ModelProviderId = "deepseek";
const settingsPath = path.join(config.dataDir, "settings.json");
const baseline = structuredClone(config.providers) as unknown as { llm: LlmRuntime };
let saved: SavedModelSettings | null = null;

function llmRuntime(): LlmRuntime {
  return (config.providers as unknown as { llm: LlmRuntime }).llm;
}

function isProviderId(value: unknown): value is ModelProviderId {
  return typeof value === "string" && value in MODEL_PROVIDERS;
}

/** Load data/settings.json (if any) and apply it to the runtime provider config. */
export function initModelSettings(): void {
  try {
    if (!fsSync.existsSync(settingsPath)) return;
    const file = JSON.parse(fsSync.readFileSync(settingsPath, "utf8")) as { model?: Partial<SavedModelSettings> } | Partial<SavedModelSettings>;
    const raw = ((file as any)?.model && typeof (file as any).model === "object" ? (file as any).model : file) as Partial<SavedModelSettings>;
    if (!isProviderId(raw.providerId) || typeof raw.baseUrl !== "string" || typeof raw.model !== "string" || typeof raw.apiKey !== "string") {
      return;
    }
    if (!raw.apiKey.trim() || !raw.baseUrl.trim() || !raw.model.trim()) return;
    const providerId = raw.providerId;
    const preset = MODEL_PROVIDERS[providerId];
    const next: SavedModelSettings = {
      providerId,
      label: typeof raw.label === "string" && raw.label.trim() ? raw.label.trim() : preset.label,
      baseUrl: raw.baseUrl.trim().replace(/\/+$/, ""),
      model: raw.model.trim(),
      apiKey: raw.apiKey.trim(),
      vision: providerSupportsVision(providerId, raw.model.trim()),
      updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : new Date().toISOString(),
    };
    saved = next;
    applySaved(next);
  } catch (err) {
    console.warn(`[settings] 读取模型设置失败，将使用 .env / 本地模式：${shortError(err, 160)}`);
  }
}

function applySaved(value: SavedModelSettings): void {
  const llm = llmRuntime();
  llm.baseUrl = value.baseUrl;
  llm.apiKey = value.apiKey;
  llm.model = value.model;
  llm.enabled = true;
  llm.providerId = value.providerId;
  llm.label = value.label;
  llm.vision = value.vision;
}

function restoreBaselineLlm(): void {
  const llm = llmRuntime() as LlmRuntime & Record<string, unknown>;
  const base = baseline.llm;
  llm.baseUrl = base.baseUrl;
  llm.apiKey = base.apiKey;
  llm.model = base.model;
  llm.enabled = base.enabled;
  delete llm.providerId;
  delete llm.label;
  delete llm.vision;
}

async function persistSaved(value: SavedModelSettings): Promise<void> {
  const dir = path.dirname(settingsPath);
  await fs.mkdir(dir, { recursive: true });
  const tmp = `${settingsPath}.${process.pid}.${Date.now()}.tmp`;
  const body = JSON.stringify({ schema: "viralforge.settings/0.1", model: value }, null, 2);
  await fs.writeFile(tmp, body, { encoding: "utf8", mode: 0o600 });
  await fs.rename(tmp, settingsPath).catch(async () => {
    await fs.rm(tmp, { force: true });
    await fs.writeFile(settingsPath, body, { encoding: "utf8", mode: 0o600 });
  });
  if (process.platform !== "win32") await fs.chmod(settingsPath, 0o600).catch(() => undefined);
}

export function getModelSettingsPublic(): ModelSettingsPublic {
  if (saved) {
    return {
      connected: true,
      providerId: saved.providerId,
      label: saved.label,
      model: saved.model,
      baseUrl: saved.baseUrl,
      vision: saved.vision,
      keyHint: maskApiKey(saved.apiKey),
      fromSettings: true,
    };
  }
  const llm = llmRuntime();
  if (llm.enabled && llm.apiKey) {
    const providerId = isProviderId(llm.providerId) ? llm.providerId : inferProviderId(llm.baseUrl, llm.model);
    return {
      connected: true,
      providerId,
      label: llm.label || MODEL_PROVIDERS[providerId].label,
      model: llm.model,
      baseUrl: llm.baseUrl,
      vision: typeof llm.vision === "boolean" ? llm.vision : providerSupportsVision(providerId, llm.model),
      keyHint: maskApiKey(llm.apiKey),
      fromSettings: false,
      note: "当前连接来自 .env / 环境变量",
    };
  }
  const preset = MODEL_PROVIDERS[DEFAULT_PROVIDER];
  return {
    connected: false,
    providerId: DEFAULT_PROVIDER,
    label: preset.label,
    model: preset.model,
    baseUrl: preset.baseUrl,
    vision: preset.vision,
    fromSettings: false,
  };
}

function authHeaders(apiKey: string): Record<string, string> {
  return {
    authorization: `Bearer ${apiKey}`,
    "content-type": "application/json",
    accept: "application/json",
    "user-agent": "ViralForge/0.4.1 (+model-connect)",
  };
}

function snippet(text: string, max = 220): string {
  const clean = text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

function networkError(baseUrl: string, err: unknown): string {
  const e = err as any;
  if (e?.name === "TimeoutError" || e?.name === "AbortError") return "连接测试超时，请检查网络或接口地址";
  const code = e?.cause?.code ?? e?.code;
  if (code === "ENOTFOUND") return "接口域名无法解析，请检查接口地址";
  if (code === "ECONNREFUSED") return "接口拒绝连接，请检查接口地址或服务是否已启动";
  if (code === "ECONNRESET" || code === "ETIMEDOUT") return `网络连接被重置或超时（${code}）`;
  try {
    return `无法连接到 ${new URL(baseUrl).host}（${shortError(e?.cause?.message ?? e, 120)}）`;
  } catch {
    return `无法连接到模型服务（${shortError(e, 120)}）`;
  }
}

/**
 * Verify a provider connection before saving it. Most OpenAI-compatible
 * providers expose GET /models; we fall back to a one-token chat completion.
 */
export async function testModelConnection(baseUrl: string, apiKey: string, model: string): Promise<void> {
  let modelsNote = "";
  try {
    const res = await fetch(`${baseUrl}/models`, {
      headers: authHeaders(apiKey),
      signal: AbortSignal.timeout(25_000),
    });
    if (res.ok) return;
    const detail = snippet(await res.text().catch(() => ""));
    if (res.status === 401 || res.status === 403) {
      throw new HttpError(400, `连接失败：API 密钥无效或没有权限（HTTP ${res.status}）。请确认复制的是完整的 API Key。`);
    }
    if (res.status === 429) throw new HttpError(400, "连接失败：请求过于频繁或额度不足（HTTP 429），请稍后再试。");
    modelsNote = `HTTP ${res.status}${detail ? ` ${detail}` : ""}`;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    // A network-level failure is unlikely to succeed with the chat fallback; report it directly.
    throw new HttpError(400, `连接失败：${networkError(baseUrl, err)}。`);
  }

  // Some gateways do not implement /models — test a minimal chat request instead.
  try {
    const body = { model, messages: [{ role: "user", content: "ping" }], max_tokens: 1, temperature: 0, stream: false };
    let res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: authHeaders(apiKey),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(45_000),
    });
    if (res.status === 400) {
      // Newer reasoning models may reject max_tokens / temperature; retry minimal.
      res = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: authHeaders(apiKey),
        body: JSON.stringify({ model, messages: [{ role: "user", content: "ping" }], stream: false }),
        signal: AbortSignal.timeout(45_000),
      });
    }
    if (res.ok) return;
    const detail = snippet(await res.text().catch(() => ""));
    if (res.status === 401 || res.status === 403) {
      throw new HttpError(400, `连接失败：API 密钥无效或没有权限（HTTP ${res.status}）。请确认复制的是完整的 API Key。`);
    }
    if (res.status === 404) throw new HttpError(400, `连接失败：接口地址或模型不存在（HTTP 404）。请检查接口地址与模型名称「${model}」。`);
    if (res.status === 429) throw new HttpError(400, "连接失败：请求过于频繁或额度不足（HTTP 429），请稍后再试。");
    throw new HttpError(400, `连接失败（HTTP ${res.status}）：${detail || modelsNote || "模型服务返回了错误"}`);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, `连接失败：${networkError(baseUrl, err)}。`);
  }
}

export async function connectModel(input: Partial<ModelConnectInput>): Promise<ModelSettingsPublic> {
  const providerId = input.providerId;
  if (!isProviderId(providerId)) throw new HttpError(400, "请选择要连接的模型提供商");
  const preset = MODEL_PROVIDERS[providerId];

  const baseUrl = (String(input.baseUrl ?? "").trim() || preset.baseUrl).replace(/\/+$/, "");
  if (!baseUrl) throw new HttpError(400, "请填写接口地址（Base URL）");
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new HttpError(400, "接口地址格式不正确，应以 https:// 或 http:// 开头");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new HttpError(400, "接口地址只支持 http / https");
  if (baseUrl.length > 500) throw new HttpError(400, "接口地址过长");

  const model = (String(input.model ?? "").trim() || preset.model).trim();
  if (!model) throw new HttpError(400, "请填写模型名称");
  if (model.length > 160) throw new HttpError(400, "模型名称过长");

  let apiKey = String(input.apiKey ?? "").trim();
  if (apiKey.length > 4000) throw new HttpError(400, "API 密钥过长，请检查是否粘贴了多余内容");
  if (!apiKey) {
    // Allow editing base URL / model of an already connected provider without re-entering the key.
    if (saved && saved.providerId === providerId) apiKey = saved.apiKey;
    else {
      const llm = llmRuntime();
      if (llm.enabled && llm.apiKey && inferProviderId(llm.baseUrl, llm.model) === providerId) apiKey = llm.apiKey;
    }
  }
  if (!apiKey) throw new HttpError(400, "请粘贴 API 密钥（一行即可）");
  if (/[\r\n]/.test(apiKey)) {
    throw new HttpError(400, "API 密钥应为一行文本，请不要粘贴整段说明或包含换行的内容");
  }

  await testModelConnection(baseUrl, apiKey, model);

  const next: SavedModelSettings = {
    providerId,
    label: preset.label,
    baseUrl,
    model,
    apiKey,
    vision: providerSupportsVision(providerId, model),
    updatedAt: new Date().toISOString(),
  };
  applySaved(next);
  saved = next;
  try {
    await persistSaved(next);
  } catch (err) {
    // Roll back in-memory state if we could not persist the connection.
    if (saved === next) {
      saved = null;
      restoreBaselineLlm();
    }
    throw new HttpError(500, `模型连接测试成功，但保存本机设置失败：${shortError(err, 160)}`);
  }
  return getModelSettingsPublic();
}

export async function disconnectModel(): Promise<ModelSettingsPublic> {
  saved = null;
  await fs.rm(settingsPath, { force: true }).catch(() => undefined);
  restoreBaselineLlm();
  return getModelSettingsPublic();
}
