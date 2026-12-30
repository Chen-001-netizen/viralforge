/**
 * Documentation screenshot for the "paste a share text" ingest card.
 * Uses a synthetic share text only — never downloads anything.
 */
import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const BASE = process.env.VF_URL ?? "http://127.0.0.1:8787";
const outDir = path.resolve(process.cwd(), "docs/screenshots");
const chrome = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find((p) => fsSync.existsSync(p));
if (!chrome) throw new Error("Chrome / Edge not found");

const browser = await chromium.launch({ executablePath: chrome, headless: true });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 960 }, locale: "zh-CN" })).newPage();
await page.goto(BASE, { waitUntil: "networkidle" });
await page.locator(".ingest-panel").scrollIntoViewIfNeeded();
await page.waitForTimeout(300);
await page.locator(".share-box textarea").fill(
  "1.53 U@L.WZ Pkc:/ :4pm 05/21 Claude Code 零基础终极教程！ 这期视频带你系统搞定 Claude Code： https://v.douyin.com/AbCdEf12345/ 复制此链接，打开Dou音搜索，直接观看视频！",
);
await page.waitForTimeout(500);
await fs.mkdir(outDir, { recursive: true });
await page.screenshot({ path: path.join(outDir, "00-share-import.png") });
await page.locator(".ingest-panel").screenshot({ path: path.join(outDir, "00-share-import-panel.png") });
console.log("detected:", (await page.locator(".share-detected").innerText()).trim());
await browser.close();
