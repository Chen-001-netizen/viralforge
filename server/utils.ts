export async function mapLimit<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (true) {
      const i = cursor++;
      if (i >= items.length) return;
      results[i] = await worker(items[i], i);
    }
  });
  await Promise.all(runners);
  return results;
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message || "未知错误";
  return String(err);
}

export function shortError(err: unknown, max = 220): string {
  const msg = errorMessage(err).replace(/\s+/g, " ").trim();
  return msg.length > max ? `${msg.slice(0, max)}…` : msg;
}

export function uniq<T>(items: T[]): T[] {
  return [...new Set(items)];
}

export function charLength(text: string): number {
  return Array.from(text).length;
}

/** Cut text by visible characters, adding an ellipsis when truncated. */
export function cutChars(text: string, max: number, ellipsis = ""): string {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  return chars.slice(0, Math.max(0, max)).join("").trimEnd() + ellipsis;
}

export function stripToSentences(text: string): string[] {
  const lines = text
    .replace(/\r/g, "")
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const out: string[] = [];
  for (const line of lines) {
    const rough = line
      .split(/(?<=[。！？!?；;])/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const piece of rough) {
      if (charLength(piece) <= 52) {
        out.push(piece);
      } else {
        const clauses = piece
          .split(/(?<=[，,、：:])/)
          .map((s) => s.trim())
          .filter(Boolean);
        let current = "";
        for (const clause of clauses) {
          if (current && charLength(current + clause) > 44) {
            out.push(current);
            current = clause;
          } else {
            current += clause;
          }
        }
        if (current) out.push(current);
      }
    }
  }
  return out;
}

export function nowIso(): string {
  return new Date().toISOString();
}
