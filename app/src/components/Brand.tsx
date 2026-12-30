import React from "react";

export function BrandMark({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="brand-mark-svg">
      <rect width="32" height="32" rx="9" fill="#ff5c35" />
      <path d="M8 9h6l4 9 4-9h6L21 24h-6L8 9Z" fill="#0b0b0f" />
      <circle cx="25.5" cy="7.5" r="2.2" fill="#d8ff4f" />
    </svg>
  );
}

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <span className={`brand ${compact ? "brand-compact" : ""}`}>
      <BrandMark size={compact ? 26 : 30} />
      <span className="brand-text">
        <span className="brand-name">ViralForge</span>
        {!compact && <span className="brand-sub">爆款复刻工坊</span>}
      </span>
    </span>
  );
}
