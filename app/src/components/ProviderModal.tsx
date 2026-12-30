import React from "react";
import {
  AudioLines,
  CheckCircle2,
  CircleDashed,
  Image as ImageIcon,
  KeyRound,
  Mic,
  MonitorSpeaker,
  Sparkles,
  Terminal,
  Type,
} from "lucide-react";
import type { HealthInfo } from "../../../shared/types.ts";
import { Modal, ModalClose, cx } from "./ui";

function StatusPill({ on, onText = "已连接", offText = "未配置" }: { on: boolean; onText?: string; offText?: string }) {
  return (
    <span className={cx("status-pill", on && "on")}>
      {on ? <CheckCircle2 size={12} /> : <CircleDashed size={12} />}
      {on ? onText : offText}
    </span>
  );
}

export function ProviderModal({ open, onClose, health }: { open: boolean; onClose: () => void; health: HealthInfo | null }) {
  const p = health?.providers;
  const rows = [
    {
      icon: <Type size={16} />,
      color: "#ff5c35",
      label: "文本 · 视觉理解",
      desc: "逐镜拆解画面、按需改写文案与画面提示词（视觉能力需多模态模型）",
      on: Boolean(p?.llm.enabled),
      model: p?.llm.model,
      baseUrl: p?.llm.baseUrl,
    },
    {
      icon: <ImageIcon size={16} />,
      color: "#d8ff4f",
      label: "画面生成",
      desc: "按镜头提示词生成背景图；未配置或失败时回退本地演示画面",
      on: Boolean(p?.image.enabled),
      model: p?.image.model,
      baseUrl: p?.image.baseUrl,
      extra: p?.image.size ? `尺寸 ${p.image.size}` : "",
    },
    {
      icon: <Mic size={16} />,
      color: "#8b7cff",
      label: "语音合成（TTS）",
      desc: "朗读每个镜头的口播；失败时自动尝试本机系统语音",
      on: Boolean(p?.tts.enabled),
      model: p?.tts.model,
      baseUrl: p?.tts.baseUrl,
      extra: p?.tts.voice ? `音色 ${p.tts.voice}` : "",
    },
    {
      icon: <AudioLines size={16} />,
      color: "#4dd6c1",
      label: "语音识别（ASR）",
      desc: "从参考视频提取口播文案；也可以在上传时直接粘贴参考文案",
      on: Boolean(p?.asr.enabled),
      model: p?.asr.model,
      baseUrl: p?.asr.baseUrl,
    },
    {
      icon: <MonitorSpeaker size={16} />,
      color: "#ffb347",
      label: "本地系统语音（Windows SAPI）",
      desc: "无需密钥的离线配音兜底；在 Windows 上自动探测中文语音",
      on: Boolean(p?.localTts.available),
      model: p?.localTts.voice,
      baseUrl: undefined,
      extra: p?.localTts.culture ?? "",
      onText: "可用",
      offText: "不可用",
    },
  ];
  const envText = `# 复制到项目根目录 .env，然后重启服务
# 任意 OpenAI 兼容网关都可以（图片 / TTS / ASR 默认复用这组地址与密钥）
REPLICA_LLM_BASE_URL=https://api.openai.com/v1
REPLICA_LLM_API_KEY=sk-...
REPLICA_LLM_MODEL=gpt-4o-mini

# 可选：单独指定其他能力（留空则复用上面的地址与密钥）
REPLICA_IMAGE_MODEL=gpt-image-1
REPLICA_IMAGE_SIZE=1024x1536
REPLICA_TTS_MODEL=tts-1
REPLICA_TTS_VOICE=alloy
REPLICA_ASR_MODEL=whisper-1

# 无密钥也能用的本地能力
REPLICA_LOCAL_TTS=auto       # auto | on | off
REPLICA_LOCAL_BGM=on         # 本地合成节拍底乐（占位）
REPLICA_SCENE_THRESHOLD=0.1  # 镜头切换灵敏度，繁忙画面可调高到 0.2~0.3`;

  return (
    <Modal open={open} onClose={onClose} width={760} labelledBy="provider-modal-title" className="provider-modal">
      <div className="modal-head">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-dot" /> PROVIDERS
          </div>
          <h3 id="provider-modal-title" className="modal-title">
            模型配置 <span className="modal-title-soft">（可选）</span>
          </h3>
          <p className="modal-sub">
            ViralForge 不绑定任何厂商。不配置也能用本地模板 + 演示画面跑通全流程；接入任意 OpenAI 兼容服务后，解锁真实的 AI 文案、生图、配音与识别。
          </p>
        </div>
        <ModalClose onClose={onClose} />
      </div>
      <div className="provider-modal-body">
        <div className="provider-rows">
          {rows.map((row) => (
            <div className="provider-row" key={row.label}>
              <span className="provider-icon" style={{ color: row.color, background: `${row.color}14`, borderColor: `${row.color}2e` }}>
                {row.icon}
              </span>
              <div className="provider-copy">
                <div className="provider-name">
                  {row.label}
                  <StatusPill on={row.on} onText={row.onText} offText={row.offText} />
                </div>
                <div className="provider-desc">{row.desc}</div>
                {row.on && (
                  <div className="provider-detail">
                    {row.model && <code>{row.model}</code>}
                    {row.extra && <span>{row.extra}</span>}
                    {row.baseUrl && <span className="provider-url">{row.baseUrl}</span>}
                  </div>
                )}
                {!row.on && row.label.startsWith("文本") && (
                  <div className="provider-detail muted">
                    当前使用本地启发式拆解与模板文案；设置 <code>REPLICA_LLM_*</code> 后启用 AI。
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="env-block">
          <div className="env-head">
            <span>
              <Terminal size={14} /> .env 示例
            </span>
            <span className="env-safe">
              <KeyRound size={12} /> 密钥只留在本机，不会写进导出包
            </span>
          </div>
          <pre>{envText}</pre>
        </div>
        <div className="provider-note">
          <Sparkles size={14} />
          <span>
            图片、TTS、ASR 默认复用文本模型的地址与密钥；如果你接的是仅支持文本的网关（例如只提供对话接口），生图 / 配音失败会自动回退到本地演示画面 / 系统语音，不会阻断生成。
          </span>
        </div>
      </div>
      <div className="modal-foot">
        <span className="foot-note">修改 .env 后需要重启后端（pnpm dev / pnpm start）。</span>
        <button type="button" className="btn btn-primary" onClick={onClose}>
          知道了
        </button>
      </div>
    </Modal>
  );
}
