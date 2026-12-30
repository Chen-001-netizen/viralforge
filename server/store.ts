import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.ts";
import type { Project, ProjectSummary } from "../shared/types.ts";

const cache = new Map<string, Project>();

export function assertProjectId(id: string): void {
  if (!/^[a-zA-Z0-9_-]{4,48}$/.test(id)) {
    throw new HttpError(400, "无效的项目 ID");
  }
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function newProjectId(): string {
  return `p${Date.now().toString(36)}${crypto.randomBytes(3).toString("hex")}`;
}

export function projectsRoot(): string {
  return path.join(config.dataDir, "projects");
}

export function exportsRoot(): string {
  return path.join(config.dataDir, "exports");
}

export function projectDir(id: string): string {
  assertProjectId(id);
  return path.join(projectsRoot(), id);
}

/** Resolve a project-relative path and refuse to leave the project folder. */
export function resolveInProject(id: string, rel: string): string {
  const root = path.resolve(projectDir(id));
  const target = path.resolve(root, rel);
  if (target !== root && !target.startsWith(root + path.sep)) {
    throw new HttpError(400, "非法的文件路径");
  }
  return target;
}

export async function ensureDataDirs(): Promise<void> {
  await Promise.all([
    fs.mkdir(projectsRoot(), { recursive: true }),
    fs.mkdir(path.join(config.dataDir, "tmp"), { recursive: true }),
    fs.mkdir(exportsRoot(), { recursive: true }),
  ]);
}

export async function saveProject(project: Project): Promise<void> {
  project.updatedAt = new Date().toISOString();
  const dir = projectDir(project.id);
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, "project.json");
  const tmp = path.join(dir, `project.json.${process.pid}.${Date.now()}.tmp`);
  await fs.writeFile(tmp, JSON.stringify(project, null, 2), "utf8");
  try {
    await fs.rename(tmp, file);
  } catch {
    await fs.rm(tmp, { force: true });
    await fs.writeFile(file, JSON.stringify(project, null, 2), "utf8");
  }
  cache.set(project.id, project);
}

export async function getProject(id: string): Promise<Project | undefined> {
  assertProjectId(id);
  const hit = cache.get(id);
  if (hit) return hit;
  try {
    const raw = await fs.readFile(path.join(projectDir(id), "project.json"), "utf8");
    const project = JSON.parse(raw) as Project;
    cache.set(id, project);
    return project;
  } catch (err: any) {
    if (err?.code === "ENOENT") return undefined;
    throw err;
  }
}

export async function requireProject(id: string): Promise<Project> {
  const project = await getProject(id);
  if (!project) throw new HttpError(404, "项目不存在或已被删除");
  return project;
}

export async function listProjectSummaries(): Promise<ProjectSummary[]> {
  let names: string[] = [];
  try {
    names = await fs.readdir(projectsRoot());
  } catch {
    return [];
  }
  const summaries: ProjectSummary[] = [];
  for (const name of names) {
    const project = await getProject(name).catch(() => undefined);
    if (!project) continue;
    const beats = project.remix.beats;
    const thumbBeat = beats.find((b) => b.asset);
    const refThumb = project.reference.beats[0];
    const thumb = thumbBeat?.asset?.path ?? refThumb?.keyframe;
    const thumbVersion = thumbBeat?.asset?.updatedAt ?? project.updatedAt;
    summaries.push({
      id: project.id,
      title: project.title,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
      durationSec: beats.length ? beats[beats.length - 1].endSec : project.source.durationSec,
      aspect: project.source.aspect,
      analysisStatus: project.analysis.status,
      remixStatus: project.remix.status,
      mode: project.remix.mode,
      thumb,
      thumbVersion,
    });
  }
  summaries.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  return summaries;
}

export async function deleteProject(id: string): Promise<void> {
  assertProjectId(id);
  cache.delete(id);
  await fs.rm(projectDir(id), { recursive: true, force: true });
  await fs.rm(path.join(exportsRoot(), id), { recursive: true, force: true });
}

export function projectMediaUrl(id: string, rel: string, version?: string): string {
  const encoded = rel
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");
  return `/media/projects/${id}/${encoded}${version ? `?v=${encodeURIComponent(version)}` : ""}`;
}
