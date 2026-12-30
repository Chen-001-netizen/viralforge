import React from "react";
import { Plug } from "lucide-react";
import { MODEL_PROVIDERS, type ModelProviderId } from "../../../shared/models.ts";
import { cx } from "./ui";

/** Small brand mark for a connected model provider. */
export function ProviderIcon({
  providerId,
  size = 20,
  className,
}: {
  providerId?: string | null;
  size?: number;
  className?: string;
}) {
  const id: ModelProviderId = providerId && providerId in MODEL_PROVIDERS ? (providerId as ModelProviderId) : "custom";
  const style = { width: size, height: size };
  if (id === "deepseek" || id === "qwen") {
    return (
      <img
        src={MODEL_PROVIDERS[id].icon}
        width={size}
        height={size}
        alt={MODEL_PROVIDERS[id].label}
        className={cx("provider-icon-img", className)}
        draggable={false}
      />
    );
  }
  if (id === "openai") {
    return (
      <span className={cx("provider-icon-badge openai", className)} style={style} role="img" aria-label="OpenAI">
        <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
          <g fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
            <path d="M12 4.2c2.2 0 4 1.6 4 3.8 0 1-.4 1.9-1.1 2.6" />
            <path d="M19.2 12c0 2.2-1.6 4-3.8 4-1 0-1.9-.4-2.6-1.1" />
            <path d="M12 19.8c-2.2 0-4-1.6-4-3.8 0-1 .4-1.9 1.1-2.6" />
            <path d="M4.8 12c0-2.2 1.6-4 3.8-4 1 0 1.9.4 2.6 1.1" />
            <circle cx="12" cy="12" r="2.1" />
          </g>
        </svg>
      </span>
    );
  }
  return (
    <span className={cx("provider-icon-badge custom", className)} style={style} aria-hidden="true">
      <Plug size={Math.round(size * 0.58)} />
    </span>
  );
}
