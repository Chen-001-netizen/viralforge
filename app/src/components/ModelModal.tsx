import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ClipboardPaste,
  ExternalLink,
  Eye,
  EyeOff,
  Plus,
  ShieldCheck,
} from "lucide-react";
import type { HealthInfo } from "../../../shared/types.ts";
import {
  MODEL_PROVIDERS,
  MODEL_PROVIDER_ORDER,
  type ModelConnectInput,
  type ModelProviderId,
  type ModelSettingsPublic,
} from "../../../shared/models.ts";
import { api, errorMessage } from "../api";
import { ProviderIcon } from "./ProviderIcon";
import { Modal, ModalClose, Spinner, cx } from "./ui";

export interface ModelModalProps {
  open: boolean;
  onClose: () => void;
  health: HealthInfo | null;
  onChanged: () => void | Promise<void>;
  notify?: (text: string, tone?: "ok" | "error" | "info") => void;
}

export function ModelModal({ open, onClose, health, onChanged, notify }: ModelModalProps) {
  const [state, setState] = useState<ModelSettingsPublic | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [view, setView] = useState<"list" | "pick" | "edit">("list");
  const [providerId, setProviderId] = useState<ModelProviderId>("deepseek");
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [model, setModel] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [busy, setBusy] = useState<"test" | "disconnect" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setState(await api.getModelSettings());
    } catch (err) {
      setLoadError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setView("list");
    setApiKey("");
    setError(null);
    setBusy(null);
    setShowKey(false);
    void refresh();
  }, [open, refresh]);

  const connected = Boolean(state?.connected);
  const isEditingConnected = Boolean(connected && state?.providerId === providerId);
  const preset = MODEL_PROVIDERS[providerId];
  const canDisconnect = isEditingConnected && Boolean(state?.fromSettings);

  const beginEdit = (id: ModelProviderId) => {
    const p = MODEL_PROVIDERS[id];
    const same = connected && state?.providerId === id;
    setProviderId(id);
    setBaseUrl(same && state?.baseUrl ? state.baseUrl : p.baseUrl);
    setModel(same && state?.model ? state.model : p.model);
    setApiKey("");
    setShowKey(false);
    setError(null);
    setView("edit");
  };

  const pasteKey = async () => {
    try {
      const text = await navigator.clipboard.readText();
      const line = text
        .split(/\r?\n/)
        .map((s) => s.trim())
        .find(Boolean);
      if (line) setApiKey(line.slice(0, 4000));
      setError(null);
    } catch {
      setError("浏览器没有允许读取剪贴板。请点一下输入框，然后按 Ctrl+V 粘贴。");
    }
  };

  const submit = async () => {
    if (busy) return;
    setError(null);
    const trimmedKey = apiKey.trim();
    if (!trimmedKey && !isEditingConnected) {
      setError("请粘贴 API 密钥（一行即可）。");
      return;
    }
    if (preset.custom && !baseUrl.trim()) {
      setError("请填写接口地址（Base URL）。");
      return;
    }
    if (preset.custom && !model.trim()) {
      setError("请填写模型名称。");
      return;
    }
    setBusy("test");
    try {
      const input: ModelConnectInput = {
        providerId,
        apiKey: trimmedKey || undefined,
        baseUrl: baseUrl.trim() || undefined,
        model: model.trim() || undefined,
      };
      const next = await api.connectModel(input);
      setState(next);
      setApiKey("");
      await onChanged();
      notify?.(`${next.label} 已连接`, "ok");
      setView("list");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const disconnect = async () => {
    if (busy) return;
    if (!window.confirm(`断开 ${state?.label ?? "当前"} 模型连接？断开后仍可使用本地模板与示例素材。`)) return;
    setBusy("disconnect");
    setError(null);
    try {
      const next = await api.disconnectModel();
      setState(next);
      await onChanged();
      notify?.("已断开模型连接", "info");
      setView("list");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal open={open} onClose={onClose} width={620} dismissible={busy === null} labelledBy="model-modal-title" className="model-modal">
      <div className="modal-head">
        <div className="eyebrow">
          <span className="eyebrow-dot" /> MODELS
        </div>
        <h3 id="model-modal-title" className="modal-title">
          模型
        </h3>
        <p className="modal-sub">选一个模型提供商，粘贴一行 API 密钥即可。密钥只保存在本机，不需要改配置文件。</p>
      </div>
      <ModalClose onClose={onClose} disabled={busy !== null} />

      <div className="model-modal-body">
        {view === "list" && (
          <>
            {loadError && (
              <div className="form-error">
                <AlertTriangle size={15} />
                <div>
                  <strong>读取模型设置失败</strong>
                  <span>{loadError}</span>
                </div>
              </div>
            )}
            {loading && !state ? (
              <div className="model-loading">
                <Spinner size={17} /> 正在读取模型连接…
              </div>
            ) : state ? (
              <>
                {connected ? (
                  <div className="model-row connected">
                    <span className="model-row-icon">
                      <ProviderIcon providerId={state.providerId} size={26} />
                    </span>
                    <div className="model-row-main">
                      <div className="model-row-title">
                        {state.label}
                        <span className="model-status">已连接</span>
                      </div>
                      <div className="model-row-sub">
                        {state.model} · {state.baseUrl}
                      </div>
                      <div className="model-row-key">
                        {state.keyHint ? `API 密钥：${state.keyHint}` : ""}
                        {state.keyHint && state.note ? " · " : ""}
                        {state.note ?? ""}
                      </div>
                    </div>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => beginEdit(state.providerId)}>
                      编辑
                    </button>
                  </div>
                ) : (
                  <button type="button" className="model-quick" onClick={() => beginEdit("deepseek")}>
                    <span className="model-row-icon">
                      <ProviderIcon providerId="deepseek" size={28} />
                    </span>
                    <span className="model-quick-main">
                      <strong>连接 DeepSeek</strong>
                      <span>粘贴一行 API 密钥，即可用 AI 改写文案与画面提示词</span>
                    </span>
                    <span className="btn btn-primary btn-sm">连接</span>
                  </button>
                )}

                <button type="button" className="model-add-btn" onClick={() => { setError(null); setView("pick"); }}>
                  <Plus size={15} /> {connected ? "添加 / 切换模型提供商" : "添加模型提供商"}
                </button>
                <div className="model-list-note">
                  {connected
                    ? health?.providers.image.enabled || health?.providers.tts.enabled || health?.providers.asr.enabled
                      ? "当前一次接入一个文本模型；切换会替换当前连接。已配置的生图 / 配音 / 识别继续按 .env 运行。"
                      : "当前一次接入一个文本模型；切换会替换当前连接。生图、配音、识别未配置时自动使用本地演示画面、系统语音和本地节拍。"
                    : "推荐先接 DeepSeek；也支持 OpenAI、通义千问，以及其他 OpenAI 兼容接口。"}
                </div>
              </>
            ) : null}
            <div className="model-footnote">
              <ShieldCheck size={14} />
              <span>
                密钥只保存在本机 <code>data/settings.json</code>，不会显示给其他人，也不会写进导出的工程包。
              </span>
            </div>
          </>
        )}

        {view === "pick" && (
          <>
            <div className="model-step-head">
              <button type="button" className="icon-btn model-back" onClick={() => setView("list")} aria-label="返回">
                <ArrowLeft size={16} />
              </button>
              <div>
                <div className="model-step-title">添加模型提供商</div>
                <div className="model-step-sub">选一个你已经有 API Key 的提供商</div>
              </div>
            </div>
            <div className="model-pick-list">
              {MODEL_PROVIDER_ORDER.map((id) => {
                const p = MODEL_PROVIDERS[id];
                const current = connected && state?.providerId === id;
                return (
                  <button type="button" key={id} className={cx("model-pick-item", current && "current")} onClick={() => beginEdit(id)}>
                    <span className="model-row-icon">
                      <ProviderIcon providerId={id} size={24} />
                    </span>
                    <span className="pick-main">
                      <span className="model-pick-name">
                        {p.label}
                        {id === "deepseek" && <span className="model-pick-badge">推荐</span>}
                        {current && <span className="model-pick-badge">当前使用</span>}
                      </span>
                      <span className="model-pick-desc">{p.description}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        )}

        {view === "edit" && (
          <>
            <div className="model-step-head">
              <button
                type="button"
                className="icon-btn model-back"
                onClick={() => {
                  setError(null);
                  setView(state?.connected ? "list" : "pick");
                }}
                aria-label="返回"
                disabled={busy !== null}
              >
                <ArrowLeft size={16} />
              </button>
              <span className="model-row-icon">
                <ProviderIcon providerId={providerId} size={24} />
              </span>
              <div className="model-edit-title">
                <strong>{preset.label}</strong>
                <span>{preset.description}</span>
              </div>
            </div>

            <div className="model-edit-body">
              <label className="field">
                <span className="field-label">
                  API 密钥
                  <span className="field-hint">{isEditingConnected ? "留空则沿用已保存的密钥" : "一行即可，粘贴后自动验证"}</span>
                </span>
                <div className="model-key-input">
                  <input
                    type={showKey ? "text" : "password"}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void submit();
                    }}
                    placeholder={isEditingConnected ? "已保存（留空不修改；粘贴新密钥可更换）" : preset.keyPlaceholder}
                    disabled={busy !== null}
                    autoComplete="off"
                    spellCheck={false}
                    autoFocus
                    aria-label="API 密钥"
                  />
                  <button type="button" className="model-key-btn" onClick={() => void pasteKey()} disabled={busy !== null}>
                    <ClipboardPaste size={13} /> 粘贴
                  </button>
                  <button
                    type="button"
                    className="model-key-btn icon"
                    onClick={() => setShowKey((v) => !v)}
                    title={showKey ? "隐藏密钥" : "显示密钥"}
                    aria-label={showKey ? "隐藏密钥" : "显示密钥"}
                    disabled={busy !== null}
                  >
                    {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
              </label>
              {preset.apiKeyUrl && (
                <div className="model-key-help">
                  <a href={preset.apiKeyUrl} target="_blank" rel="noreferrer">
                    {preset.apiKeyLinkLabel ?? "去获取 API Key"} <ExternalLink size={11} />
                  </a>
                </div>
              )}

              <details className="model-advanced" open={providerId === "custom"} key={providerId}>
                <summary>高级设置（接口地址、模型名称）</summary>
                <div className="model-advanced-body">
                  <label className="field">
                    <span className="field-label">接口地址（Base URL）</span>
                    <input
                      type="text"
                      value={baseUrl}
                      onChange={(e) => setBaseUrl(e.target.value)}
                      placeholder="https://.../v1"
                      spellCheck={false}
                      disabled={busy !== null}
                      autoComplete="off"
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">
                      模型名称
                      {providerId === "deepseek" && <span className="field-hint">默认 deepseek-chat，也可填 deepseek-reasoner</span>}
                    </span>
                    <input
                      type="text"
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                      placeholder={preset.model || "例如 deepseek-chat"}
                      spellCheck={false}
                      disabled={busy !== null}
                      autoComplete="off"
                    />
                  </label>
                </div>
              </details>

              {error && (
                <div className="form-error">
                  <AlertTriangle size={15} />
                  <div>
                    <strong>无法连接</strong>
                    <span>{error}</span>
                  </div>
                </div>
              )}

              <div className="model-form-actions">
                {canDisconnect ? (
                  <button type="button" className="model-danger-btn" onClick={() => void disconnect()} disabled={busy !== null}>
                    {busy === "disconnect" ? "正在断开…" : "断开连接"}
                  </button>
                ) : (
                  <span className="model-env-note">
                    {isEditingConnected && !state?.fromSettings ? "当前连接来自 .env / 环境变量" : ""}
                  </span>
                )}
                <div className="right">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setError(null);
                      setView("list");
                    }}
                    disabled={busy !== null}
                  >
                    取消
                  </button>
                  <button type="button" className="btn btn-primary" onClick={() => void submit()} disabled={busy !== null}>
                    {busy === "test" ? <Spinner size={15} /> : null}
                    {busy === "test" ? "正在验证连接…" : isEditingConnected ? "保存并测试" : "连接并测试"}
                  </button>
                </div>
              </div>
              <div className="model-list-note">只接入文本模型用于拆解和改写文案；生图、配音、识别未配置时自动使用本地能力。</div>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
