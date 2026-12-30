/**
 * Pure helpers for the "paste a share text → import" flow.
 * Kept dependency-free so both the studio UI and the server can use them.
 */

const VIDEO_EXT_RE = /\.(mp4|mov|webm|mkv|m4v|avi)(?:$|[?#])/i;

/** Allowed URL characters (RFC 3986-ish). Stops at Chinese text / whitespace. */
const SCHEME_URL_RE = /https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+/i;
const BARE_URL_RE = /(?:^|[\s(（【[「『，,。；;：:])((?:[a-z0-9-]+\.)+[a-z]{2,24}(?::\d+)?\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+)/i;

function cleanTrailing(url: string): string {
  // Trailing punctuation is almost never part of a share URL.
  return url.replace(/[.,;:!?'"`)\]}>]+$/g, "");
}

/**
 * Extract the first http(s) link from a raw share text or URL.
 *
 * Douyin's copy-link text looks like:
 *   "1.53 U@L.WZ Pkc:/ :4pm 05/21 Title… https://v.douyin.com/xxxx/ 复制此链接…"
 * Users should never have to manually cut the URL out of that string.
 */
export function extractShareUrl(input: string): string | null {
  const text = String(input ?? "")
    .replace(/[\u200b-\u200d\ufeff]/g, "")
    .replace(/\u00a0/g, " ")
    .trim();
  if (!text) return null;
  const withScheme = SCHEME_URL_RE.exec(text);
  if (withScheme) {
    // Strip any trailing brackets / punctuation that the character class allowed.
    let url = cleanTrailing(withScheme[0]);
    while (url.endsWith(")") || url.endsWith("]")) {
      const open = url.endsWith(")") ? "(" : "[";
      const close = url.endsWith(")") ? ")" : "]";
      if (url.split(open).length >= url.split(close).length) break;
      url = url.slice(0, -1);
    }
    return url;
  }
  const bare = BARE_URL_RE.exec(text);
  if (bare) return cleanTrailing(`https://${bare[1]}`);
  return null;
}

export function isDirectMediaUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return VIDEO_EXT_RE.test(u.pathname + u.search);
  } catch {
    return false;
  }
}

export function isDouyinShareUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === "douyin.com" || host.endsWith(".douyin.com") || host === "iesdouyin.com" || host.endsWith(".iesdouyin.com");
  } catch {
    return false;
  }
}

/** Extract the numeric aweme id from Douyin video links (if present). */
export function extractDouyinVideoId(url: string): string | null {
  try {
    const u = new URL(url);
    const m = /\/(?:video|note|slides)\/(\d{8,})/.exec(u.pathname);
    if (m) return m[1];
    for (const key of ["modal_id", "vid", "aweme_id", "item_id"]) {
      const v = u.searchParams.get(key);
      if (v && /^\d{8,}$/.test(v)) return v;
    }
    return null;
  } catch {
    return null;
  }
}

/** A short, safe label for a detected link (used by the ingest UI hint). */
export function linkPreview(url: string): string {
  try {
    const u = new URL(url);
    const pathPart = u.pathname.length > 1 ? u.pathname.replace(/\/$/, "") : "";
    const tail = pathPart.length > 26 ? `${pathPart.slice(0, 25)}…` : pathPart;
    return `${u.hostname}${tail}`;
  } catch {
    return url.slice(0, 40);
  }
}
