import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "./config.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.join(here, "tts-local");

export interface LocalTtsInfo {
  available: boolean;
  voice?: string;
  culture?: string;
}

let cached: LocalTtsInfo | undefined;
let pending: Promise<LocalTtsInfo> | undefined;

function runPowerShell(scriptName: string, args: string[], timeoutMs = 90_000): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve, reject) => {
    const ps = process.env.SystemRoot
      ? path.join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
      : "powershell.exe";
    const child = spawn(
      ps,
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(scriptsDir, scriptName), ...args],
      { windowsHide: true },
    );
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("本地语音合成超时"));
    }, timeoutMs);
    child.stdout.on("data", (d: Buffer) => (stdout += d.toString()));
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString()));
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ stdout, stderr, code: code ?? -1 });
    });
  });
}

/** Probe the Windows SAPI voices (cached). Safe to call on any platform. */
export async function detectLocalTts(force = false): Promise<LocalTtsInfo> {
  if (cached && !force) return cached;
  if (pending && !force) return pending;
  if (process.platform !== "win32" || config.localTtsMode === "off") {
    cached = { available: false };
    return cached;
  }
  pending = (async () => {
    try {
      const res = await runPowerShell("list-voices.ps1", [], 30_000);
      const text = res.stdout.trim();
      const start = text.indexOf("{");
      const end = text.lastIndexOf("}");
      if (res.code !== 0 || start < 0 || end < start) return { available: false } as LocalTtsInfo;
      const json = JSON.parse(text.slice(start, end + 1)) as { name?: string; culture?: string };
      if (!json.name) return { available: false } as LocalTtsInfo;
      return { available: true, voice: json.name, culture: json.culture };
    } catch {
      return { available: false } as LocalTtsInfo;
    } finally {
      pending = undefined;
    }
  })();
  cached = await pending;
  return cached;
}

export function localTtsInfoSync(): LocalTtsInfo {
  return cached ?? { available: false };
}

export function cleanForSpeech(text: string): string {
  return text
    .replace(/[`*_#>\[\](){}]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Public alias used by the remix pipeline. */
export const sanitizeForSpeech = cleanForSpeech;

/**
 * Synthesize a line using the built-in Windows speech engine. Returns false
 * when unavailable; callers fall back to silent-video mode.
 */
export async function synthesizeLocal(
  text: string,
  outPath: string,
): Promise<{ ok: boolean; voice?: string; error?: string }> {
  const info = await detectLocalTts();
  if (!info.available) return { ok: false, error: "本机没有可用的 Windows 系统语音" };
  const clean = cleanForSpeech(text);
  if (!clean) return { ok: false, error: "口播文案为空" };
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  const textFile = `${outPath}.txt`;
  await fs.writeFile(textFile, clean, "utf8");
  try {
    const res = await runPowerShell(
      "synthesize.ps1",
      ["-TextFile", textFile, "-OutFile", outPath, "-Rate", String(config.localTtsRate), "-Voice", info.voice ?? ""],
      120_000,
    );
    if (res.code !== 0) {
      const detail = (res.stderr || res.stdout || "").trim().slice(-400);
      return { ok: false, error: detail || "系统语音合成失败" };
    }
    const stat = await fs.stat(outPath).catch(() => undefined);
    if (!stat || stat.size < 200) return { ok: false, error: "系统语音没有生成有效的音频文件" };
    return { ok: true, voice: info.voice };
  } catch (err: any) {
    return { ok: false, error: err?.message ? String(err.message) : "系统语音合成失败" };
  } finally {
    await fs.rm(textFile, { force: true });
  }
}
