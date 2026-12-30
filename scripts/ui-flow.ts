/**
 * Full browser E2E flow against a running ViralForge server:
 * sample → analysis → brief → local remix → edit → regenerate beat → render → export.
 *
 * Usage: tsx scripts/ui-flow.ts
 */
import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import { chromium, type Page } from "playwright-core";

const BASE = process.env.VF_URL ?? "http://127.0.0.1:8787";
const outDir = path.resolve(process.cwd(), "docs/screenshots");
const chromePath =
  process.env.VF_CHROME ??
  (["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find((p) =>
    fsSync.existsSync(p),
  ) as string);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function api<T>(page: Page, url: string): Promise<T> {
  return (await page.evaluate(async (u) => {
    const res = await fetch(u);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }, url)) as T;
}

async function main(): Promise<void> {
  await fs.mkdir(outDir, { recursive: true });
  const browser = await chromium.launch({ executablePath: chromePath, headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    deviceScaleFactor: 1,
    locale: "zh-CN",
    acceptDownloads: true,
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`console: ${msg.text()}`);
  });

  console.log("→ open home");
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.waitForSelector(".sample-row .text-btn:not([disabled])");
  await page.waitForTimeout(400);

  console.log("→ use sample video");
  await page.locator(".sample-row .text-btn").click();
  await page.waitForSelector(".analysis-view", { timeout: 20000 });
  await sleep(700);
  await page.screenshot({ path: path.join(outDir, "10-analysis.png") });
  console.log("   analysis overlay:", (await page.locator(".analysis-left h2").innerText()).trim());

  await page.waitForSelector(".remix-modal", { timeout: 90000 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(outDir, "11-remix-modal.png") });
  console.log("   brief topic:", await page.locator(".remix-modal input").first().inputValue());

  console.log("→ generate local remix");
  await page.locator(".remix-modal .modal-foot .btn-primary").click();
  await page.waitForSelector(".remix-progress-view", { timeout: 15000 });
  await sleep(900);
  await page.screenshot({ path: path.join(outDir, "12-remix-progress.png") });
  await page.waitForSelector(".workspace", { timeout: 180000 });
  await page.waitForTimeout(1300);
  await page.screenshot({ path: path.join(outDir, "13-workspace-new.png") });

  const projectId = new URL(page.url()).hash.replace(/^#\/p\//, "");
  if (!/^[a-z0-9]+$/.test(projectId)) throw new Error(`unexpected project hash: ${page.url()}`);
  console.log("   project:", projectId);
  let project: any = await api(page, `/api/projects/${projectId}`);
  const beatCount = project.remix.beats.length;
  console.log(`   beats=${beatCount} mode=${project.remix.mode} warnings=${project.remix.warnings.length}`);
  if (beatCount !== 7) throw new Error(`expected 7 beats, got ${beatCount}`);
  const firstBeat = project.remix.beats[0];
  console.log(`   first beat: ${firstBeat.headline.replace(/\n/g, " / ")} · asset=${firstBeat.asset?.provider}`);
  if (!firstBeat.asset?.path) throw new Error("first beat has no asset");
  const beforeAssetAt = firstBeat.asset.updatedAt as string;

  console.log("→ edit headline");
  const headlineBox = page
    .locator(".inspector .insp-section")
    .filter({ has: page.locator(".insp-section-title", { hasText: "屏幕文案" }) })
    .locator("textarea")
    .first();
  await headlineBox.fill("这是测试标题\n第二行");
  await page.waitForSelector(".save-state:has-text('已保存')", { timeout: 10000 });
  await sleep(250);
  project = await api(page, `/api/projects/${projectId}`);
  console.log("   saved headline:", project.remix.beats[0].headline.replace(/\n/g, " / "));
  if (project.remix.beats[0].headline !== "这是测试标题\n第二行") throw new Error("headline was not persisted");

  console.log("→ edit duration (3.6s) and verify reflow");
  const durationBox = page.locator(".duration-input input");
  await durationBox.fill("3.6");
  await durationBox.press("Enter");
  await page.waitForSelector(".save-state:has-text('已保存')", { timeout: 10000 });
  await sleep(400);
  project = await api(page, `/api/projects/${projectId}`);
  const b0 = project.remix.beats[0];
  const b1 = project.remix.beats[1];
  console.log(`   beat0 ${b0.startSec}–${b0.endSec}s, beat1 starts ${b1.startSec}s`);
  if (Math.abs(b0.endSec - b0.startSec - 3.6) > 0.02) throw new Error("duration edit failed");
  if (Math.abs(b1.startSec - b0.endSec) > 0.002) throw new Error("timeline is not contiguous after duration edit");

  console.log("→ play / pause preview");
  await page.locator(".preview-play").click();
  await sleep(1500);
  const playingText = await page.locator(".stage-head-right").innerText();
  await page.screenshot({ path: path.join(outDir, "14-playing.png") });
  await page.locator(".preview-play").click();
  console.log("   stage header during play:", playingText.replace(/\s+/g, " "));
  if (!playingText.includes("PLAYING")) throw new Error("preview did not enter playing state");
  const progressBox = await page.locator(".preview-progress").boundingBox();
  if (!progressBox) throw new Error("preview progress bar was not found");
  await page.mouse.click(progressBox.x + progressBox.width * 0.5, progressBox.y + progressBox.height / 2);
  await sleep(350);
  const seekText = (await page.locator(".stage-time").innerText()).replace(/\s+/g, " ").trim();
  console.log("   stage time after progress seek:", seekText);
  if (/^00:00\.0/.test(seekText)) throw new Error("progress bar click did not seek the preview");

  console.log("→ regenerate first beat (visual + voice)");
  await page.locator(".regen-actions .btn").first().click();
  let regenDone = false;
  for (let i = 0; i < 160; i++) {
    await sleep(750);
    project = await api(page, `/api/projects/${projectId}`);
    if (project.remix.beats[0].asset?.updatedAt !== beforeAssetAt) {
      regenDone = true;
      break;
    }
  }
  if (!regenDone) throw new Error("beat regeneration did not finish");
  await sleep(600);
  console.log(`   new asset: ${project.remix.beats[0].asset.provider} @ ${project.remix.beats[0].asset.updatedAt}`);
  await page.screenshot({ path: path.join(outDir, "15-regenerated.png") });

  console.log("→ generate preview only (visual refresh, voice/timing unchanged)");
  const previewPrompt = page.locator(".ai-preview-prompt");
  const oldPrompt = await previewPrompt.inputValue();
  await previewPrompt.fill(`${oldPrompt} 柔和逆光，电影感。`);
  await page.waitForSelector(".save-state:has-text('已保存')", { timeout: 10000 });
  await sleep(250);
  project = await api(page, `/api/projects/${projectId}`);
  const beforePreviewAt = project.remix.beats[0].asset.updatedAt;
  const previewVoiceBefore = JSON.stringify(project.remix.beats[0].voice ?? null);
  const previewEndBefore = project.remix.beats[0].endSec;
  await page.locator(".ai-preview-generate").click();
  let previewDone = false;
  for (let i = 0; i < 80; i++) {
    await sleep(350);
    project = await api(page, `/api/projects/${projectId}`);
    if (project.remix.beats[0].asset?.updatedAt !== beforePreviewAt) {
      previewDone = true;
      break;
    }
  }
  if (!previewDone) throw new Error("AI preview generation did not finish");
  await page.waitForSelector(".ai-preview-generate:not([disabled])", { timeout: 10000 });
  await sleep(350);
  if (JSON.stringify(project.remix.beats[0].voice ?? null) !== previewVoiceBefore) throw new Error("preview generation changed the voice");
  if (project.remix.beats[0].endSec !== previewEndBefore) throw new Error("preview generation changed the timing");
  console.log(`   preview refreshed: ${project.remix.beats[0].asset.provider} @ ${project.remix.beats[0].asset.updatedAt}; voice/timing unchanged`);

  console.log("→ render preview");
  const renderBtn = page.locator(".studio-right .btn", { hasText: /更新预览|渲染预览/ });
  await renderBtn.click();
  await page.waitForSelector(".timeline-status.ok", { timeout: 180000 });
  await sleep(700);
  await page.screenshot({ path: path.join(outDir, "16-workspace-final.png") });
  project = await api(page, `/api/projects/${projectId}`);
  console.log(`   render=${project.render.status} sourceVersion=${project.render.sourceVersion === project.remix.updatedAt ? "fresh" : "stale"}`);
  if (project.render.status !== "done") throw new Error("render did not complete");
  const previewRes = await page.request.get(`${BASE}/media/projects/${projectId}/${project.render.previewPath}`);
  console.log("   preview mp4:", previewRes.status(), previewRes.headers()["content-type"], previewRes.headers()["content-length"]);
  if (previewRes.status() !== 200) throw new Error("preview not served");

  console.log("→ export editable bundle");
  await page.locator(".studio-right .btn-primary").click();
  await page.waitForSelector(".export-modal", { timeout: 10000 });
  await sleep(400);
  await page.screenshot({ path: path.join(outDir, "17-export-before.png") });
  const primaryExport = page.locator(".export-modal .modal-foot .btn-primary");
  if ((await primaryExport.count()) === 0) throw new Error("export modal has no primary action");
  const downloadPromise = page.waitForEvent("download", { timeout: 240000 });
  await primaryExport.click();
  await page.waitForSelector(".export-success", { timeout: 240000 });
  const download = await downloadPromise;
  const savedZip = path.resolve(process.cwd(), "data/tmp/ui-flow-export.zip");
  await fs.mkdir(path.dirname(savedZip), { recursive: true });
  await download.saveAs(savedZip);
  const stat = await fs.stat(savedZip);
  await page.screenshot({ path: path.join(outDir, "18-export-success.png") });
  console.log(`   downloaded: ${download.suggestedFilename()} (${(stat.size / 1024 / 1024).toFixed(2)} MB)`);
  project = await api(page, `/api/projects/${projectId}`);
  console.log(`   export=${project.exportState.status} filename=${project.exportState.filename}`);
  if (project.exportState.status !== "done") throw new Error("export did not finish");
  if (project.exportState.sourceVersion !== project.remix.updatedAt) throw new Error("export bundle is stale");
  const zipRes = await page.request.get(`${BASE}/api/projects/${projectId}/export/download`);
  if (zipRes.status() !== 200) throw new Error("export download endpoint failed");
  console.log("   download endpoint:", zipRes.status(), zipRes.headers()["content-type"]);

  console.log("→ back home");
  await page.locator(".export-modal .modal-close").click();
  await page.locator(".studio-header button[aria-label='返回首页']").click();
  await page.waitForSelector(".home");
  await sleep(600);
  console.log("   recent projects:", await page.locator(".recent-card").count());

  console.log(errors.length ? `ERRORS:\n${errors.join("\n")}` : "no console errors");
  await browser.close();
  if (errors.length) process.exitCode = 1;
  console.log("E2E flow PASSED");
}

await main();
