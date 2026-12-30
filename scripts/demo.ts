/**
 * End-to-end CLI demo: sample video → analysis → local remix → preview →
 * editable export bundle. No API keys required.
 *
 * Usage: pnpm demo
 */
import fs from "node:fs/promises";
import path from "node:path";
import { createSampleProject } from "../server/ingest.ts";
import { runAnalysis } from "../server/analysis.ts";
import { runRemix } from "../server/remix.ts";
import { runRender } from "../server/render.ts";
import { runExport, getExportZipPath } from "../server/export.ts";
import { config } from "../server/config.ts";
import type { RemixBrief } from "../shared/types.ts";

const brief: RemixBrief = {
  topic: "AI 爆款视频复刻工具",
  audience: "想做短视频的内容创作者",
  sellingPoints:
    "一键拆解爆款节奏\n把结构改写成原创脚本\n导出可继续编辑的 Remotion 工程",
  tone: "干脆、有冲击力",
  cta: "开源项目，点个 Star 支持一下",
};

function log(scope: string) {
  let last = "";
  return (stage: string, pct: number) => {
    const line = `${stage} ${pct}%`;
    if (line !== last) {
      last = line;
      console.log(`  [${scope}] ${line}`);
    }
  };
}

async function main(): Promise<void> {
  const started = Date.now();
  console.log("\nViralForge demo — 示例视频一键复刻");
  console.log("─".repeat(56));

  console.log("1/5 创建示例项目");
  const project = await createSampleProject({});
  console.log(`  项目 ${project.id} · ${project.source.width}x${project.source.height} · ${project.source.durationSec}s`);

  console.log("2/5 拆解参考视频");
  await runAnalysis(project, log("analysis"));
  console.log(`  ${project.reference.beats.length} 个镜头 · ${project.analysis.summary}`);
  for (const beat of project.reference.beats) {
    console.log(
      `    ${String(beat.index + 1).padStart(2, "0")} ${beat.role.padEnd(8)} ${(beat.startSec).toFixed(2)}–${beat.endSec.toFixed(2)}s  ${beat.originalText || "（无口播文案）"}`,
    );
  }

  console.log("3/5 用本地模板焕新成片");
  await runRemix(project, brief, "local", log("remix"));
  for (const beat of project.remix.beats) {
    console.log(
      `    ${String(beat.index + 1).padStart(2, "0")} ${beat.headline.replace(/\n/g, " / ")}  「${beat.narration}」`,
    );
  }
  if (project.remix.warnings.length) console.log(`  警告：${project.remix.warnings.join(" | ")}`);

  console.log("4/5 渲染压平预览");
  await runRender(project, log("render"));
  console.log(`  ${path.join("data/projects", project.id, project.render.previewPath ?? "")}`);

  console.log("5/5 导出可编辑工程包");
  await runExport(project, log("export"));
  const zip = await getExportZipPath(project);
  console.log("");
  console.log("完成 ✔");
  console.log(`  项目目录   ${path.join(config.dataDir, "projects", project.id)}`);
  console.log(`  工程包     ${zip ?? "（未找到）"}`);
  const stat = zip ? await fs.stat(zip).catch(() => undefined) : undefined;
  if (stat) console.log(`  大小       ${(stat.size / 1024 / 1024).toFixed(2)} MB`);
  console.log(`  耗时       ${((Date.now() - started) / 1000).toFixed(1)}s`);
  console.log("");
  console.log("启动工作室：pnpm dev  或  pnpm build && pnpm start");
}

await main();
