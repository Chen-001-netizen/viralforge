import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { extractDouyinVideoId } from "../shared/links.ts";
import { config } from "./config.ts";
import { HttpError } from "./store.ts";
import { shortError } from "./utils.ts";

/**
 * Built-in resolver for public Douyin share links.
 *
 * Douyin's `v.douyin.com/...` short links redirect to a public share page
 * (`www.iesdouyin.com/share/video/<id>/`) which embeds `window._ROUTER_DATA`.
 * We read that page anonymously with a mobile User-Agent — no cookies, no login,
 * no signature forging and no watermark removal (we play the URL the page
 * provides, which is the share/watermarked stream).
 */

const MOBILE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const SHARE_REFERER = "https://www.iesdouyin.com/";

export interface DouyinImportResult {
  filePath: string;
  title: string;
  originalName: string;
  author?: string;
  description?: string;
  durationSec?: number;
  extractor: "douyin-share";
}

function isDouyinHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === "douyin.com" || host.endsWith(".douyin.com");
}

function baseNameFromTitle(title: string, fallbackId: string): string {
  const clean = title
    .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, " ")
    .replace(/#[^\s#]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const base = Array.from(clean).slice(0, 48).join("").replace(/[：:，,。.！!？?、\s]+$/u, "");
  return base || `douyin-${fallbackId}`;
}

function titleFromDescription(desc: string, fallback: string): string {
  const line = String(desc ?? "")
    .replace(/\r/g, "")
    .split("\n")
    .map((s) => s.replace(/[\u200b-\u200d\ufeff]/g, "").trim())
    .find(Boolean);
  const clean = (line ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return fallback;
  const cut = Array.from(clean).slice(0, 100).join("").replace(/[：:，,。.！!？?、\s]+$/u, "");
  return cut || fallback;
}

async function fetchDouyinPage(url: string): Promise<{ html: string; finalUrl: string }> {
  let res: Response;
  try {
    res = await fetch(url, {
      redirect: "follow",
      headers: {
        "user-agent": MOBILE_UA,
        accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "accept-language": "zh-CN,zh;q=0.9,en;q=0.6",
        referer: "https://www.douyin.com/",
      },
      signal: AbortSignal.timeout(35_000),
    });
  } catch (err: any) {
    if (err?.name === "TimeoutError" || err?.name === "AbortError") {
      throw new HttpError(400, "解析抖音分享链接超时，请检查网络后重试");
    }
    throw new HttpError(400, `无法访问抖音分享页面：${shortError(err, 160)}`);
  }
  const finalUrl = res.url || url;
  try {
    const finalHost = new URL(finalUrl).hostname.toLowerCase();
    const allowed =
      finalHost === "douyin.com" ||
      finalHost.endsWith(".douyin.com") ||
      finalHost === "iesdouyin.com" ||
      finalHost.endsWith(".iesdouyin.com");
    if (!allowed) {
      throw new HttpError(400, "分享链接没有跳转到抖音页面，请确认链接是否来自抖音");
    }
  } catch (err) {
    if (err instanceof HttpError) throw err;
  }
  if (!res.ok) throw new HttpError(400, `抖音分享页面返回 HTTP ${res.status}，作品可能已删除或不可公开访问`);
  const html = await res.text();
  if (html.length > 4_000_000) throw new HttpError(400, "抖音分享页面返回内容异常，无法解析");
  return { html, finalUrl };
}

/**
 * Extract the embedded `window._ROUTER_DATA` JSON object from a share page.
 * Returns null when the page does not contain the expected structure.
 */
export function parseDouyinRouterData(html: string): any | null {
  const marker = html.indexOf("_ROUTER_DATA");
  if (marker < 0) return null;
  const start = html.indexOf("{", marker);
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  let end = -1;
  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        end = i + 1;
        break;
      }
    }
  }
  if (end < 0) return null;
  try {
    return JSON.parse(html.slice(start, end));
  } catch {
    return null;
  }
}

/** Walk the loaderData entries and find the video item. */
export function findDouyinItem(routerData: any): any | null {
  const loaderData = routerData?.loaderData;
  if (!loaderData || typeof loaderData !== "object") return null;
  for (const page of Object.values(loaderData)) {
    const list = (page as any)?.videoInfoRes?.item_list;
    if (Array.isArray(list) && list.length) {
      return list.find((it: any) => it?.video?.play_addr) ?? list[0];
    }
  }
  return null;
}

