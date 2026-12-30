import crypto from "node:crypto";
import type { JobInfo } from "../shared/types.ts";

const jobs = new Map<string, JobInfo>();

export function createJob(projectId: string, type: JobInfo["type"]): JobInfo {
  const job: JobInfo = {
    id: `j${Date.now().toString(36)}${crypto.randomBytes(3).toString("hex")}`,
    projectId,
    type,
    status: "running",
    progress: 0,
    stage: "排队中",
    createdAt: new Date().toISOString(),
  };
  jobs.set(job.id, job);
  // Keep memory bounded in a long-running local studio.
  if (jobs.size > 200) {
    const oldest = [...jobs.values()].sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))[0];
    if (oldest && oldest.status !== "running") jobs.delete(oldest.id);
  }
  return job;
}

export function getJob(id: string): JobInfo | undefined {
  return jobs.get(id);
}

export function updateJob(id: string, patch: Partial<JobInfo>): void {
  const job = jobs.get(id);
  if (!job) return;
  Object.assign(job, patch);
}

export function runJob(job: JobInfo, work: (progress: (stage: string, pct: number) => void) => Promise<void>): void {
  void (async () => {
    try {
      await work((stage, progress) => updateJob(job.id, { stage, progress }));
      updateJob(job.id, { status: "done", progress: 100, stage: "完成", completedAt: new Date().toISOString() });
    } catch (err: any) {
      updateJob(job.id, {
        status: "failed",
        stage: "失败",
        error: err?.message ? String(err.message) : "未知错误",
        completedAt: new Date().toISOString(),
      });
    }
  })();
}

export function hasRunningJob(projectId: string, type: JobInfo["type"]): boolean {
  for (const job of jobs.values()) {
    if (job.projectId === projectId && job.type === type && job.status === "running") return true;
  }
  return false;
}
