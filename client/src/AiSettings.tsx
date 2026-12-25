import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";

const FIELDS = actionFields<typeof Actions>();
import {
  btnCls,
  chipCls,
  inputCls,
  labelCls,
  parseTaskPresets,
  primaryBtnCls,
  TASK_CATEGORIES,
  type AiProfile,
  type TaskCategory,
  type TaskPreset,
} from "./shared";

export function AiSettingsDialog({
  onClose,
  onNotice,
}: {
  onClose: () => void;
  onNotice: (msg: string) => void;
}) {
  const queryClient = useQueryClient();
  const settingsQuery = useQuery({
    queryKey: ["aiSettings"],
    queryFn: () => api.getAiSettings({}),
  });
  const settings = settingsQuery.data;
  const [tab, setTab] = useState<"配置档" | "全局参数" | "任务预设" | "模板库">("配置档");
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["aiSettings"] });
    void settingsQuery.refetch();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="AI 设置"
      className="fixed inset-0 z-40 overflow-y-auto bg-black/50 px-3 py-6"
      onClick={onClose}
    >
      <div
        className="mx-auto max-w-2xl rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 pb-safe text-[var(--text)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2">
          <h2 className="font-serif text-lg font-bold">AI 设置</h2>
          <span className={chipCls}>
            {settings?.configured
              ? `已配置 · ${settings.profiles.find((p) => p.isDefault)?.name ?? "默认"} · ${settings.model}`
              : "未配置"}
          </span>
          <button type="button" aria-label="关闭 AI 设置" className={`${btnCls} ml-auto`} onClick={onClose}>
            关闭
          </button>
        </div>
        <p className="mt-1 text-xs text-[var(--dim)]">
          填 OpenAI 协议地址（到 /v1 为止）、Key、模型，之后选题、大纲、细纲、正文、审稿都能在工作台里直接做。Key 只存服务端，界面只显示掩码，导出不带 Key。
        </p>
        <div role="tablist" aria-label="AI 设置分类" className="mt-3 flex flex-wrap gap-1 rounded-[var(--radius)] border border-[var(--border)] p-1">
          {(["配置档", "全局参数", "任务预设", "模板库"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`flex-1 whitespace-nowrap rounded-[calc(var(--radius)-4px)] px-2 py-1.5 text-sm ${
                tab === t
                  ? "bg-[var(--accent)] font-medium text-[var(--on-accent)]"
                  : "text-[var(--dim)] hover:bg-[var(--surface-alt)]"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        {settingsQuery.isPending ? (
          <p className="py-8 text-center text-sm text-[var(--dim)]">加载设置中…</p>
        ) : !settings ? (
          <p className="py-8 text-center text-sm" style={{ color: "var(--vermillion)" }}>
            设置加载失败：{settingsQuery.error?.message}
          </p>
        ) : tab === "配置档" ? (
          <ProfilesTab profiles={settings.profiles} refresh={refresh} onNotice={onNotice} />
        ) : tab === "全局参数" ? (
          <GlobalTab refresh={refresh} onNotice={onNotice} />
        ) : tab === "任务预设" ? (
          <PresetsTab refresh={refresh} onNotice={onNotice} />
        ) : (
          <TemplatesTab onNotice={onNotice} />
        )}
      </div>
    </div>
  );
}

function ProfilesTab({
  profiles,
  refresh,
  onNotice,
}: {
  profiles: AiProfile[];
  refresh: () => void;
  onNotice: (msg: string) => void;
}) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("");
  const [isDefault, setIsDefault] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [testMsg, setTestMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const editing = profiles.find((p) => p.id === editingId);

  const startEdit = (p: AiProfile | null) => {
    setEditingId(p?.id ?? null);
    setName(p?.name ?? (profiles.length === 0 ? "默认" : ""));
    setBaseUrl(p?.baseUrl ?? "");
    setApiKey("");
    setModel(p?.model ?? "");
    setIsDefault(p?.isDefault ?? profiles.length === 0);
    setModels([]);
    setTestMsg("");
  };

  useEffect(() => {
    if (profiles.length > 0 && editingId === null && !name) {
      const def = profiles.find((p) => p.isDefault) ?? profiles[0];
      if (def) startEdit(def);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profiles.length]);

  const test = async () => {
    setBusy("test");
    setTestMsg("");
    try {
      const res = await api.testAiConnection({
        profileId: editingId,
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim(),
        model: model.trim(),
      });
      setModels(res.models);
      setTestMsg(res.message + (res.effectiveBaseUrl !== baseUrl.trim() && res.ok ? `（实际地址 ${res.effectiveBaseUrl}）` : ""));
      if (res.ok && res.effectiveBaseUrl) setBaseUrl(res.effectiveBaseUrl);
      if (res.ok && !model.trim() && res.models[0]) setModel(res.models[0]);
    } catch (e) {
      setTestMsg(e instanceof Error ? e.message : "测试失败");
    } finally {
      setBusy("");
    }
  };

  const save = async () => {
    if (!name.trim()) return setTestMsg("先填配置档名称。");
    if (!baseUrl.trim()) return setTestMsg("先填接口地址，例如 https://api.openai.com/v1");
    setBusy("save");
    try {
      await api.saveAiProfile({
        id: editingId,
        name: name.trim(),
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim(),
        model: model.trim(),
        isDefault,
      });
      setApiKey("");
      refresh();
      onNotice(`配置档「${name.trim()}」已保存${model.trim() ? `，模型 ${model.trim()}` : ""}。`);
      setTestMsg("已保存。可以点「测试连接」确认，或直接去生成。");
    } catch (e) {
      setTestMsg(e instanceof Error ? e.message : "保存失败");
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="mt-3">
      <div className="flex flex-wrap gap-1.5">
        {profiles.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={editingId === p.id}
            onClick={() => startEdit(p)}
            className={`rounded-full border px-3 py-1 text-sm ${
              editingId === p.id
                ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                : "border-[var(--border)] text-[var(--dim)]"
            }`}
          >
            {p.name}{p.isDefault ? " · 默认" : ""}{p.model ? ` · ${p.model}` : ""}
          </button>
        ))}
        <button type="button" className={btnCls} onClick={() => startEdit(null)}>
          ＋ 新配置档
        </button>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="ai-profile-name" className={labelCls}>配置档名称</label>
          <input id="ai-profile-name" {...FIELDS.saveAiProfile.name} className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：DeepSeek / 中转站 / 本地Ollama" />
        </div>
        <div>
          <label htmlFor="ai-profile-model" className={labelCls}>默认模型（可手填，或测试连接后从列表选）</label>
          <input id="ai-profile-model" {...FIELDS.saveAiProfile.model} className={inputCls} value={model} onChange={(e) => setModel(e.target.value)} placeholder="例如 gpt-4o / deepseek-chat" list="ai-model-list" />
          <datalist id="ai-model-list">
            {models.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="ai-profile-url" className={labelCls}>接口地址（OpenAI 协议，填到 /v1 为止）</label>
          <input id="ai-profile-url" {...FIELDS.saveAiProfile.baseUrl} className={inputCls} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://api.openai.com/v1" inputMode="url" autoCapitalize="off" />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="ai-profile-key" className={labelCls}>
            API Key{editing?.hasKey ? `（已保存 ${editing.keyHint}，留空不改）` : "（本地无鉴权服务可留空）"}
          </label>
          <input id="ai-profile-key" {...FIELDS.saveAiProfile.apiKey} className={inputCls} type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={editing?.hasKey ? "留空表示不改已存的 Key" : "sk-…"} autoComplete="off" />
        </div>
      </div>
      {models.length > 0 && (
        <div className="mt-2">
          <p className={labelCls}>可用模型（点选填入）</p>
          <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
            {models.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setModel(m)}
                className={`rounded-full border px-2.5 py-1 text-xs ${
                  model === m
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border-[var(--border)] text-[var(--dim)]"
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
      )}
      <label className="mt-3 flex cursor-pointer items-center gap-1.5 text-sm">
        <input type="checkbox" aria-label="设为默认配置档" className="h-4 w-4 accent-[var(--accent)]" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} />
        设为默认配置档
      </label>
      {testMsg && (
        <p role="status" className="mt-2 rounded-[var(--radius)] bg-[var(--surface-alt)] px-3 py-2 text-sm">
          {testMsg}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={primaryBtnCls} disabled={Boolean(busy)} onClick={() => void save()}>
          {busy === "save" ? "保存中…" : "保存配置档"}
        </button>
        <button type="button" className={btnCls} disabled={Boolean(busy)} onClick={() => void test()}>
          {busy === "test" ? "测试中…" : "测试连接 / 拉模型列表"}
        </button>
        {editing?.hasKey && (
          <button
            type="button"
            className={btnCls}
            disabled={Boolean(busy)}
            onClick={() => void api.saveAiProfile({
              id: editing.id,
              name: editing.name,
              baseUrl: editing.baseUrl,
              apiKey: "",
              clearKey: true,
              model: editing.model,
              isDefault: editing.isDefault,
            }).then(() => {
              refresh();
              setTestMsg("Key 已清除。");
            })}
          >
            清除 Key
          </button>
        )}
        {editing &&
          (confirmDeleteId === editing.id ? (
            <button
              type="button"
              className={btnCls}
              style={{ color: "var(--vermillion)" }}
              onClick={() => void api.deleteAiProfile({ id: editing.id }).then(() => {
                setConfirmDeleteId(null);
                setEditingId(null);
                refresh();
                onNotice("配置档已删除。");
              })}
            >
              确认删除这个配置档
            </button>
          ) : (
            <button type="button" className={btnCls} onClick={() => setConfirmDeleteId(editing.id)}>
              删除配置档
            </button>
          ))}
      </div>
      <div className="mt-4 border-t border-[var(--border)] pt-3">
        {confirmClearAll ? (
          <button
            type="button"
            className={btnCls}
            style={{ color: "var(--vermillion)" }}
            onClick={() => void api.clearAiSettings({}).then(() => {
              setConfirmClearAll(false);
              setEditingId(null);
              refresh();
              onNotice("全部 AI 配置（含 Key）已清除。");
            })}
          >
            确认清除全部 AI 配置与 Key
          </button>
        ) : (
          <button type="button" className="text-sm text-[var(--dim)] underline" onClick={() => setConfirmClearAll(true)}>
            清除全部 AI 配置…
          </button>
        )}
        <p className="mt-1 text-xs text-[var(--dim)]">
          报错对照：401/403 多半 Key 不对；404 多半地址没填到 /v1 或模型名不存在；超时把「全局参数」里的超时调大，或换更快的模型。
        </p>
      </div>
    </div>
  );
}

function GlobalTab({ refresh, onNotice }: { refresh: () => void; onNotice: (msg: string) => void }) {
  const settingsQuery = useQuery({ queryKey: ["aiSettings"], queryFn: () => api.getAiSettings({}) });
  const usageQuery = useQuery({ queryKey: ["aiUsage"], queryFn: () => api.getAiUsage({}) });
  const s = settingsQuery.data;
  const [temperature, setTemperature] = useState("");
  const [maxTokens, setMaxTokens] = useState("");
  const [timeoutSecs, setTimeoutSecs] = useState("");
  const [retryCount, setRetryCount] = useState("");
  const [systemPrompt, setSystemPrompt] = useState("");
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (s && !loaded) {
      setTemperature(String(s.temperature));
      setMaxTokens(String(s.maxTokens));
      setTimeoutSecs(String(s.timeoutSecs));
      setRetryCount(String(s.retryCount));
      setSystemPrompt(s.systemPrompt);
      setLoaded(true);
    }
  }, [s, loaded]);
  const save = async () => {
    if (!s) return;
    await api.saveAiSettings({
      temperature: Math.max(0, Math.min(2, Number(temperature) || 0.8)),
      maxTokens: Math.max(0, Number(maxTokens) || 0),
      timeoutSecs: Math.max(10, Math.min(900, Number(timeoutSecs) || 240)),
      retryCount: Math.max(0, Math.min(5, Number(retryCount) || 0)),
      systemPrompt,
      taskPresets: s.taskPresets,
    });
    refresh();
    onNotice("全局参数已保存。");
  };
  const usage = usageQuery.data;
  return (
    <div className="mt-3">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="ai-temperature" className={labelCls}>temperature（0-2，写正文 0.7-0.9，审稿低一点）</label>
          <input id="ai-temperature" className={inputCls} inputMode="decimal" value={temperature} onChange={(e) => setTemperature(e.target.value)} />
        </div>
        <div>
          <label htmlFor="ai-max-tokens" className={labelCls}>最大输出 tokens（0=不限制）</label>
          <input id="ai-max-tokens" className={inputCls} inputMode="numeric" value={maxTokens} onChange={(e) => setMaxTokens(e.target.value.replace(/[^\d]/g, ""))} />
        </div>
        <div>
          <label htmlFor="ai-timeout" className={labelCls}>超时（秒）</label>
          <input id="ai-timeout" className={inputCls} inputMode="numeric" value={timeoutSecs} onChange={(e) => setTimeoutSecs(e.target.value.replace(/[^\d]/g, ""))} />
        </div>
        <div>
          <label htmlFor="ai-retry" className={labelCls}>失败自动重试次数（429/5xx/断连）</label>
          <input id="ai-retry" className={inputCls} inputMode="numeric" value={retryCount} onChange={(e) => setRetryCount(e.target.value.replace(/[^\d]/g, ""))} />
        </div>
      </div>
      <div className="mt-3">
        <label htmlFor="ai-system-prompt" className={labelCls}>默认系统提示词（每次生成都拼入，可留空；分任务风格在模板库里选）</label>
        <textarea id="ai-system-prompt" {...FIELDS.saveAiSettings.systemPrompt} className={inputCls} rows={3} value={systemPrompt} onChange={(e) => setSystemPrompt(e.target.value)} placeholder="例如：你是番茄小说网文作者，无脑爽文，快节奏，重点审查剧情节奏" />
      </div>
      <button type="button" className={`${primaryBtnCls} mt-3`} onClick={() => void save()}>
        保存全局参数
      </button>
      {usage && (
        <p className="mt-3 text-sm text-[var(--dim)]">
          累计用量：调用 {usage.totalCalls} 次 · 输入 {usage.promptTokens.toLocaleString()} / 输出 {usage.completionTokens.toLocaleString()} tokens
          {usage.byModel.length > 0 && `（${usage.byModel.map((m) => `${m.model}×${m.calls}`).join("、")}）`}
        </p>
      )}
    </div>
  );
}

