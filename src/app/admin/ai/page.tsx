"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Edit3,
  KeyRound,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Save,
  ShieldAlert,
  Sparkles,
  Star,
  Trash2,
  Wifi,
  X,
} from "lucide-react";
import type {
  AdminAiPromptRecord,
  AdminAiPromptTestResult,
  AdminLlmModelRecord,
  AdminLlmModelTestResult,
  MembershipTier,
  WorkbenchTemplateId,
  WorkbenchTemplatePreset,
} from "@/types/template";
import { apiFetch } from "@/lib/api-client";
import { useAuth } from "@/contexts/AuthContext";
import { ThemedSelect } from "@/components/ThemedSelect";
import { formatFullDateTime, formatRelativeTime } from "@/lib/time-format";

interface ModelFormState {
  id: number | null;
  name: string;
  provider_label: string;
  base_url: string;
  api_key: string;
  has_existing_key: boolean;
  api_key_masked: string;
  model_id: string;
  min_membership_tier: MembershipTier;
  is_enabled: boolean;
  is_default: boolean;
  sort_order: number;
  timeout_seconds: number;
  description: string;
}

const EMPTY_FORM: ModelFormState = {
  id: null,
  name: "",
  provider_label: "OpenAI 兼容",
  base_url: "https://api.openai.com/v1",
  api_key: "",
  has_existing_key: false,
  api_key_masked: "",
  model_id: "gpt-4o-mini",
  min_membership_tier: "free",
  is_enabled: true,
  is_default: false,
  sort_order: 100,
  timeout_seconds: 25,
  description: "",
};

