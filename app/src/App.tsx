import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import type { HealthInfo, Project, ProjectSummary } from "../../shared/types.ts";
import { api, errorMessage } from "./api";
import { Home } from "./components/Home";
import { Studio } from "./components/Studio";
import { ModelModal } from "./components/ModelModal";
import { cx } from "./components/ui";

type View = { name: "home" } | { name: "studio"; projectId: string };
type ToastTone = "ok" | "error" | "info";
interface ToastData {
  id: number;
  text: string;
  tone: ToastTone;
}

function parseHash(): string | null {
  const m = window.location.hash.match(/^#\/p\/([a-zA-Z0-9_-]+)$/);
  return m ? m[1] : null;
}

export default function App() {
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [view, setView] = useState<View>({ name: "home" });
  const [project, setProject] = useState<Project | null>(null);
  const [loadingProject, setLoadingProject] = useState(false);
  const [providerOpen, setProviderOpen] = useState(false);
  const [toast, setToast] = useState<ToastData | null>(null);
  const viewRef = useRef(view);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  const notify = useCallback((text: string, tone: ToastTone = "info") => {
    setToast({ id: Date.now() + Math.random(), text, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const refreshProjects = useCallback(async () => {
    try {
      setProjects(await api.listProjects());
    } catch {
      /* keep the old list if the backend is briefly unavailable */
    }
  }, []);

  const refreshHealth = useCallback(async () => {
    try {
      setHealth(await api.health());
    } catch {
      /* ignore */
    }
  }, []);

  const openProject = useCallback(
    async (id: string, pushHistory = true) => {
      if (pushHistory && window.location.hash !== `#/p/${id}`) {
        window.history.pushState({ projectId: id }, "", `#/p/${id}`);
      }
      setView({ name: "studio", projectId: id });
      setProject((prev) => (prev && prev.id === id ? prev : null));
      setLoadingProject(true);
      try {
        const fresh = await api.getProject(id);
        setProject(fresh);
      } catch (err) {
        notify(`打开工程失败：${errorMessage(err)}`, "error");
        setView({ name: "home" });
        setProject(null);
        if (window.location.hash.startsWith("#/p/")) window.history.replaceState(null, "", "#/");
        void refreshProjects();
      } finally {
        setLoadingProject(false);
      }
    },
    [notify, refreshProjects],
  );

  const goHome = useCallback(() => {
    if (window.location.hash !== "#/") window.history.pushState(null, "", "#/");
    setView({ name: "home" });
    setProject(null);
    setLoadingProject(false);
    void refreshProjects();
    void refreshHealth();
    window.scrollTo({ top: 0 });
  }, [refreshHealth, refreshProjects]);

  // Initial load: environment + projects + deep link.
  useEffect(() => {
    void refreshHealth();
    void refreshProjects();
    const id = parseHash();
    if (id) void openProject(id, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Browser back / forward.
  useEffect(() => {
    const onPop = () => {
      const id = parseHash();
      const current = viewRef.current;
      if (id) {
        if (current.name !== "studio" || current.projectId !== id) void openProject(id, false);
      } else {
        setView({ name: "home" });
        setProject(null);
        setLoadingProject(false);
        void refreshProjects();
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [openProject, refreshProjects]);

  // Poll while a background task is running.
  const busy = Boolean(
    project &&
      (project.analysis.status === "pending" ||
        project.analysis.status === "running" ||
        project.remix.status === "pending" ||
        project.remix.status === "running" ||
        project.render.status === "running" ||
        project.exportState.status === "running"),
  );
  useEffect(() => {
    if (!project || !busy) return;
    let cancelled = false;
    const id = project.id;
    const timer = window.setInterval(async () => {
      try {
        const fresh = await api.getProject(id);
        if (!cancelled) setProject((prev) => (prev && prev.id === fresh.id ? fresh : prev));
      } catch {
        /* transient network error — keep the current state and retry */
      }
    }, 750);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [project?.id, project?.analysis.status, project?.remix.status, project?.render.status, project?.exportState.status, busy]);

  const refreshProject = useCallback(async () => {
    const current = viewRef.current;
    if (current.name !== "studio") return;
    const fresh = await api.getProject(current.projectId);
    setProject((prev) => (prev && prev.id === fresh.id ? fresh : prev));
  }, []);

  const openProviders = useCallback(() => {
    setProviderOpen(true);
    void refreshHealth();
  }, [refreshHealth]);

  const handleDeleteProject = async (id: string) => {
    try {
      await api.deleteProject(id);
      notify("工程已删除", "ok");
      await refreshProjects();
    } catch (err) {
      notify(`删除失败：${errorMessage(err)}`, "error");
    }
  };

  return (
    <div className="app">
      {view.name === "home" ? (
        <Home
          health={health}
          projects={projects}
          onOpenProject={(id) => void openProject(id)}
          onCreated={(id) => void openProject(id)}
          onShowProviders={openProviders}
          onDeleteProject={(id) => void handleDeleteProject(id)}
          refreshProjects={() => void refreshProjects()}
          notify={notify}
        />
      ) : (
        <Studio
          project={project}
          projectId={view.projectId}
          loading={loadingProject}
          health={health}
          onBack={goHome}
          onProjectUpdate={setProject}
          onRefreshProject={refreshProject}
          notify={notify}
          onShowProviders={openProviders}
        />
      )}

      <ModelModal
        open={providerOpen}
        onClose={() => setProviderOpen(false)}
        health={health}
        onChanged={refreshHealth}
        notify={notify}
      />

      {toast && (
        <div className={cx("toast", `toast-${toast.tone}`)} role="status" key={toast.id}>
          {toast.tone === "ok" ? <CheckCircle2 size={16} /> : toast.tone === "error" ? <AlertTriangle size={16} /> : <Info size={16} />}
          <span>{toast.text}</span>
          <button type="button" className="toast-close" onClick={() => setToast(null)} aria-label="关闭提示">
            <X size={13} />
          </button>
        </div>
      )}
    </div>
  );
}
