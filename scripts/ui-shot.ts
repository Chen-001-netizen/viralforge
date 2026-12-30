/**
 * UI smoke test + screenshots against a running server.
 * Usage: tsx scripts/ui-shot.ts
 * Set VF_PROJECT_ID=<id> to capture a specific project instead of the newest
 * finished remix (useful when generating the README screenshots).
 */
import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const BASE = process.env.VF_URL ?? "http://127.0.0.1:8787";
const outDir = path.resolve(process.cwd(), "docs/screenshots");
const chromePath =
  process.env.VF_CHROME ??
  (["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find((p) => {
    return fsSync.existsSync(p);
  }) as string);

async function main(): Promise<void> {
  await fs.mkdir(outDir, { recursive: true });
  const browser = await chromium.launch({ executablePath: chromePath, headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1, locale: "zh-CN" });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`console: ${msg.text()}`);
  });

  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(outDir, "01-home-hero.png") });
  await page.screenshot({ path: path.join(outDir, "01-home-full.png"), fullPage: true });
  console.log("home title:", await page.title());
  console.log("home h1:", (await page.locator("h1").innerText()).replace(/\n/g, " / "));

  // Open the requested project, or the most recent one with a finished remix.
  const list = (await (await fetch(`${BASE}/api/projects`)).json()) as { projects: Array<{ id: string; remixStatus: string; updatedAt: string }> };
  const requestedId = process.env.VF_PROJECT_ID?.trim();
  const finished = requestedId
    ? list.projects.find((p) => p.id === requestedId)
    : list.projects.filter((p) => p.remixStatus === "done").sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))[0];
  if (requestedId && !finished) throw new Error(`VF_PROJECT_ID=${requestedId} was not found`);
  if (finished) {
    await page.goto(`${BASE}/#/p/${finished.id}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".workspace", { timeout: 15000 });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(outDir, "02-studio-remix.png") });
    console.log("workspace title:", await page.locator(".title-input").inputValue());

    // Blueprint tab
    await page.getByRole("button", { name: "拆解蓝图" }).click();
    await page.waitForSelector(".blueprint");
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(outDir, "03-blueprint.png") });
    await page.screenshot({ path: path.join(outDir, "03-blueprint-full.png"), fullPage: true });
    console.log("blueprint cards:", await page.locator(".ref-card").count());

    // Back to remix
    await page.getByRole("button", { name: "成片工程", exact: true }).click();
    await page.waitForSelector(".workspace");
    await page.waitForTimeout(600);

    // Select beat 3 and open export modal
    await page.locator(".beat-item").nth(2).click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(outDir, "04-studio-beat3.png") });
    await page.getByRole("button", { name: /导出工程/ }).click();
    await page.waitForSelector(".export-modal");
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(outDir, "05-export-modal.png") });
    await page.locator(".export-modal .modal-close").click();
    await page.waitForTimeout(400);

    // v0.4: AI preview card + player controls overlaid on the stage.
    await page.locator(".ai-preview-card").screenshot({ path: path.join(outDir, "08-ai-preview.png") });
    await page.locator(".stage-panel").screenshot({ path: path.join(outDir, "09-player-controls.png") });
  }
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.locator(".conn-pill").click();
  await page.waitForSelector(".model-modal");
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(outDir, "07-model-connect.png") });
  await page.locator(".model-modal .modal-close").click();

  console.log(errors.length ? `ERRORS:\n${errors.join("\n")}` : "no console errors");
  await browser.close();
}

await main();
