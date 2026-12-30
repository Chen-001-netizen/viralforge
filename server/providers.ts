import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.ts";
import { MODEL_PROVIDERS, inferProviderId, providerSupportsVision, type ModelProviderId } from "../shared/models.ts";

/* ------------------------------------------------------------------ */
/* JSON helpers                                                        */
/* ------------------------------------------------------------------ */

export function extractJson<T = unknown>(raw: string): T {
  let text = raw.trim();
  text = text.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  const candidates: string[] = [text];
  for (const open of ["{", "["]) {
    const close = open === "{" ? "}" : "]";
    const a = text.indexOf(open);
    const b = text.lastIndexOf(close);
    if (a >= 0 && b > a) candidates.push(text.slice(a, b + 1));
  }
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate) as T;
    } catch {
      /* try next */
    }
  }
  throw new Error("模型返回的内容不是合法 JSON");
}

function messageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part: any) => (typeof part === "string" ? part : typeof part?.text === "string" ? part.text : ""))
      .join("");
  }
  return "";
}

async function errorDetail(res: Response): Promise<string> {
  let body = "";
  try {
    body = (await res.text()).slice(0, 600);
  } catch {
    /* ignore */
  }
  return `HTTP ${res.status}${body ? ` · ${body}` : ""}`;
}

async function postJson(url: string, apiKey: string, body: unknown, timeoutMs = 120_000): Promise<any> {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(await errorDetail(res));
  return res.json();
}

/* ------------------------------------------------------------------ */
/* Chat (text + optional vision)                                       */
/* ------------------------------------------------------------------ */

export async function chatJSON<T = unknown>(opts: {
  system: string;
  user: string;
  images?: string[];
  temperature?: number;
}): Promise<T> {
  const p = config.providers.llm;
  if (!p.enabled) throw new Error("未配置文本模型");
  const userContent = opts.images?.length
    ? [
        { type: "text", text: opts.user },
        ...opts.images.map((url) => ({ type: "image_url", image_url: { url } })),
      ]
    : opts.user;
  const base = {
    model: p.model,
    temperature: opts.temperature ?? 0.6,
    messages: [
      { role: "system", content: opts.system },
      { role: "user", content: userContent },
    ],
  };
  let data: any;
  try {
    data = await postJson(`${p.baseUrl}/chat/completions`, p.apiKey, {
      ...base,
      response_format: { type: "json_object" },
    });
  } catch (err: any) {
    const msg = String(err?.message ?? err);
    // Many OpenAI-compatible gateways reject response_format. Retry plain.
    if (!/HTTP 400|HTTP 422/.test(msg)) throw err;
    data = await postJson(`${p.baseUrl}/chat/completions`, p.apiKey, base);
  }
  const content = messageText(data?.choices?.[0]?.message?.content);
  if (!content) throw new Error("模型没有返回内容");
  return extractJson<T>(content);
}

/* ------------------------------------------------------------------ */
/* Image generation                                                     */
/* ------------------------------------------------------------------ */