export default function AdminAiConfigPage() {
  const { hasPermission } = useAuth();
  const [models, setModels] = useState<AdminLlmModelRecord[]>([]);
  const [prompts, setPrompts] = useState<AdminAiPromptRecord[]>([]);
  const [templates, setTemplates] = useState<WorkbenchTemplatePreset[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);

  // 模型弹窗与在线测试状态
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<ModelFormState>(EMPTY_FORM);
  const [savingModel, setSavingModel] = useState(false);
  const [testingModelId, setTestingModelId] = useState<number | null>(null);
  const [testingModal, setTestingModal] = useState(false);
  const [modalTestResult, setModalTestResult] =
    useState<AdminLlmModelTestResult | null>(null);

  // 提示词编辑与一键测试状态
  const [activePromptKey, setActivePromptKey] = useState<
    "script_writer" | "scene_storyboard"
  >("script_writer");
  const [promptDrafts, setPromptDrafts] = useState<Record<string, string>>({});
  const [savingPrompt, setSavingPrompt] = useState(false);
  const [testTopic, setTestTopic] = useState(
    "对比传统手动剪辑和 MotionCopy 一键生成动效的效率提升"
  );
  const [testTemplateId, setTestTemplateId] =
    useState<WorkbenchTemplateId>("split-comparison");
  const [testModelId, setTestModelId] = useState<string>("default");
  const [testingPrompt, setTestingPrompt] = useState(false);
  const [promptTestResult, setPromptTestResult] =
    useState<AdminAiPromptTestResult | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2800);
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [mList, pList, presets] = await Promise.all([
        apiFetch<AdminLlmModelRecord[]>("/admin/ai/models"),
        apiFetch<AdminAiPromptRecord[]>("/admin/ai/prompts"),
        apiFetch<{ templates: WorkbenchTemplatePreset[] }>(
          "/workbench/presets"
        ),
      ]);
      setModels(mList);
      setPrompts(pList);
      setTemplates(presets.templates);
      setPromptDrafts((prev) => {
        const next = { ...prev };
        pList.forEach((p) => {
          if (next[p.key] === undefined) {
            next[p.key] = p.system_prompt;
          }
        });
        return next;
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "加载 AI 配置失败");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    if (hasPermission("ai:manage")) {
      void loadAll();
    }
  }, [hasPermission, loadAll]);

  const activePromptRecord = useMemo(
    () => prompts.find((p) => p.key === activePromptKey) ?? null,
    [prompts, activePromptKey]
  );

  if (!hasPermission("ai:manage")) {
    return (
      <div className="mc-card mt-6 rounded-[22px] p-12 text-center">
        <ShieldAlert className="mx-auto h-8 w-8 text-rose-500" />
        <h2 className="mt-3 text-base font-bold">
          无权访问（仅超级管理员可配置 AI 模型与提示词）
        </h2>
      </div>
    );
  }

  function openCreateModal() {
    setForm({ ...EMPTY_FORM, is_default: models.length === 0 });
    setModalTestResult(null);
    setModalOpen(true);
  }

  function openEditModal(m: AdminLlmModelRecord) {
    setForm({
      id: m.id,
      name: m.name,
      provider_label: m.provider_label,
      base_url: m.base_url,
      api_key: "",
      has_existing_key: m.has_api_key,
      api_key_masked: m.api_key_masked,
      model_id: m.model_id,
      min_membership_tier: m.min_membership_tier,
      is_enabled: m.is_enabled,
      is_default: m.is_default,
      sort_order: m.sort_order,
      timeout_seconds: m.timeout_seconds,
      description: m.description,
    });
    setModalTestResult(null);
    setModalOpen(true);
  }

  async function handleSaveModel(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim() || !form.base_url.trim() || !form.model_id.trim()) {
      showToast("请完整填写展示名称、Base URL 与模型 ID");
      return;
    }
    setSavingModel(true);
    try {
      if (form.id === null) {
        await apiFetch<AdminLlmModelRecord>("/admin/ai/models", {
          method: "POST",
          body: JSON.stringify({
            name: form.name.trim(),
            provider_label: form.provider_label.trim() || "OpenAI 兼容",
            base_url: form.base_url.trim(),
            api_key: form.api_key.trim(),
            model_id: form.model_id.trim(),
            min_membership_tier: form.min_membership_tier,
            is_enabled: form.is_enabled,
            is_default: form.is_default,
            sort_order: Number(form.sort_order) || 100,
            timeout_seconds: Number(form.timeout_seconds) || 25,
            description: form.description.trim(),
          }),
        });
        showToast(`已新增模型「${form.name.trim()}」`);
      } else {
        const body: Record<string, unknown> = {
          name: form.name.trim(),
          provider_label: form.provider_label.trim() || "OpenAI 兼容",
          base_url: form.base_url.trim(),
          model_id: form.model_id.trim(),
          min_membership_tier: form.min_membership_tier,
          is_enabled: form.is_enabled,
          is_default: form.is_default,
          sort_order: Number(form.sort_order) || 100,
          timeout_seconds: Number(form.timeout_seconds) || 25,
          description: form.description.trim(),
        };
        if (form.api_key.trim()) {
          body.api_key = form.api_key.trim();
        }
        await apiFetch<AdminLlmModelRecord>(`/admin/ai/models/${form.id}`, {
          method: "PATCH",
          body: JSON.stringify(body),
        });
        showToast(`已更新模型「${form.name.trim()}」`);
      }
      setModalOpen(false);
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "保存模型失败");
    } finally {
      setSavingModel(false);
    }
  }

  async function handleQuickPatchModel(
    id: number,
    patch: Record<string, unknown>,
    okMsg: string
  ) {
    try {
      await apiFetch<AdminLlmModelRecord>(`/admin/ai/models/${id}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      showToast(okMsg);
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "更新失败");
    }
  }

  async function handleDeleteModel(m: AdminLlmModelRecord) {
    try {
      await apiFetch(`/admin/ai/models/${m.id}`, { method: "DELETE" });
      showToast(`已删除模型「${m.name}」`);
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "删除失败");
    }
  }

  async function handleTestSavedModel(m: AdminLlmModelRecord) {
    setTestingModelId(m.id);
    try {
      const res = await apiFetch<AdminLlmModelTestResult>(
        "/admin/ai/models/test",
        {
          method: "POST",
          body: JSON.stringify({ model_config_id: m.id }),
        }
      );
      showToast(
        res.ok
          ? `「${m.name}」连通成功（${res.latency_ms}ms）`
          : `「${m.name}」测试失败：${res.error ?? "未知错误"}`
      );
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "测试请求失败");
    } finally {
      setTestingModelId(null);
    }
  }

  async function handleTestModalForm() {
    setTestingModal(true);
    setModalTestResult(null);
    try {
      const res = await apiFetch<AdminLlmModelTestResult>(
        "/admin/ai/models/test",
        {
          method: "POST",
          body: JSON.stringify({
            model_config_id: form.id,
            base_url: form.base_url.trim() || undefined,
            api_key: form.api_key.trim() || undefined,
            model_id: form.model_id.trim() || undefined,
            timeout_seconds: Number(form.timeout_seconds) || 20,
          }),
        }
      );
      setModalTestResult(res);
    } catch (err) {
      setModalTestResult({
        ok: false,
        latency_ms: 0,
        model_id: form.model_id,
        reply_preview: null,
        error: err instanceof Error ? err.message : "测试失败",
      });
    } finally {
      setTestingModal(false);
    }
  }

  async function handleSavePrompt(reset = false) {
    setSavingPrompt(true);
    try {
      const updated = await apiFetch<AdminAiPromptRecord>(
        `/admin/ai/prompts/${activePromptKey}`,
        {
          method: "PUT",
          body: JSON.stringify(
            reset
              ? { reset_to_default: true }
              : { system_prompt: promptDrafts[activePromptKey] ?? "" }
          ),
        }
      );
      setPrompts((prev) =>
        prev.map((p) => (p.key === updated.key ? updated : p))
      );
      setPromptDrafts((prev) => ({
        ...prev,
        [updated.key]: updated.system_prompt,
      }));
      showToast(reset ? "已恢复默认提示词" : "已保存提示词配置");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "保存提示词失败");
    } finally {
      setSavingPrompt(false);
    }
  }

  async function handleTestPrompt() {
    const draft = (promptDrafts[activePromptKey] ?? "").trim();
    if (draft.length < 10) {
      showToast("提示词内容不能少于 10 个字符");
      return;
    }
    if (testTopic.trim().length < 2) {
      showToast("请输入测试主题或口播文本");
      return;
    }
    setTestingPrompt(true);
    setPromptTestResult(null);
    try {
      const res = await apiFetch<AdminAiPromptTestResult>(
        "/admin/ai/prompts/test",
        {
          method: "POST",
          body: JSON.stringify({
            key: activePromptKey,
            system_prompt: draft,
            topic: testTopic.trim(),
            template_id: testTemplateId,
            model_config_id:
              testModelId === "default" ? null : Number(testModelId),
            auto_recommend_template: true,
          }),
        }
      );
      setPromptTestResult(res);
      showToast(
        res.ok
          ? `提示词试跑成功（${res.latency_ms}ms）`
          : res.error ?? "提示词测试触发兜底"
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : "提示词测试失败");
    } finally {
      setTestingPrompt(false);
    }
  }

  return (
    <div className="mt-6 space-y-6">
      {toast && (
        <div className="fixed left-1/2 top-5 z-[80] flex -translate-x-1/2 items-center gap-2 rounded-full bg-[var(--mc-ink)] px-4 py-2 text-xs font-medium text-[var(--mc-surface)] shadow-xl">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}

      {/* 区块 1：多模型池管理 + 等级限制 + 在线连通测试 */}
      <section className="mc-card rounded-[24px] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-[var(--mc-ink-muted)]" />
              <h2 className="text-sm font-bold">LLM 大模型接入与多模型池</h2>
              <span className="mc-index-badge">
                {String(models.length).padStart(2, "0")}
              </span>
            </div>
            <p className="mt-1 text-xs text-[var(--mc-ink-muted)]">
              支持配置多个 OpenAI 兼容端点，为不同模型设置「免费全员 / SVIP
              专享」权限，并支持一键测试连通性与响应延迟。
            </p>
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[var(--mc-ink)] px-4 py-2 text-xs font-semibold text-[var(--mc-surface)] transition hover:opacity-90"
          >
            <Plus className="h-3.5 w-3.5" />
            新增模型
          </button>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-xs text-[var(--mc-ink-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>加载模型配置中…</span>
          </div>
        ) : models.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-dashed border-[var(--mc-border)] py-10 text-center text-xs text-[var(--mc-ink-muted)]">
            暂无数据库模型配置。点击右上角「新增模型」即可添加 OpenAI 兼容模型。
          </div>
        ) : (
          <div className="mt-4 grid gap-3 lg:grid-cols-2">
            {models.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col justify-between rounded-2xl border p-4 transition ${
                  m.is_enabled
                    ? "border-[var(--mc-border)] bg-[var(--mc-bg)]"
                    : "border-[var(--mc-border)]/60 bg-[var(--mc-surface-muted)] opacity-70"
                }`}
              >
                <div>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-bold">{m.name}</span>
                        {m.is_default && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--mc-ink)] px-2 py-0.5 text-[10px] font-semibold text-[var(--mc-surface)]">
                            <Star className="h-2.5 w-2.5 fill-current" />
                            默认
                          </span>
                        )}
                        <span className="rounded-full bg-[var(--mc-surface-muted)] px-2 py-0.5 text-[10px] font-medium text-[var(--mc-ink-muted)]">
                          {m.provider_label}
                        </span>
                      </div>
                      <div className="mt-1 truncate font-mono text-[11px] text-[var(--mc-ink-muted)]">
                        {m.model_id} · {m.base_url}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {m.last_test_status === "ok" ? (
                        <span
                          title={m.last_test_message ?? "连通正常"}
                          className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-600 tabular-nums"
                        >
                          <Wifi className="h-2.5 w-2.5" />
                          {m.last_test_latency_ms ?? 0}ms
                        </span>
                      ) : m.last_test_status === "error" ? (
                        <span
                          title={m.last_test_message ?? "测试失败"}
                          className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-rose-600"
                        >
                          <AlertCircle className="h-2.5 w-2.5" />
                          异常
                        </span>
                      ) : (
                        <span className="rounded-full bg-[var(--mc-surface-muted)] px-2.5 py-0.5 text-[10px] text-[var(--mc-ink-muted)]">
                          未测试
                        </span>
                      )}
                    </div>
                  </div>

                  {m.description && (
                    <p className="mt-2 line-clamp-1 text-xs text-[var(--mc-ink-muted)]">
                      {m.description}
                    </p>
                  )}

                  <div className="mt-2 flex flex-wrap items-center gap-3 font-mono text-[10px] text-[var(--mc-ink-muted)]">
                    <span className="inline-flex items-center gap-1">
                      <KeyRound className="h-3 w-3" />
                      {m.has_api_key ? m.api_key_masked : "未设置 Key（将尝试 .env 兜底）"}
                    </span>
                    <span>超时 {m.timeout_seconds}s</span>
                    {m.last_tested_at && (
                      <span title={formatFullDateTime(m.last_tested_at)}>
                        测于 {formatRelativeTime(m.last_tested_at)}
                      </span>
                    )}
                  </div>
                </div>

                {/* 操作栏 */}
                <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--mc-border)]/60 pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <ThemedSelect
                      value={m.min_membership_tier}
                      onChange={(val) =>
                        void handleQuickPatchModel(
                          m.id,
                          { min_membership_tier: val as MembershipTier },
                          `已将「${m.name}」权限调整为 ${val === "svip" ? "SVIP 专享" : val === "pro" ? "Pro 及以上" : "全员可用"}`
                        )
                      }
                      ariaLabel={`设置 ${m.name} 的用户等级限制`}
                      size="xs"
                      options={[
                        { value: "free", label: "Free 全员" },
                        { value: "pro", label: "Pro 及以上", badge: "PRO" },
                        { value: "svip", label: "SVIP 专享", badge: "SVIP" },
                      ]}
                    />

                    <button
                      type="button"
                      onClick={() =>
                        void handleQuickPatchModel(
                          m.id,
                          { is_enabled: !m.is_enabled },
                          `已${m.is_enabled ? "停用" : "启用"}「${m.name}」`
                        )
                      }
                      className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                        m.is_enabled
                          ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-600"
                          : "border-[var(--mc-border)] text-[var(--mc-ink-muted)]"
                      }`}
                    >
                      {m.is_enabled ? "已启用" : "已停用"}
                    </button>

                    {!m.is_default && m.is_enabled && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleQuickPatchModel(
                            m.id,
                            { is_default: true },
                            `已将「${m.name}」设为默认模型`
                          )
                        }
                        className="cursor-pointer rounded-full border border-[var(--mc-border)] px-2.5 py-1 text-[11px] font-medium text-[var(--mc-ink-muted)] hover:border-[var(--mc-ink)] hover:text-[var(--mc-ink)]"
                      >
                        设默认
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={testingModelId === m.id}
                      onClick={() => void handleTestSavedModel(m)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[var(--mc-ink)] px-3 py-1 text-[11px] font-semibold text-[var(--mc-surface)] disabled:opacity-50"
                    >
                      {testingModelId === m.id ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Wifi className="h-3 w-3" />
                      )}
                      测试
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(m)}
                      aria-label={`编辑 ${m.name}`}
                      className="cursor-pointer rounded-full border border-[var(--mc-border)] p-1.5 text-[var(--mc-ink-muted)] hover:border-[var(--mc-ink)] hover:text-[var(--mc-ink)]"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteModel(m)}
                      aria-label={`删除 ${m.name}`}
                      className="cursor-pointer rounded-full p-1.5 text-[var(--mc-ink-muted)] hover:bg-rose-500/10 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 区块 2：前端口播生成提示词配置 + 一键试跑 */}
      <section className="mc-card rounded-[24px] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-amber-500" />
              <h2 className="text-sm font-bold">口播生成与拆镜提示词配置</h2>
            </div>
            <p className="mt-1 text-xs text-[var(--mc-ink-muted)]">
              直接定制前端口播生成（AI 帮写）与工作台拆镜的 System
              Prompt，修改后可在右侧使用当前草稿一键测试，确认效果满意再保存上线。
            </p>
          </div>

          <div className="inline-flex rounded-full bg-[var(--mc-surface-muted)] p-1 text-xs">
            {(
              [
                { key: "script_writer", label: "前端口播生成（AI 帮写）" },
                { key: "scene_storyboard", label: "工作台智能拆镜" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setActivePromptKey(tab.key);
                  setPromptTestResult(null);
                }}
                className={`cursor-pointer rounded-full px-3.5 py-1.5 font-semibold transition ${
                  activePromptKey === tab.key
                    ? "bg-[var(--mc-ink)] text-[var(--mc-surface)]"
                    : "text-[var(--mc-ink-muted)] hover:text-[var(--mc-ink)]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5 grid gap-5 lg:grid-cols-12">
          {/* 左侧：Prompt 编辑器 */}
          <div className="flex flex-col space-y-3 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-bold">
                  {activePromptRecord?.name ?? "System Prompt"}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    activePromptRecord?.is_customized
                      ? "bg-amber-500/15 text-amber-600"
                      : "bg-[var(--mc-surface-muted)] text-[var(--mc-ink-muted)]"
                  }`}
                >
                  {activePromptRecord?.is_customized ? "已自定义" : "内置默认"}
                </span>
              </div>
              {activePromptRecord?.updated_at && (
                <span className="font-mono text-[10px] text-[var(--mc-ink-muted)]">
                  由 {activePromptRecord.updated_by} 更新于{" "}
                  {formatRelativeTime(activePromptRecord.updated_at)}
                </span>
              )}
            </div>

            {activePromptRecord?.description && (
              <p className="rounded-xl bg-[var(--mc-surface-muted)] px-3 py-2 text-[11px] leading-relaxed text-[var(--mc-ink-muted)]">
                {activePromptRecord.description}
              </p>
            )}

            <textarea
              rows={11}
              value={promptDrafts[activePromptKey] ?? ""}
              onChange={(e) =>
                setPromptDrafts((prev) => ({
                  ...prev,
                  [activePromptKey]: e.target.value,
                }))
              }
              className="w-full flex-1 resize-y rounded-2xl border border-[var(--mc-border)] bg-[var(--mc-bg)] p-3.5 font-mono text-xs leading-relaxed text-[var(--mc-ink)] focus:border-[var(--mc-ink)] focus:outline-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={savingPrompt}
                onClick={() => void handleSavePrompt(true)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--mc-border)] px-3.5 py-1.5 text-xs font-medium text-[var(--mc-ink-muted)] transition hover:border-[var(--mc-ink)] hover:text-[var(--mc-ink)] disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                恢复默认
              </button>

              <button
                type="button"
                disabled={savingPrompt}
                onClick={() => void handleSavePrompt(false)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[var(--mc-ink)] px-5 py-2 text-xs font-semibold text-[var(--mc-surface)] transition hover:opacity-90 disabled:opacity-50"
              >
                {savingPrompt ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                保存提示词
              </button>
            </div>
          </div>

          {/* 右侧：一键试跑测试面板 */}
          <div className="flex flex-col rounded-2xl border border-[var(--mc-border)] bg-[var(--mc-bg)] p-4 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold">提示词一键测试</span>
              <span className="text-[10px] text-[var(--mc-ink-muted)]">
                使用左侧当前草稿试跑，不影响线上
              </span>
            </div>

            <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[var(--mc-ink-muted)]">
                  测试模型
                </label>
                <ThemedSelect
                  value={testModelId}
                  onChange={setTestModelId}
                  ariaLabel="选择测试模型"
                  size="sm"
                  variant="rounded"
                  className="w-full"
                  options={[
                    { value: "default", label: "使用默认启用模型" },
                    ...models
                      .filter((m) => m.is_enabled)
                      .map((m) => ({
                        value: String(m.id),
                        label: m.name,
                        badge:
                          m.min_membership_tier === "svip" ? "SVIP" : undefined,
                      })),
                  ]}
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-[var(--mc-ink-muted)]">
                  目标模板
                </label>
                <ThemedSelect
                  value={testTemplateId}
                  onChange={(v) => setTestTemplateId(v as WorkbenchTemplateId)}
                  ariaLabel="选择测试模板"
                  size="sm"
                  variant="rounded"
                  className="w-full"
                  options={templates.map((t) => ({
                    value: t.id,
                    label: t.name,
                  }))}
                />
              </div>
            </div>

            <div className="mt-3">
              <label className="mb-1 block text-[11px] font-medium text-[var(--mc-ink-muted)]">
                {activePromptKey === "script_writer"
                  ? "测试灵感 / 主题"
                  : "测试口播文本"}
              </label>
              <textarea
                rows={3}
                value={testTopic}
                onChange={(e) => setTestTopic(e.target.value)}
                placeholder="输入一句主题或测试口播文案…"
                className="w-full resize-none rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-2.5 text-xs text-[var(--mc-ink)] focus:border-[var(--mc-ink)] focus:outline-none"
              />
            </div>

            <button
              type="button"
              disabled={testingPrompt}
              onClick={() => void handleTestPrompt()}
              className="mt-3 inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[var(--mc-ink)] py-2 text-xs font-semibold text-[var(--mc-surface)] transition hover:opacity-90 disabled:opacity-50"
            >
              {testingPrompt ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5 fill-current" />
              )}
              一键测试提示词
            </button>

            {/* 试跑结果展示 */}
            {promptTestResult && (
              <div className="mt-3.5 space-y-2 rounded-xl border border-[var(--mc-border)] bg-[var(--mc-surface)] p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1 font-semibold ${
                      promptTestResult.ok ? "text-emerald-600" : "text-rose-600"
                    }`}
                  >
                    {promptTestResult.ok ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <AlertCircle className="h-3.5 w-3.5" />
                    )}
                    {promptTestResult.ok ? "LLM 试跑成功" : "触发规则兜底"}
                  </span>
                  <span className="font-mono text-[10px] text-[var(--mc-ink-muted)] tabular-nums">
                    {promptTestResult.model_name
                      ? `${promptTestResult.model_name} · `
                      : ""}
                    {promptTestResult.latency_ms}ms
                  </span>
                </div>

                {promptTestResult.error && (
                  <p className="text-[11px] text-rose-600">
                    {promptTestResult.error}
                  </p>
                )}

                {promptTestResult.script_text && (
                  <div className="space-y-2">
                    <p className="rounded-lg bg-[var(--mc-surface-muted)] p-2.5 text-xs leading-relaxed">
                      {promptTestResult.script_text}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--mc-ink-muted)]">
                      {promptTestResult.recommended_template_id && (
                        <span>
                          推荐模板：
                          <strong className="font-mono text-[var(--mc-ink)]">
                            {promptTestResult.recommended_template_id}
                          </strong>
                        </span>
                      )}
                      {promptTestResult.recommended_accent && (
                        <span className="inline-flex items-center gap-1 font-mono">
                          <span
                            className="h-3 w-3 rounded-full border border-black/10"
                            style={{
                              backgroundColor:
                                promptTestResult.recommended_accent,
                            }}
                          />
                          {promptTestResult.recommended_accent}
                        </span>
                      )}
                    </div>
                    {promptTestResult.reason && (
                      <p className="text-[11px] text-[var(--mc-ink-muted)]">
                        理由：{promptTestResult.reason}
                      </p>
                    )}
                  </div>
                )}

                {promptTestResult.scenes && promptTestResult.scenes.length > 0 && (
                  <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
                    {promptTestResult.scenes.map((sc) => (
                      <div
                        key={sc.id}
                        className="rounded-lg bg-[var(--mc-surface-muted)] p-2 text-[11px]"
                      >
                        <div className="flex items-center justify-between font-mono text-[10px] text-[var(--mc-ink-muted)]">
                          <span>{sc.kicker}</span>
                          <span>{sc.durationSec}s</span>
                        </div>
                        <div className="mt-0.5 font-semibold">{sc.headline}</div>
                        {sc.subtitle && (
                          <div className="text-[var(--mc-ink-muted)]">
                            {sc.subtitle}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 新增 / 编辑模型弹窗 */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label={form.id === null ? "新增 AI 模型" : "编辑 AI 模型"}
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={handleSaveModel}
            onClick={(e) => e.stopPropagation()}
            className="mc-card flex max-h-[90vh] w-full max-w-[640px] flex-col overflow-hidden rounded-[26px] text-[var(--mc-ink)] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--mc-border)]/70 px-6 py-4">
              <h3 className="text-sm font-bold">
                {form.id === null ? "新增 OpenAI 兼容模型" : `编辑模型 · ${form.name}`}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="关闭"
                className="cursor-pointer rounded-full p-1.5 text-[var(--mc-ink-muted)] hover:bg-[var(--mc-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-3.5 overflow-y-auto p-6 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold">展示名称 *</label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="如 GPT-4o Mini / DeepSeek V3"
                    className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-bg)] px-3 py-2 focus:border-[var(--mc-ink)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">渠道 / 厂商备注</label>
                  <input
                    type="text"
                    value={form.provider_label}
                    onChange={(e) =>
                      setForm({ ...form, provider_label: e.target.value })
                    }
                    placeholder="如 OpenAI / 自建网关 / DeepSeek"
                    className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-bg)] px-3 py-2 focus:border-[var(--mc-ink)] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold">
                    接口地址（Base URL）*
                  </label>
                  <input
                    type="text"
                    required
                    value={form.base_url}
                    onChange={(e) =>
                      setForm({ ...form, base_url: e.target.value })
                    }
                    placeholder="https://api.openai.com/v1"
                    className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-bg)] px-3 py-2 font-mono focus:border-[var(--mc-ink)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">模型 ID *</label>
                  <input
                    type="text"
                    required
                    value={form.model_id}
                    onChange={(e) =>
                      setForm({ ...form, model_id: e.target.value })
                    }
                    placeholder="gpt-4o-mini / deepseek-chat"
                    className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-bg)] px-3 py-2 font-mono focus:border-[var(--mc-ink)] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold">
                  API Key
                  {form.id !== null && form.has_existing_key && (
                    <span className="ml-2 font-mono font-normal text-[var(--mc-ink-muted)]">
                      （当前：{form.api_key_masked}，留空则不修改）
                    </span>
                  )}
                </label>
                <input
                  type="password"
                  value={form.api_key}
                  onChange={(e) => setForm({ ...form, api_key: e.target.value })}
                  placeholder={
                    form.id !== null && form.has_existing_key
                      ? "留空保持原密钥不变，或输入新密钥覆盖"
                      : "sk-..."
                  }
                  className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-bg)] px-3 py-2 font-mono focus:border-[var(--mc-ink)] focus:outline-none"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block font-semibold">用户等级限制</label>
                  <ThemedSelect
                    value={form.min_membership_tier}
                    onChange={(val) =>
                      setForm({
                        ...form,
                        min_membership_tier: val as MembershipTier,
                      })
                    }
                    ariaLabel="用户等级限制"
                    size="md"
                    variant="rounded"
                    className="w-full"
                    options={[
                      { value: "free", label: "Free 全员可用" },
                      { value: "pro", label: "Pro 及以上会员可用", badge: "PRO" },
                      { value: "svip", label: "SVIP 会员专享", badge: "SVIP" },
                    ]}
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">超时（秒）</label>
                  <input
                    type="number"
                    min={5}
                    max={120}
                    value={form.timeout_seconds}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        timeout_seconds: Number(e.target.value) || 25,
                      })
                    }
                    className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-bg)] px-3 py-2 font-mono focus:border-[var(--mc-ink)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">排序权重</label>
                  <input
                    type="number"
                    min={0}
                    max={9999}
                    value={form.sort_order}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        sort_order: Number(e.target.value) || 0,
                      })
                    }
                    className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-bg)] px-3 py-2 font-mono focus:border-[var(--mc-ink)] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold">模型简介</label>
                <input
                  type="text"
                  value={form.description}
                  onChange={(e) =>
                    setForm({ ...form, description: e.target.value })
                  }
                  placeholder="展示在工作台模型下拉选项下方，如「响应极快，适合日常口播」"
                  className="w-full rounded-xl border border-[var(--mc-border)] bg-[var(--mc-bg)] px-3 py-2 focus:border-[var(--mc-ink)] focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-5 pt-1">
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={form.is_enabled}
                    onChange={(e) =>
                      setForm({ ...form, is_enabled: e.target.checked })
                    }
                    className="accent-[var(--mc-ink)]"
                  />
                  <span>对工作台用户启用</span>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={form.is_default}
                    onChange={(e) =>
                      setForm({ ...form, is_default: e.target.checked })
                    }
                    className="accent-[var(--mc-ink)]"
                  />
                  <span>设为默认模型</span>
                </label>
              </div>

              {modalTestResult && (
                <div
                  className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                    modalTestResult.ok
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700"
                      : "border-rose-500/30 bg-rose-500/10 text-rose-600"
                  }`}
                >
                  <div className="flex items-center justify-between font-semibold">
                    <span>
                      {modalTestResult.ok ? "连通测试通过" : "连通测试失败"}
                    </span>
                    <span className="font-mono tabular-nums">
                      {modalTestResult.latency_ms}ms
                    </span>
                  </div>
                  <p className="mt-1 break-all text-[11px] opacity-90">
                    {modalTestResult.ok
                      ? `模型返回：${modalTestResult.reply_preview}`
                      : modalTestResult.error}
                  </p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--mc-border)]/70 px-6 py-4">
              <button
                type="button"
                disabled={testingModal}
                onClick={() => void handleTestModalForm()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--mc-border)] px-4 py-2 text-xs font-semibold text-[var(--mc-ink)] transition hover:border-[var(--mc-ink)] disabled:opacity-50"
              >
                {testingModal ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Wifi className="h-3.5 w-3.5" />
                )}
                在线测试连通
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="cursor-pointer rounded-full border border-[var(--mc-border)] px-4 py-2 text-xs font-medium text-[var(--mc-ink-muted)] hover:text-[var(--mc-ink)]"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={savingModel}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[var(--mc-ink)] px-5 py-2 text-xs font-semibold text-[var(--mc-surface)] disabled:opacity-50"
                >
                  {savingModel ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  保存模型
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
