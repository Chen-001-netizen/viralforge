import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  MODEL_PROVIDERS,
  MODEL_PROVIDER_ORDER,
  inferProviderId,
  maskApiKey,
  providerSupportsVision,
} from "../shared/models.ts";
import { connectModel } from "../server/settings.ts";

test("provider catalog has valid simple-connect defaults", () => {
  assert.deepEqual(MODEL_PROVIDER_ORDER, ["deepseek", "openai", "qwen", "custom"]);
  for (const id of MODEL_PROVIDER_ORDER) {
    const p = MODEL_PROVIDERS[id];
    assert.equal(p.id, id);
    assert.ok(p.label.length > 0);
    assert.ok(p.description.length > 0);
    assert.ok(p.keyPlaceholder.length > 0);
    if (id !== "custom") {
      assert.match(p.baseUrl, /^https:\/\//);
      assert.ok(p.model.length > 0);
    }
  }
  assert.equal(MODEL_PROVIDERS.deepseek.baseUrl, "https://api.deepseek.com/v1");
  assert.equal(MODEL_PROVIDERS.deepseek.model, "deepseek-chat");
  assert.equal(MODEL_PROVIDERS.deepseek.vision, false);
  assert.match(MODEL_PROVIDERS.deepseek.apiKeyUrl ?? "", /platform\.deepseek\.com/);
  assert.equal(MODEL_PROVIDERS.openai.vision, true);
});

test("provider icon assets referenced by presets exist", () => {
  for (const id of ["deepseek", "qwen"] as const) {
    const icon = MODEL_PROVIDERS[id].icon;
    assert.ok(icon, `${id} should have an icon`);
    const file = path.join(process.cwd(), "app", "public", icon!.replace(/^\//, ""));
    assert.ok(fs.existsSync(file), `missing icon file ${file}`);
    assert.ok(fs.statSync(file).size > 500);
  }
});

test("provider inference, vision capability and key masking", () => {
  assert.equal(inferProviderId("https://api.deepseek.com/v1"), "deepseek");
  assert.equal(inferProviderId("https://api.openai.com/v1"), "openai");
  assert.equal(inferProviderId("https://dashscope.aliyuncs.com/compatible-mode/v1"), "qwen");
  assert.equal(inferProviderId("http://127.0.0.1:11434/v1", "deepseek-chat"), "deepseek");
  assert.equal(inferProviderId("http://127.0.0.1:11434/v1", "llama3"), "custom");
  assert.equal(providerSupportsVision("deepseek", "deepseek-chat"), false);
  assert.equal(providerSupportsVision("deepseek", "deepseek-reasoner"), false);
  assert.equal(providerSupportsVision("openai", "gpt-4o-mini"), true);
  assert.equal(providerSupportsVision("qwen", "qwen-plus"), false);
  assert.equal(providerSupportsVision("qwen", "qwen-vl-plus"), true);
  assert.equal(providerSupportsVision("custom", "llama3-vision"), true);
  assert.equal(providerSupportsVision("custom", "deepseek-chat"), false);
  assert.equal(maskApiKey("sk-1234567890abcdef"), "sk-••••cdef");
  assert.equal(maskApiKey("short"), "••••••");
  assert.equal(maskApiKey(""), undefined);
});

test("connectModel validates input locally before any network call", async () => {
  await assert.rejects(() => connectModel({ providerId: "unknown" as any, apiKey: "x" }), /请选择要连接的模型提供商/);
  await assert.rejects(() => connectModel({ providerId: "custom", apiKey: "", baseUrl: "", model: "" }), /请填写接口地址/);
  await assert.rejects(() => connectModel({ providerId: "custom", apiKey: "x", baseUrl: "ftp://example.com", model: "m" }), /只支持 http/);
  await assert.rejects(() => connectModel({ providerId: "custom", apiKey: "x", baseUrl: "https://example.com/v1", model: "" }), /请填写模型名称/);
  await assert.rejects(() => connectModel({ providerId: "deepseek" }), /请粘贴 API 密钥/);
  await assert.rejects(
    () => connectModel({ providerId: "deepseek", apiKey: "sk-line1\nsk-line2" }),
    /应为一行文本/,
  );
});