function PresetsTab({ refresh, onNotice }: { refresh: () => void; onNotice: (msg: string) => void }) {
  const settingsQuery = useQuery({ queryKey: ["aiSettings"], queryFn: () => api.getAiSettings({}) });
  const s = settingsQuery.data;
  const [presets, setPresets] = useState<Partial<Record<TaskCategory, TaskPreset>>>({});
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (s && !loaded) {
      setPresets(parseTaskPresets(s.taskPresets));
      setLoaded(true);
    }
  }, [s, loaded]);
  if (!s) return null;
  const update = (cat: TaskCategory, patch: Partial<TaskPreset>) => {
    setPresets((prev) => ({
      ...prev,
      [cat]: { profileId: null, model: "", temperature: null, ...prev[cat], ...patch },
    }));
  };
  const save = async () => {
    await api.saveAiSettings({
      temperature: s.temperature,
      maxTokens: s.maxTokens,
      timeoutSecs: s.timeoutSecs,
      retryCount: s.retryCount,
      systemPrompt: s.systemPrompt,
      taskPresets: JSON.stringify(presets),
    });
    refresh();
    onNotice("任务预设已保存，之后各任务自动用对应配置档/模型/温度。");
  };
  return (
    <div className="mt-3">
      <p className="text-sm text-[var(--dim)]">
        按任务覆盖：例如选题用便宜快的模型、正文用最强的、审稿温度调低。留空表示用默认配置档与全局参数。
      </p>
      <div className="mt-3 space-y-3">
        {TASK_CATEGORIES.map((cat) => (
          <div key={cat} className="grid grid-cols-[3.5rem_1fr_1fr_5rem] items-end gap-2">
            <span className="pb-2 text-sm font-medium">{cat}</span>
            <div>
              <label htmlFor={`preset-profile-${cat}`} className={labelCls}>配置档</label>
              <select
                id={`preset-profile-${cat}`}
                className={inputCls}
                value={presets[cat]?.profileId ?? ""}
                onChange={(e) => update(cat, { profileId: e.target.value ? Number(e.target.value) : null })}
              >
                <option value="">默认档</option>
                {s.profiles.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={`preset-model-${cat}`} className={labelCls}>模型覆盖</label>
              <input
                id={`preset-model-${cat}`}
                className={inputCls}
                value={presets[cat]?.model ?? ""}
                onChange={(e) => update(cat, { model: e.target.value })}
                placeholder="留空用档内模型"
              />
            </div>
            <div>
              <label htmlFor={`preset-temp-${cat}`} className={labelCls}>温度</label>
              <input
                id={`preset-temp-${cat}`}
                className={inputCls}
                inputMode="decimal"
                value={presets[cat]?.temperature ?? ""}
                onChange={(e) =>
                  update(cat, {
                    temperature: e.target.value === "" ? null : Number(e.target.value),
                  })
                }
                placeholder="全局"
              />
            </div>
          </div>
        ))}
      </div>
      <button type="button" className={`${primaryBtnCls} mt-3`} onClick={() => void save()}>
        保存任务预设
      </button>
    </div>
  );
}

