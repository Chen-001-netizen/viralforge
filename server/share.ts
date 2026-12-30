import { extractShareUrl, isDirectMediaUrl, isDouyinShareUrl } from "../shared/links.ts";
import { importDouyinShare } from "./douyin.ts";
import { assertSafeHttpUrl, downloadVideoToTemp } from "./ingest.ts";
import { HttpError } from "./store.ts";
import { shortError } from "./utils.ts";
import { importWithYtDlp } from "./ytdlp.ts";

export interface ShareImportResult {
  filePath: string;
  title?: string;
  originalName?: string;
  extractor: string;
  cleanupDir?: string;
}

function filenameFromUrl(url: string, fallback = "video.mp4"): string {
  try {
    const last = new URL(url).pathname.split("/").filter(Boolean).pop();
    if (last) {
      const name = decodeURIComponent(last);
      if (/\.[a-z0-9]{2,5}$/i.test(name)) return name;
    }
  } catch {
    /* ignore */
  }
  return fallback;
}

/**
 * Turn whatever the user copied from a share sheet into a local video file.
 *
 * 1. Extract the first URL from the share text (extra Chinese copy is fine).
 * 2. Direct media URLs → guarded download.
 * 3. Douyin share links → built-in public share-page resolver (no cookies).
 * 4. Everything else → direct download attempt, then optional yt-dlp.
 */
export async function importSharedLink(
  rawInput: string,
  opts: { maxBytes: number; maxHeight: number },
): Promise<ShareImportResult> {
  const url = extractShareUrl(rawInput);
  if (!url) {
    throw new HttpError(400, "没有识别到链接。请粘贴完整的分享链接或分享文案（其中应包含 http:// 或 https:// 开头的链接）。");
  }
  await assertSafeHttpUrl(url);

  if (isDirectMediaUrl(url)) {
    const dl = await downloadVideoToTemp(url);
    return { filePath: dl.filePath, originalName: filenameFromUrl(dl.finalUrl), extractor: "direct" };
  }

  if (isDouyinShareUrl(url)) {
    const res = await importDouyinShare(url, { maxBytes: opts.maxBytes });
    return {
      filePath: res.filePath,
      title: res.title,
      originalName: res.originalName,
      extractor: res.extractor,
    };
  }

  // Unknown link: maybe it is a direct media URL without an extension.
  let directError: unknown;
  try {
    const dl = await downloadVideoToTemp(url);
    return { filePath: dl.filePath, originalName: filenameFromUrl(dl.finalUrl), extractor: "direct" };
  } catch (err) {
    directError = err;
  }

  try {
    const res = await importWithYtDlp(url, { maxBytes: opts.maxBytes, maxHeight: opts.maxHeight });
    return {
      filePath: res.filePath,
      title: res.title,
      originalName: res.originalName,
      extractor: res.extractor,
      cleanupDir: res.cleanupDir,
    };
  } catch (err) {
    const msg = err instanceof HttpError ? err.message : shortError(err, 260);
    const directMsg = shortError(directError, 160);
    const hint = /需要 yt-dlp|yt-dlp|Unsupported URL|not a valid URL|login|cookies/i.test(msg)
      ? ""
      : "如果这是需要登录、付费或受保护的平台内容，本工具无法解析。";
    throw new HttpError(400, `这个链接暂时无法解析为视频：${msg}。${hint}你也可以直接上传视频文件。${directMsg && !/网页/.test(directMsg) ? `（直链检测：${directMsg}）` : ""}`);
  }
}