export async function generateImage(prompt: string, outPath: string): Promise<void> {
  const p = config.providers.image;
  if (!p.enabled) throw new Error("未配置生图模型");
  const sizes = [p.size, "1024x1536", "1024x1024"].filter((v, i, arr) => v && arr.indexOf(v) === i);
  let lastError: unknown;
  for (const size of sizes) {
    try {
      const data = await postJson(
        `${p.baseUrl}/images/generations`,
        p.apiKey,
        { model: p.model, prompt, n: 1, size },
        180_000,
      );
      const first = data?.data?.[0];
      let buffer: Buffer | undefined;
      if (first?.b64_json) {
        buffer = Buffer.from(first.b64_json, "base64");
      } else if (first?.url) {
        const imgRes = await fetch(first.url, { signal: AbortSignal.timeout(120_000) });
        if (!imgRes.ok) throw new Error(await errorDetail(imgRes));
        buffer = Buffer.from(await imgRes.arrayBuffer());
      }
      if (!buffer || buffer.length < 500) throw new Error("生图接口没有返回有效图片");
      await fs.mkdir(path.dirname(outPath), { recursive: true });
      await fs.writeFile(outPath, buffer);
      return;
    } catch (err: any) {
      lastError = err;
      const msg = String(err?.message ?? err);
      // Only retry when the provider likely rejected the requested size.
      if (!/size|1024x1536|resolution|aspect/i.test(msg)) break;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("生图失败");
}

/* ------------------------------------------------------------------ */
/* Text to speech                                                       */
/* ------------------------------------------------------------------ */

export async function synthesizeRemote(text: string, outPath: string): Promise<void> {
  const p = config.providers.tts;
  if (!p.enabled) throw new Error("未配置语音合成模型");
  const res = await fetch(`${p.baseUrl}/audio/speech`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${p.apiKey}` },
    body: JSON.stringify({
      model: p.model,
      voice: p.voice,
      input: text,
      response_format: "mp3",
    }),
    signal: AbortSignal.timeout(180_000),
  });
  if (!res.ok) throw new Error(await errorDetail(res));
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length < 500) throw new Error("TTS 接口没有返回有效音频");
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(outPath, buffer);
}

/* ------------------------------------------------------------------ */
/* Speech to text                                                       */
/* ------------------------------------------------------------------ */

export interface AsrSegment {
  start: number;
  end: number;
  text: string;
}

export async function transcribeAudio(
  wavPath: string,
): Promise<{ text: string; segments: AsrSegment[] }> {
  const p = config.providers.asr;
  if (!p.enabled) throw new Error("未配置语音识别模型");
  const bytes = await fs.readFile(wavPath);
  const attempt = async (format: "verbose_json" | "json"): Promise<any> => {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(bytes)], { type: "audio/wav" }), "audio.wav");
    form.append("model", p.model);
    form.append("response_format", format);
    const res = await fetch(`${p.baseUrl}/audio/transcriptions`, {
      method: "POST",
      headers: { authorization: `Bearer ${p.apiKey}` },
      body: form,
      signal: AbortSignal.timeout(10 * 60 * 1000),
    });
    if (!res.ok) throw new Error(await errorDetail(res));
    return res.json();
  };
  let data: any;
  try {
    data = await attempt("verbose_json");
  } catch (err: any) {
    const msg = String(err?.message ?? err);
    if (!/HTTP 400|HTTP 422/.test(msg)) throw err;
    data = await attempt("json");
  }
  const text = typeof data?.text === "string" ? data.text.trim() : "";
  const segments: AsrSegment[] = Array.isArray(data?.segments)
    ? data.segments
        .map((s: any) => ({ start: Number(s?.start ?? 0), end: Number(s?.end ?? 0), text: String(s?.text ?? "").trim() }))
        .filter((s: AsrSegment) => s.text && Number.isFinite(s.start) && Number.isFinite(s.end))
    : [];
  return { text, segments };
}

export function providersPublic() {
  const pub = (p: { enabled: boolean; model: string; baseUrl: string }) => ({
    enabled: p.enabled,
    model: p.model,
    baseUrl: p.baseUrl,
  });
  const llmRaw = config.providers.llm as unknown as {
    enabled: boolean;
    model: string;
    baseUrl: string;
    providerId?: string;
    label?: string;
    vision?: boolean;
  };
  const llmProviderId =
    llmRaw.providerId && llmRaw.providerId in MODEL_PROVIDERS
      ? (llmRaw.providerId as ModelProviderId)
      : inferProviderId(llmRaw.baseUrl, llmRaw.model);
  return {
    llm: {
      ...pub(config.providers.llm),
      providerId: llmProviderId,
      label: llmRaw.label || MODEL_PROVIDERS[llmProviderId].label,
      vision: typeof llmRaw.vision === "boolean" ? llmRaw.vision : providerSupportsVision(llmProviderId, llmRaw.model),
    },
    image: { ...pub(config.providers.image), size: config.providers.image.size },
    tts: { ...pub(config.providers.tts), voice: config.providers.tts.voice },
    asr: pub(config.providers.asr),
  };
}