async function streamToFile(
  url: string,
  filePath: string,
  opts: { maxBytes: number; headers: Record<string, string>; timeoutMs: number },
): Promise<number> {
  const res = await fetch(url, {
    redirect: "follow",
    headers: opts.headers,
    signal: AbortSignal.timeout(opts.timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
  if (contentType.includes("text/html") || contentType.includes("application/json")) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error("返回的是网页而不是视频文件");
  }
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (Number.isFinite(declared) && declared > opts.maxBytes) {
    await res.body?.cancel().catch(() => undefined);
    throw new HttpError(400, `视频大小约 ${Math.round(declared / 1024 / 1024)}MB，超过上传上限 ${config.maxUploadMb}MB。可通过 REPLICA_MAX_UPLOAD_MB 调大上限。`);
  }
  if (!res.body) throw new Error("下载响应为空");
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const handle = await fs.open(filePath, "w");
  let total = 0;
  try {
    for await (const chunk of res.body as any as AsyncIterable<Uint8Array>) {
      const buf = Buffer.from(chunk);
      total += buf.length;
      if (total > opts.maxBytes) {
        throw new HttpError(400, `视频超过上传上限 ${config.maxUploadMb}MB。可通过 REPLICA_MAX_UPLOAD_MB 调大上限后再试。`);
      }
      await handle.write(buf);
    }
  } catch (err) {
    await handle.close().catch(() => undefined);
    await fs.rm(filePath, { force: true }).catch(() => undefined);
    throw err;
  }
  await handle.close();
  if (total < 1000) {
    await fs.rm(filePath, { force: true }).catch(() => undefined);
    throw new Error("下载到的视频文件过小");
  }
  return total;
}

export async function importDouyinShare(
  url: string,
  opts: { maxBytes: number },
): Promise<DouyinImportResult> {
  let id = extractDouyinVideoId(url);
  let html = "";
  if (!id) {
    const page = await fetchDouyinPage(url);
    html = page.html;
    id = extractDouyinVideoId(page.finalUrl);
    if (!id) {
      throw new HttpError(400, "无法从这条抖音分享链接里识别视频 ID。请重新复制分享链接或整段分享文案后再试。");
    }
  }
  if (!html || !html.includes("_ROUTER_DATA")) {
    const shareUrl = `https://www.iesdouyin.com/share/video/${id}/`;
    const page = await fetchDouyinPage(shareUrl);
    html = page.html;
  }
  const routerData = parseDouyinRouterData(html);
  if (!routerData) throw new HttpError(400, "抖音分享页面结构已变化，暂时无法解析这条链接；请改用上传视频文件。");
  const item = findDouyinItem(routerData);
  if (!item) {
    throw new HttpError(400, "未能从抖音分享页面读到作品信息，作品可能已删除、仅好友可见或需要登录。");
  }
  const video = item.video;
  const imageCount = Array.isArray(item.images) ? item.images.length : 0;
  if (!video || !video.play_addr || imageCount > 0) {
    throw new HttpError(400, imageCount > 0 ? "这条分享是图文作品，目前只支持解析视频作品。" : "这条作品没有可解析的视频地址。");
  }
  const urls: string[] = [];
  const candidates = [video.play_addr?.url_list, video.play_addr_h264?.url_list];
  for (const list of candidates) {
    if (!Array.isArray(list)) continue;
    for (const u of list) {
      if (typeof u === "string" && /^https?:\/\//i.test(u)) {
        const normalized = u.replace(/^http:\/\//i, "https://");
        if (!urls.includes(normalized)) urls.push(normalized);
      }
    }
  }
  if (!urls.length) throw new HttpError(400, "抖音分享页面没有返回可用的视频地址。");

  const author = typeof item.author?.nickname === "string" ? item.author.nickname.slice(0, 80) : undefined;
  const description = typeof item.desc === "string" ? item.desc.slice(0, 20_000) : "";
  const title = titleFromDescription(description, author ? `${author} 的抖音视频` : `抖音视频 ${id}`);
  const rawDuration = Number(video.duration ?? item.duration ?? 0);
  const durationSec = Number.isFinite(rawDuration) && rawDuration > 0 ? (rawDuration > 1500 ? rawDuration / 1000 : rawDuration) : undefined;
  const filePath = path.join(config.dataDir, "tmp", `douyin-${id}-${crypto.randomBytes(4).toString("hex")}.mp4`);

  let lastError: unknown;
  for (const candidate of urls) {
    try {
      await streamToFile(candidate, filePath, {
        maxBytes: opts.maxBytes,
        timeoutMs: 12 * 60 * 1000,
        headers: {
          "user-agent": MOBILE_UA,
          accept: "video/mp4,video/*;q=0.9,*/*;q=0.5",
          "accept-language": "zh-CN,zh;q=0.9",
          referer: SHARE_REFERER,
        },
      });
      return {
        filePath,
        title,
        originalName: `${baseNameFromTitle(title, id)}.mp4`,
        author,
        description,
        durationSec,
        extractor: "douyin-share",
      };
    } catch (err) {
      lastError = err;
      await fs.rm(filePath, { force: true }).catch(() => undefined);
      if (err instanceof HttpError) throw err;
      // try the next CDN mirror
    }
  }
  const reason = lastError && (lastError as any).name === "TimeoutError" ? "下载超时" : shortError(lastError, 200);
  throw new HttpError(400, `抖音视频下载失败：${reason || "未知错误"}。请确认网络可访问抖音 CDN 后重试。`);
}
