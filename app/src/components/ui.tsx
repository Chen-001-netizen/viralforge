import React, { useEffect } from "react";
import { createPortal } from "react-dom";
import { Check, Circle, LoaderCircle, X } from "lucide-react";
import { ROLE_META, type StepDef, stepIndex } from "../../../shared/meta.ts";
import type { BeatRole } from "../../../shared/types.ts";

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export function Spinner({ size = 16, className }: { size?: number; className?: string }) {
  return <LoaderCircle size={size} className={cx("spin", className)} aria-hidden="true" />;
}

export function RoleChip({ role, label, active }: { role: BeatRole; label?: string; active?: boolean }) {
  const meta = ROLE_META[role];
  return (
    <span
      className={cx("role-chip", active && "role-chip-active")}
      style={{ color: meta.color, borderColor: `${meta.color}55`, background: `${meta.color}16` }}
    >
      <i style={{ background: meta.color }} />
      {label ?? meta.label}
    </span>
  );
}

export function ProgressBar({ value, tone = "accent" }: { value: number; tone?: "accent" | "lime" | "violet" }) {
  return (
    <div className={cx("progress", `progress-${tone}`)} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value)}>
      <div className="progress-fill" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

export function StepList({
  steps,
  progress,
  status,
}: {
  steps: StepDef[];
  progress: number;
  status: "pending" | "running" | "done" | "failed" | "none";
}) {
  const done = status === "done";
  const active = stepIndex(steps, progress, done);
  const failed = status === "failed";
  return (
    <ol className="step-list">
      {steps.map((step, i) => {
        const isDone = done || i < active;
        const isActive = !done && i === active;
        return (
          <li key={step.label} className={cx("step-item", isDone && "done", isActive && "active", isActive && failed && "failed")}>
            <span className="step-icon">
              {isDone ? <Check size={14} strokeWidth={3} /> : isActive ? <LoaderCircle size={15} className={failed ? "" : "spin"} /> : <Circle size={9} />}
            </span>
            <span className="step-text">
              <span className="step-label">{step.label}</span>
              <span className="step-detail">{step.detail}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function Modal({
  open,
  onClose,
  children,
  width = 720,
  dismissible = true,
  className,
  labelledBy,
}: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  width?: number;
  dismissible?: boolean;
  className?: string;
  labelledBy?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && dismissible) onClose();
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, dismissible, onClose]);
  if (!open) return null;
  return createPortal(
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && dismissible) onClose();
      }}
    >
      <div className={cx("modal-panel", className)} style={{ width: `min(${width}px, calc(100vw - 32px))` }} role="dialog" aria-modal="true" aria-labelledby={labelledBy}>
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function ModalClose({ onClose, disabled }: { onClose: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="modal-close icon-btn" onClick={onClose} disabled={disabled} aria-label="关闭">
      <X size={18} />
    </button>
  );
}

export function FieldLabel({ children, hint }: { children: React.ReactNode; hint?: string }) {
  return (
    <span className="field-label">
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </span>
  );
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

export function IconBubble({ color = "#ff5c35", children }: { color?: string; children: React.ReactNode }) {
  return (
    <span className="icon-bubble" style={{ color, background: `${color}16`, borderColor: `${color}33` }}>
      {children}
    </span>
  );
}
