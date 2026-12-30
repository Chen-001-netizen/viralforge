import type {
  BeatPatch,
  CreateProjectResponse,
  HealthInfo,
  JobInfo,
  Project,
  ProjectPatch,
  ProjectSummary,
  RegenerateRequest,
  RemixBrief,
  RemixRequestMode,
} from "../../shared/types.ts";
import type { ModelConnectInput, ModelSettingsPublic } from "../../shared/models.ts";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new Error("无法连接到 ViralForge 服务，请确认后端已启动");
  }
  if (!res.ok) {
    let message = `请求失败（HTTP ${res.status}）`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data?.error) message = data.error;
    } catch {
      /* keep default */
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

function jsonInit(method: string, body?: unknown): RequestInit {
  return {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  };
}

export const api = {
  health: () => request<HealthInfo>("/api/health"),
  getModelSettings: () => request<ModelSettingsPublic>("/api/settings/models"),
  connectModel: (input: ModelConnectInput) => request<ModelSettingsPublic>("/api/settings/models", jsonInit("PUT", input)),
  disconnectModel: () => request<ModelSettingsPublic>("/api/settings/models", { method: "DELETE" }),
  listProjects: () => request<{ projects: ProjectSummary[] }>("/api/projects").then((r) => r.projects),
  getProject: (id: string) => request<Project>(`/api/projects/${encodeURIComponent(id)}`),
  createFromFile: (file: File, opts: { title?: string; referenceText?: string; rights: boolean }) => {
    const form = new FormData();
    form.append("video", file);
    form.append("title", opts.title ?? "");
    form.append("referenceText", opts.referenceText ?? "");
    form.append("rights", String(opts.rights));
    return request<CreateProjectResponse>("/api/projects", { method: "POST", body: form });
  },
  createSample: (opts: { title?: string; referenceText?: string } = {}) =>
    request<CreateProjectResponse>("/api/projects/sample", jsonInit("POST", opts)),
  createFromUrl: (payload: { shareText?: string; url?: string; title?: string; referenceText?: string; rights: boolean }) =>
    request<CreateProjectResponse>(
      "/api/projects/from-url",
      jsonInit("POST", {
        shareText: payload.shareText ?? payload.url ?? "",
        title: payload.title,
        referenceText: payload.referenceText,
        rightsAcknowledgement: payload.rights,
      }),
    ),
  analyze: (id: string) => request<{ ok: boolean }>(`/api/projects/${encodeURIComponent(id)}/analyze`, jsonInit("POST", {})),
  deleteProject: (id: string) => request<{ ok: boolean }>(`/api/projects/${encodeURIComponent(id)}`, { method: "DELETE" }),
  patchProject: (id: string, patch: ProjectPatch) =>
    request<Project>(`/api/projects/${encodeURIComponent(id)}`, jsonInit("PATCH", patch)),
  remix: (id: string, brief: RemixBrief, mode: RemixRequestMode) =>
    request<{ ok: boolean }>(`/api/projects/${encodeURIComponent(id)}/remix`, jsonInit("POST", { brief, mode })),
  regenerateBeat: (id: string, beatId: string, payload: RegenerateRequest) =>
    request<{ jobId: string }>(
      `/api/projects/${encodeURIComponent(id)}/beats/${encodeURIComponent(beatId)}/regenerate`,
      jsonInit("POST", payload),
    ),
  generatePreview: (id: string, beatId: string) =>
    request<{ jobId: string }>(
      `/api/projects/${encodeURIComponent(id)}/beats/${encodeURIComponent(beatId)}/generate-preview`,
      jsonInit("POST", {}),
    ),
  job: (jobId: string) => request<JobInfo>(`/api/jobs/${encodeURIComponent(jobId)}`),
  uploadAsset: (id: string, beatId: string, file: File) => {
    const form = new FormData();
    form.append("image", file);
    form.append("beatId", beatId);
    return request<Project>(`/api/projects/${encodeURIComponent(id)}/upload-asset`, { method: "POST", body: form });
  },
  render: (id: string) => request<{ ok: boolean }>(`/api/projects/${encodeURIComponent(id)}/render`, jsonInit("POST", {})),
  exportProject: (id: string) =>
    request<{ ok: boolean }>(`/api/projects/${encodeURIComponent(id)}/export`, jsonInit("POST", {})),
};

export function mediaUrl(projectId: string, relPath: string | undefined, version?: string): string {
  if (!relPath) return "";
  const encoded = relPath
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");
  return `/media/projects/${encodeURIComponent(projectId)}/${encoded}${version ? `?v=${encodeURIComponent(version)}` : ""}`;
}

export function exportDownloadUrl(projectId: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}/export/download`;
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

export type { BeatPatch };