function TemplatesTab({ onNotice }: { onNotice: (msg: string) => void }) {
  const queryClient = useQueryClient();
  const templatesQuery = useQuery({
    queryKey: ["promptTemplates"],
    queryFn: () => api.listPromptTemplates({}),
  });
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("自定义");
  const [content, setContent] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [nameError, setNameError] = useState("");
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["promptTemplates"] });
    void templatesQuery.refetch();
  };
  const startEdit = (t: { id: number; name: string; category: string; content: string } | null) => {
    setEditingId(t?.id ?? null);
    setName(t?.name ?? "");
    setCategory(t?.category ?? "自定义");
    setContent(t?.content ?? "");
  };
  return (
    <div className="mt-3">
      <p className="text-sm text-[var(--dim)]">
        内置模板可改，改完存为你的版本；也可新建自己的。生成时在「AI写作」里勾选拼入。
      </p>
      <ul className="mt-2 space-y-2">
        {(templatesQuery.data?.templates ?? []).map((t) => (
          <li key={t.id} className="rounded-[var(--radius)] border border-[var(--border)] px-3 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">{t.name}</span>
              <span className={chipCls}>{t.category}{t.builtin ? " · 内置" : ""}</span>
              <span className="ml-auto flex gap-1.5">
                <button type="button" className={btnCls} onClick={() => startEdit(t)}>编辑</button>
                {confirmDeleteId === t.id ? (
                  <button
                    type="button"
                    className={btnCls}
                    style={{ color: "var(--vermillion)" }}
                    onClick={() => void api.deletePromptTemplate({ id: t.id }).then(() => {
                      setConfirmDeleteId(null);
                      refresh();
                    })}
                  >
                    确认删除
                  </button>
                ) : (
                  <button type="button" aria-label={`删除模板${t.name}`} className={btnCls} onClick={() => setConfirmDeleteId(t.id)}>删除</button>
                )}
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">{t.content}</p>
          </li>
        ))}
      </ul>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="template-name" className={labelCls}>模板名</label>
          <input id="template-name" {...FIELDS.savePromptTemplate.name} className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：我的爽文规则" />
        </div>
        <div>
          <label htmlFor="template-category" className={labelCls}>分类</label>
          <input id="template-category" {...FIELDS.savePromptTemplate.category} className={inputCls} value={category} onChange={(e) => setCategory(e.target.value)} placeholder="系统 / 风格 / 排版 / 爽点 / 自定义" />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="template-content" className={labelCls}>模板内容（作为系统提示词拼入）</label>
          <textarea id="template-content" {...FIELDS.savePromptTemplate.content} className={inputCls} rows={4} value={content} onChange={(e) => setContent(e.target.value)} />
        </div>
      </div>
      {nameError && (
        <p role="alert" className="mt-2 text-sm" style={{ color: "var(--vermillion)" }}>{nameError}</p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className={primaryBtnCls}
          onClick={() => {
            if (!name.trim()) {
              setNameError("先填模板名，模板才能保存。");
              return;
            }
            setNameError("");
            void api.savePromptTemplate({ id: editingId, name: name.trim(), category: category.trim() || "自定义", content }).then(() => {
              refresh();
              onNotice(`模板「${name.trim()}」已保存。`);
              startEdit(null);
            });
          }}
        >
          {editingId ? "保存修改" : "新建模板"}
        </button>
        {editingId && (
          <button type="button" className={btnCls} onClick={() => startEdit(null)}>取消编辑</button>
        )}
        <button
          type="button"
          className={btnCls}
          onClick={() => void api.resetBuiltinTemplates({}).then(() => {
            refresh();
            onNotice("内置模板已恢复默认。");
          })}
        >
          恢复内置模板
        </button>
      </div>
    </div>
  );
}
