import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { asc, desc, eq } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "./schema";

const novelStatus = z.enum(["构思中", "连载中", "已完结", "暂停"]);
const chapterStatus = z.enum(["未写", "草稿", "已完成", "已发布"]);
const foreshadowStatus = z.enum(["已埋设", "推进中", "已回收", "已放弃"]);
const materialKind = z.enum(["封面", "人物参考图", "音色", "H3分镜提示词", "其他"]);
const plotLineKind = z.enum(["主线", "支线", "隐藏线"]);
const plotLineStatus = z.enum(["未开始", "推进中", "已收束", "已放弃"]);
const emotionPhase = z.enum(["未规划", "抑", "蓄", "扬", "爽", "余波", "平"]);
const emotionPattern = z.enum(["先抑后扬", "先扬后抑", "抑扬交替", "层层递进"]);
const emotionArcStatus = z.enum(["未开始", "抑中", "蓄力中", "已扬", "已放弃"]);
const contrastKind = z.enum(["主角↔反派", "真假对照", "同门/对手", "兄弟姐妹", "师徒", "双主角", "其他"]);
const contrastStatus = z.enum(["未开始", "对照推进中", "已分出胜负", "已放弃"]);
const contrastEventKind = z.enum(["各自成长", "正面交锋", "反派压制", "主角反超", "反派反扑", "镜像事件", "终局对决"]);

const novelShape = z.object({
  id: z.number(),
  title: z.string(),
  genre: z.string(),
  status: novelStatus,
  synopsis: z.string(),
  outline: z.string(),
  volumeOutline: z.string(),
  styleNotes: z.string(),
  updatedAt: z.string(),
});

const chapterMetaShape = z.object({
  id: z.number(),
  novelId: z.number(),
  title: z.string(),
  sortOrder: z.number(),
  status: chapterStatus,
  outline: z.string(),
  summary: z.string(),
  wordCount: z.number(),
  updatedAt: z.string(),
  plotLineIds: z.array(z.number()),
  emotionPhase,
  emotionValue: z.number().nullable(),
  emotionNote: z.string(),
});

function countWords(text: string): number {
  return text.replace(/\s/g, "").length;
}

async function touchNovel(ctx: Ctx, novelId: number) {
  const db = ctx.db<typeof schema>();
  await db
    .update(schema.novels)
    .set({ updatedAt: new Date() })
    .where(eq(schema.novels.id, novelId));
}

// ---------- AI 接入（用户自填 OpenAI 协议地址 + Key） ----------
// Key 只存服务端 ai_settings，任何 action 都不回显明文。
// 设置与调用只允许所有者（分享出去的协作者不能改 Key、也不能花额度）；
// 无 viewer 的内部调用（所有者自己的 Muse）放行。

function requireAiOwner(ctx: Ctx) {
  if (ctx.viewer && !ctx.viewer.isOwner) {
    throw new Error("AI 设置与调用只有工作台所有者能用。");
  }
}

const BLOCKED_AI_HOSTS = new Set([
  "169.254.169.254",
  "metadata.google.internal",
  "metadata",
]);

function normalizeBaseUrl(raw: string): string {
  let value = raw.trim();
  if (!value) throw new Error("请填写接口地址，例如 https://api.openai.com/v1");
  if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("接口地址格式不对，请填完整的地址，例如 https://api.openai.com/v1");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("接口地址只支持 http/https。");
  }
  if (BLOCKED_AI_HOSTS.has(url.hostname.toLowerCase())) {
    throw new Error("这个地址不能用作 AI 接口。");
  }
  let path = url.pathname.replace(/\/+$/, "");
  // 用户可能粘贴了完整的 chat/completions 或 models 地址，截回基础地址。
  path = path.replace(/\/(chat\/completions|models)$/, "");
  return `${url.origin}${path}`;
}

function candidateBases(baseUrl: string): string[] {
  const bases = [baseUrl];
  // 填了域名没带 /v1 时，404 后自动再试补上 /v1。
  if (!/\/v1$/.test(baseUrl)) bases.push(`${baseUrl}/v1`);
  return bases;
}

interface AiConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  maxTokens: number;
  systemPrompt: string;
  timeoutSecs: number;
  retryCount: number;
  profileId: number | null;
}

async function loadAiSettings(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const [row] = await db
    .select()
    .from(schema.aiSettings)
    .where(eq(schema.aiSettings.id, 1));
  return row ?? null;
}

function maskKey(apiKey: string): string {
  if (!apiKey) return "";
  return apiKey.length <= 8 ? "••••" : `${apiKey.slice(0, 3)}…${apiKey.slice(-4)}`;
}

async function loadAiProfiles(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  let profiles = await db
    .select()
    .from(schema.aiProfiles)
    .orderBy(asc(schema.aiProfiles.id));
  if (profiles.length === 0) {
    const legacy = await loadAiSettings(ctx);
    if (legacy?.baseUrl) {
      await db.insert(schema.aiProfiles).values({
        name: "默认",
        baseUrl: legacy.baseUrl,
        apiKey: legacy.apiKey,
        model: legacy.model,
        isDefault: 1,
      });
      profiles = await db
        .select()
        .from(schema.aiProfiles)
        .orderBy(asc(schema.aiProfiles.id));
    }
  }
  return profiles;
}

function publicAiSettings(
  row: Awaited<ReturnType<typeof loadAiSettings>>,
  profiles: Awaited<ReturnType<typeof loadAiProfiles>>,
  owner: boolean,
) {
  const def = profiles.find((p) => p.isDefault === 1) ?? profiles[0];
  return {
    configured: Boolean(def?.baseUrl && def?.model),
    baseUrl: owner ? def?.baseUrl ?? "" : "",
    model: owner ? def?.model ?? "" : "",
    temperature: row?.temperature ?? 0.8,
    maxTokens: row?.maxTokens ?? 0,
    systemPrompt: owner ? row?.systemPrompt ?? "" : "",
    timeoutSecs: row?.timeoutSecs ?? 240,
    retryCount: row?.retryCount ?? 1,
    taskPresets: owner ? row?.taskPresets ?? "{}" : "{}",
    hasKey: Boolean(def?.apiKey),
    keyHint: def?.apiKey ? maskKey(def.apiKey) : "",
    isOwner: owner,
    profiles: owner
      ? profiles.map((p) => ({
          id: p.id,
          name: p.name,
          baseUrl: p.baseUrl,
          model: p.model,
          isDefault: p.isDefault === 1,
          hasKey: Boolean(p.apiKey),
          keyHint: maskKey(p.apiKey),
        }))
      : [],
  };
}

class AiHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function extractAiError(status: number, bodyText: string): string {
  try {
    const parsed = JSON.parse(bodyText) as {
      error?: { message?: string } | string;
      message?: string;
    };
    const msg =
      typeof parsed.error === "string"
        ? parsed.error
        : parsed.error?.message ?? parsed.message;
    if (msg) return `接口返回 ${status}：${msg}`;
  } catch {
    // 非 JSON 响应走下面的截断文本。
  }
  const snippet = bodyText.replace(/\s+/g, " ").trim().slice(0, 300);
  return `接口返回 ${status}${snippet ? `：${snippet}` : ""}`;
}

async function aiFetchJson(
  url: string,
  apiKey: string,
  init: { method: string; body?: unknown },
  timeoutMs: number,
): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: init.method,
      headers: {
        "Content-Type": "application/json",
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    const name = e instanceof Error ? e.name : "";
    if (name === "TimeoutError" || name === "AbortError") {
      throw new Error(
        `请求超时（${Math.round(timeoutMs / 1000)} 秒没等到回复）。模型可能还在生成，或接口太慢，稍后重试，或换一个更快的模型。`,
      );
    }
    throw new Error(
      `连不上接口地址（${e instanceof Error ? e.message : "网络错误"}）。检查地址是否填对、服务是否在线。`,
    );
  }
  const text = await res.text();
  if (!res.ok) throw new AiHttpError(res.status, extractAiError(res.status, text));
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error("接口返回的不是 JSON，可能地址填错了（填到 /v1 为止，不要带 /chat/completions）。");
  }
}

interface AiMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

async function callChatCompletionOnce(
  config: AiConfig,
  messages: AiMessage[],
): Promise<{
  content: string;
  reasoning: string;
  model: string;
  finishReason: string;
  promptTokens: number | null;
  completionTokens: number | null;
  effectiveBaseUrl: string;
}> {
  let lastError: Error | null = null;
  for (const base of candidateBases(config.baseUrl)) {
    // 参数兼容重试：有的模型不收 temperature，有的只收 max_completion_tokens。
    let useTemperature = true;
    let tokenField: "max_tokens" | "max_completion_tokens" = "max_tokens";
    for (let attempt = 0; attempt < 3; attempt++) {
      const body: Record<string, unknown> = {
        model: config.model,
        messages,
        stream: false,
      };
      if (useTemperature) body.temperature = config.temperature;
      if (config.maxTokens > 0) body[tokenField] = config.maxTokens;
      try {
        const data = await aiFetchJson(
          `${base}/chat/completions`,
          config.apiKey,
          { method: "POST", body },
          config.timeoutSecs * 1000,
        );
        const choices = data.choices as
          | Array<{
              message?: { content?: unknown; reasoning_content?: unknown };
              finish_reason?: string;
            }>
          | undefined;
        const first = choices?.[0];
        const rawContent = first?.message?.content;
        let content = "";
        if (typeof rawContent === "string") content = rawContent;
        else if (Array.isArray(rawContent)) {
          content = rawContent
            .map((part) =>
              part && typeof part === "object" && "text" in part
                ? String((part as { text?: unknown }).text ?? "")
                : "",
            )
            .join("");
        }
        const reasoning =
          typeof first?.message?.reasoning_content === "string"
            ? first.message.reasoning_content
            : "";
        if (!content.trim()) {
          throw new Error(
            reasoning
              ? "模型只返回了思考内容、没有正文（可能 max_tokens 太小，思考就用完了）。把最大输出调大或设为 0（不限制）再试。"
              : "模型返回了空内容。换个模型，或把最大输出调大再试。",
          );
        }
        const usage = data.usage as
          | {
              prompt_tokens?: number;
              completion_tokens?: number;
              input_tokens?: number;
              output_tokens?: number;
            }
          | undefined;
        return {
          content,
          reasoning,
          model: typeof data.model === "string" ? data.model : config.model,
          finishReason: first?.finish_reason ?? "",
          promptTokens: usage?.prompt_tokens ?? usage?.input_tokens ?? null,
          completionTokens:
            usage?.completion_tokens ?? usage?.output_tokens ?? null,
          effectiveBaseUrl: base,
        };
      } catch (e) {
        if (e instanceof AiHttpError) {
          lastError = e;
          const msg = e.message;
          if (e.status === 400 && /max_tokens/.test(msg) && tokenField === "max_tokens") {
            tokenField = "max_completion_tokens";
            continue;
          }
          if (e.status === 400 && /temperature/.test(msg) && useTemperature) {
            useTemperature = false;
            continue;
          }
          if (e.status === 401 || e.status === 403) {
            throw new Error(`${msg}（多半是 Key 不对或没权限，检查 AI 设置里的 Key）`);
          }
          if (e.status === 404 || e.status === 405) break; // 试下一个候选地址
          throw e;
        }
        throw e;
      }
    }
  }
  throw new Error(
    `${lastError?.message ?? "接口无响应"}。检查地址是否填到 /v1 为止、模型名是否正确（可在 AI 设置里点「测试连接」拉模型列表）。`,
  );
}

async function callChatCompletion(
  config: AiConfig,
  messages: AiMessage[],
): ReturnType<typeof callChatCompletionOnce> {
  let lastError: Error | null = null;
  for (let attempt = 0; attempt <= config.retryCount; attempt++) {
    try {
      return await callChatCompletionOnce(config, messages);
    } catch (e) {
      lastError = e instanceof Error ? e : new Error(String(e));
      const status = e instanceof AiHttpError ? e.status : 0;
      const retryable =
        status === 429 || status >= 500 || lastError.message.startsWith("连不上接口");
      if (!retryable || attempt >= config.retryCount) throw lastError;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
  }
  throw lastError ?? new Error("生成失败");
}

async function resolveAiConfig(
  ctx: Ctx,
  overrides: {
    profileId?: number | null;
    baseUrl?: string;
    apiKey?: string;
    model?: string;
  },
): Promise<AiConfig> {
  const row = await loadAiSettings(ctx);
  const profiles = await loadAiProfiles(ctx);
  const profile =
    (overrides.profileId
      ? profiles.find((p) => p.id === overrides.profileId)
      : undefined) ??
    profiles.find((p) => p.isDefault === 1) ??
    profiles[0];
  const baseUrl = overrides.baseUrl?.trim()
    ? normalizeBaseUrl(overrides.baseUrl)
    : profile?.baseUrl ?? row?.baseUrl ?? "";
  const apiKey = overrides.apiKey?.trim()
    ? overrides.apiKey.trim()
    : profile?.apiKey ?? row?.apiKey ?? "";
  const model = overrides.model?.trim()
    ? overrides.model.trim()
    : profile?.model ?? row?.model ?? "";
  if (!baseUrl) throw new Error("还没填 AI 接口地址。点右上角「AI 设置」填 OpenAI 协议地址和 Key。");
  if (!model) throw new Error("还没填模型名。点右上角「AI 设置」，测试连接后从模型列表里选一个。");
  return {
    baseUrl,
    apiKey,
    model,
    temperature: row?.temperature ?? 0.8,
    maxTokens: row?.maxTokens ?? 0,
    systemPrompt: row?.systemPrompt ?? "",
    timeoutSecs: row?.timeoutSecs ?? 240,
    retryCount: row?.retryCount ?? 1,
    profileId: profile?.id ?? null,
  };
}


// ---------- 流式生成 / 模板 / 版本等共用件 ----------

function parseJsonArray(text: string): unknown[] | null {
  const cleaned = text.replace(/```(?:json)?/gi, "").trim();
  const start = cleaned.indexOf("[");
  const end = cleaned.lastIndexOf("]");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as unknown;
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function insertTopicsFromAiText(
  ctx: Ctx,
  content: string,
  brief: string,
): Promise<number[]> {
  const parsed = parseJsonArray(content);
  if (!parsed || parsed.length === 0) return [];
  const clampScore = (v: unknown) => {
    const n = typeof v === "number" ? v : Number(v);
    return Number.isFinite(n) ? Math.max(0, Math.min(10, Math.round(n))) : 0;
  };
  const str = (v: unknown, max: number) =>
    typeof v === "string" ? v.trim().slice(0, max) : "";
  const db = ctx.db<typeof schema>();
  const ids: number[] = [];
  for (const item of parsed.slice(0, 8)) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const title = str(o.title, 100);
    if (!title) continue;
    const scores =
      o.scores && typeof o.scores === "object"
        ? (o.scores as Record<string, unknown>)
        : {};
    const [row] = await db
      .insert(schema.topics)
      .values({
        title,
        genre: str(o.genre, 50),
        sellingPoint: str(o.sellingPoint, 2000),
        mechanism: str(o.mechanism, 4000),
        hook: str(o.hook, 4000),
        engine: str(o.engine, 4000),
        emotionEngine: str(o.emotionEngine, 4000),
        contrast: str(o.contrast, 4000),
        risk: str(o.risk, 2000),
        brief,
        source: "AI生成",
        status: "待选",
        scoreHook: clampScore(scores.hook),
        scoreEmotion: clampScore(scores.emotion),
        scoreContrast: clampScore(scores.contrast),
        scorePayoff: clampScore(scores.payoff),
        scoreLongevity: clampScore(scores.longevity),
        scoreReason: str(o.scoreReason, 2000),
      })
      .returning();
    if (row) ids.push(row.id);
  }
  return ids;
}

const BUILTIN_TEMPLATES: Array<{
  key: string;
  name: string;
  category: string;
  content: string;
}> = [
  {
    key: "fanqie",
    name: "番茄作者",
    category: "系统",
    content:
      "你是番茄小说网文作者，无脑爽文，快节奏，重点审查剧情节奏。开篇三章必须立住钩子与第一个爽点；每章都要有推进和章末钩子，不写无效日常，不拖沓解释设定。",
  },
  {
    key: "fast-deai",
    name: "快短准狠+去AI味",
    category: "风格",
    content:
      "文风：快、短、准、狠，并去掉AI味。删套话和总结腔，句式不要工整排比，对话口语化，细节接地气；多用动作和对话推进，少用形容词堆砌与心理独白；不要出现「不禁」「仿佛」「这一刻」之类的AI高频词。",
  },
  {
    key: "phone-format",
    name: "手机排版",
    category: "排版",
    content:
      "手机排版规则：每句独立成行；说话前用冒号引出；不用分号；段落短，一段不超过两三句；不缩进；对话与叙述分行。不改变情节与字数，只调整排版与标点。",
  },
  {
    key: "spend-payoff",
    name: "收益当场消费",
    category: "爽点",
    content:
      "到账/收益必须在文中当场消费成可见爽点：钱、额度、奖励一到账，立刻在同一章内花掉或兑现成实物、地位、证据、人情，让打压者当场看见、围观者当场改口；不许只让数字躺在账户里，不许把爽点推迟到后面章节。",
  },
  {
    key: "system-minimal",
    name: "系统提示极简",
    category: "排版",
    content:
      "系统提示极简排版，一人一行，格式如：【检测到周芸，偏心诬陷、纵容殴打】换行「叮！到账1000万元」。不要写事件编号，不要拆账、封顶、系数、兑换等任何说明。",
  },
];

async function ensureBuiltinTemplates(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const existing = await db.select().from(schema.promptTemplates);
  if (existing.length > 0) return existing;
  for (const [i, t] of BUILTIN_TEMPLATES.entries()) {
    await db.insert(schema.promptTemplates).values({
      name: t.name,
      category: t.category,
      content: t.content,
      builtinKey: t.key,
      sortOrder: i,
    });
  }
  return db
    .select()
    .from(schema.promptTemplates)
    .orderBy(asc(schema.promptTemplates.sortOrder), asc(schema.promptTemplates.id));
}

async function snapshotChapterRow(
  ctx: Ctx,
  chapter: {
    id: number;
    novelId: number;
    title: string;
    outline: string;
    summary: string;
    content: string;
  },
  source: string,
) {
  const db = ctx.db<typeof schema>();
  await db.insert(schema.chapterVersions).values({
    novelId: chapter.novelId,
    chapterId: chapter.id,
    title: chapter.title,
    outline: chapter.outline,
    summary: chapter.summary,
    content: chapter.content,
    source,
  });
  const versions = await db
    .select()
    .from(schema.chapterVersions)
    .where(eq(schema.chapterVersions.chapterId, chapter.id))
    .orderBy(desc(schema.chapterVersions.id));
  for (const old of versions.slice(30)) {
    await db
      .delete(schema.chapterVersions)
      .where(eq(schema.chapterVersions.id, old.id));
  }
}

async function runAiJob(
  ctx: Ctx,
  jobId: number,
  config: AiConfig,
  messages: AiMessage[],
  task: string,
  novelId: number | null,
  chapterId: number | null,
) {
  const db = ctx.db<typeof schema>();
  const started = Date.now();
  let content = "";
  let reasoning = "";
  let promptTokens: number | null = null;
  let completionTokens: number | null = null;
  let model = config.model;
  let lastFlush = 0;
  let lastCancelCheck = 0;
  const flush = async (force = false) => {
    const now = Date.now();
    if (!force && now - lastFlush < 400) return;
    lastFlush = now;
    await db
      .update(schema.aiJobs)
      .set({ partial: content, reasoning, updatedAt: new Date() })
      .where(eq(schema.aiJobs.id, jobId));
  };
  const checkCancel = async (): Promise<boolean> => {
    const now = Date.now();
    if (now - lastCancelCheck < 800) return false;
    lastCancelCheck = now;
    const [job] = await db
      .select()
      .from(schema.aiJobs)
      .where(eq(schema.aiJobs.id, jobId));
    return job?.cancelRequested === 1;
  };
  try {
    let lastError: Error | null = null;
    let streamed = false;
    outer: for (const base of candidateBases(config.baseUrl)) {
      let useTemperature = true;
      let tokenField: "max_tokens" | "max_completion_tokens" = "max_tokens";
      let useStreamOptions = true;
      for (let attempt = 0; attempt < 4; attempt++) {
        const body: Record<string, unknown> = {
          model: config.model,
          messages,
          stream: true,
        };
        if (useStreamOptions) body.stream_options = { include_usage: true };
        if (useTemperature) body.temperature = config.temperature;
        if (config.maxTokens > 0) body[tokenField] = config.maxTokens;
        let res: Response;
        try {
          res = await fetch(`${base}/chat/completions`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(config.apiKey
                ? { Authorization: `Bearer ${config.apiKey}` }
                : {}),
            },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(config.timeoutSecs * 1000),
          });
        } catch (e) {
          const name = e instanceof Error ? e.name : "";
          throw new Error(
            name === "TimeoutError" || name === "AbortError"
              ? `请求超时（${config.timeoutSecs} 秒）。模型可能还在生成，或接口太慢，稍后重试或换更快的模型。`
              : `连不上接口地址（${e instanceof Error ? e.message : "网络错误"}）。检查地址与服务状态。`,
          );
        }
        if (!res.ok) {
          const text = await res.text();
          const err = new AiHttpError(res.status, extractAiError(res.status, text));
          lastError = err;
          if (res.status === 400 && /stream_options/.test(err.message) && useStreamOptions) {
            useStreamOptions = false;
            continue;
          }
          if (res.status === 400 && /max_tokens/.test(err.message) && tokenField === "max_tokens") {
            tokenField = "max_completion_tokens";
            continue;
          }
          if (res.status === 400 && /temperature/.test(err.message) && useTemperature) {
            useTemperature = false;
            continue;
          }
          if (res.status === 401 || res.status === 403) {
            throw new Error(`${err.message}（多半是 Key 不对或没权限，检查 AI 设置里的 Key）`);
          }
          if (res.status === 404 || res.status === 405) continue outer;
          throw err;
        }
        const contentType = res.headers.get("content-type") ?? "";
        if (!contentType.includes("text/event-stream") || !res.body) {
          // 上游不支持流式，直接按普通 JSON 解析。
          const data = (await res.json()) as Record<string, unknown>;
          const choices = data.choices as
            | Array<{ message?: { content?: unknown; reasoning_content?: unknown } }>
            | undefined;
          const raw = choices?.[0]?.message?.content;
          content = typeof raw === "string" ? raw : "";
          reasoning =
            typeof choices?.[0]?.message?.reasoning_content === "string"
              ? (choices[0].message.reasoning_content as string)
              : "";
          const usage = data.usage as
            | { prompt_tokens?: number; completion_tokens?: number }
            | undefined;
          promptTokens = usage?.prompt_tokens ?? null;
          completionTokens = usage?.completion_tokens ?? null;
          if (typeof data.model === "string") model = data.model;
          streamed = true;
          break outer;
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let cancelled = false;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith("data:")) continue;
            const payload = trimmed.slice(5).trim();
            if (!payload || payload === "[DONE]") continue;
            try {
              const chunk = JSON.parse(payload) as {
                model?: string;
                choices?: Array<{
                  delta?: { content?: unknown; reasoning_content?: unknown };
                  message?: { content?: unknown };
                }>;
                usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
              };
              if (chunk.model) model = chunk.model;
              const delta = chunk.choices?.[0]?.delta;
              if (typeof delta?.content === "string") content += delta.content;
              if (typeof delta?.reasoning_content === "string")
                reasoning += delta.reasoning_content;
              if (chunk.usage) {
                promptTokens = chunk.usage.prompt_tokens ?? promptTokens;
                completionTokens =
                  chunk.usage.completion_tokens ?? completionTokens;
              }
            } catch {
              // 忽略无法解析的 SSE 行。
            }
          }
          await flush();
          if (await checkCancel()) {
            cancelled = true;
            await reader.cancel().catch(() => undefined);
            break;
          }
        }
        if (cancelled) {
          await db
            .update(schema.aiJobs)
            .set({
              status: "cancelled",
              partial: content,
              result: content,
              reasoning,
              elapsedMs: Date.now() - started,
              updatedAt: new Date(),
            })
            .where(eq(schema.aiJobs.id, jobId));
          return;
        }
        streamed = true;
        break outer;
      }
    }
    if (!streamed) {
      throw new Error(
        `${lastError?.message ?? "接口无响应"}。检查地址是否填到 /v1 为止、模型名是否正确。`,
      );
    }
    if (!content.trim()) {
      throw new Error(
        reasoning
          ? "模型只返回了思考内容、没有正文（可能 max_tokens 太小）。把最大输出调大或设为 0 再试。"
          : "模型返回了空内容。换个模型，或把最大输出调大再试。",
      );
    }
    const elapsedMs = Date.now() - started;
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    await db.insert(schema.aiRuns).values({
      novelId,
      chapterId,
      task,
      model,
      prompt: (lastUser?.content ?? "").slice(0, 60000),
      result: content,
      promptTokens,
      completionTokens,
      elapsedMs,
    });
    await db
      .update(schema.aiJobs)
      .set({
        status: "done",
        partial: content,
        result: content,
        reasoning,
        model,
        promptTokens,
        completionTokens,
        elapsedMs,
        updatedAt: new Date(),
      })
      .where(eq(schema.aiJobs.id, jobId));
  } catch (e) {
    await db
      .update(schema.aiJobs)
      .set({
        status: "error",
        partial: content,
        reasoning,
        error: e instanceof Error ? e.message : "生成失败",
        elapsedMs: Date.now() - started,
        updatedAt: new Date(),
      })
      .where(eq(schema.aiJobs.id, jobId))
      .catch(() => undefined);
  }
}

const aiSettingsShape = z.object({
  configured: z.boolean(),
  baseUrl: z.string(),
  model: z.string(),
  temperature: z.number(),
  maxTokens: z.number(),
  systemPrompt: z.string(),
  timeoutSecs: z.number(),
  retryCount: z.number(),
  taskPresets: z.string(),
  hasKey: z.boolean(),
  keyHint: z.string(),
  isOwner: z.boolean(),
  profiles: z.array(
    z.object({
      id: z.number(),
      name: z.string(),
      baseUrl: z.string(),
      model: z.string(),
      isDefault: z.boolean(),
      hasKey: z.boolean(),
      keyHint: z.string(),
    }),
  ),
});

export const Actions = {
  listNovels: defineAction({
    description: "列出全部小说及各自的章节数与总字数，按最近更新排序。",
    request: z.object({}),
    response: z.object({
      novels: z.array(
        novelShape.extend({
          chapterCount: z.number(),
          totalWords: z.number(),
          openForeshadows: z.number(),
          outlineWordCount: z.number(),
          detailedOutlineCount: z.number(),
          mainLineCount: z.number(),
          sideLineCount: z.number(),
          hiddenLineCount: z.number(),
          emotionPlannedCount: z.number(),
          emotionArcCount: z.number(),
          contrastGroupCount: z.number(),
          contrastMilestoneCount: z.number(),
          maxSuppressStreak: z.number(),
        }),
      ),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.novels)
        .orderBy(desc(schema.novels.updatedAt));
      const allChapters = await db.select().from(schema.chapters);
      const allForeshadows = await db.select().from(schema.foreshadows);
      const allPlotLines = await db.select().from(schema.plotLines);
      const allEmotionArcs = await db.select().from(schema.emotionArcs);
      const allContrastGroups = await db.select().from(schema.contrastGroups);
      const allContrastMilestones = await db.select().from(schema.contrastMilestones);
      return {
        novels: rows.map((n) => {
          const mine = allChapters
            .filter((c) => c.novelId === n.id)
            .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
          let suppressStreak = 0;
          let maxSuppressStreak = 0;
          for (const c of mine) {
            suppressStreak = c.emotionPhase === "抑" ? suppressStreak + 1 : 0;
            maxSuppressStreak = Math.max(maxSuppressStreak, suppressStreak);
          }
          const myLines = allPlotLines.filter((p) => p.novelId === n.id);
          return {
            id: n.id,
            title: n.title,
            genre: n.genre,
            status: n.status,
            synopsis: n.synopsis,
            outline: n.outline,
            volumeOutline: n.volumeOutline,
            styleNotes: n.styleNotes,
            updatedAt: n.updatedAt.toISOString(),
            chapterCount: mine.length,
            totalWords: mine.reduce((sum, c) => sum + countWords(c.content), 0),
            openForeshadows: allForeshadows.filter(
              (f) => f.novelId === n.id && (f.status === "已埋设" || f.status === "推进中"),
            ).length,
            outlineWordCount: countWords(n.outline),
            detailedOutlineCount: mine.filter((c) => c.outline.trim()).length,
            mainLineCount: myLines.filter((p) => p.kind === "主线").length,
            sideLineCount: myLines.filter((p) => p.kind === "支线").length,
            hiddenLineCount: myLines.filter((p) => p.kind === "隐藏线").length,
            emotionPlannedCount: mine.filter((c) => c.emotionPhase !== "未规划").length,
            emotionArcCount: allEmotionArcs.filter((a) => a.novelId === n.id).length,
            contrastGroupCount: allContrastGroups.filter((g) => g.novelId === n.id && g.status !== "已放弃").length,
            contrastMilestoneCount: allContrastMilestones.filter((m) => m.novelId === n.id).length,
            maxSuppressStreak,
          };
        }),
      };
    },
  }),

  createNovel: defineAction({
    description: "新建一本小说，可填书名、题材、状态、简介与完整大纲。",
    request: z.object({
      title: z.string().trim().min(1, "书名不能为空").max(100),
      genre: z.string().trim().max(50).default(""),
      status: novelStatus.default("构思中"),
      synopsis: z.string().max(2000).default(""),
      outline: z.string().max(100000).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .insert(schema.novels)
        .values({
          title: args.title,
          genre: args.genre,
          status: args.status,
          synopsis: args.synopsis,
          outline: args.outline,
        })
        .returning();
      if (!row) throw new Error("新建小说失败，请重试");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  updateNovel: defineAction({
    description: "更新小说的书名、题材、状态、简介、完整大纲、卷纲与文风要求。",
    request: z.object({
      id: z.number().int().positive(),
      title: z.string().trim().min(1, "书名不能为空").max(100),
      genre: z.string().trim().max(50),
      status: novelStatus,
      synopsis: z.string().max(2000),
      outline: z.string().max(100000),
      volumeOutline: z.string().max(60000),
      styleNotes: z.string().max(5000),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.novels)
        .set({
          title: args.title,
          genre: args.genre,
          status: args.status,
          synopsis: args.synopsis,
          outline: args.outline,
          volumeOutline: args.volumeOutline,
          styleNotes: args.styleNotes,
          updatedAt: new Date(),
        })
        .where(eq(schema.novels.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteNovel: defineAction({
    description: "删除一本小说及其全部章节、剧情线、情绪弧、对照组、人物、世界观、伏笔与素材。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const statements: BatchItem<"sqlite">[] = [
        db
          .delete(schema.chapterPlotLines)
          .where(eq(schema.chapterPlotLines.novelId, args.id)),
        db.delete(schema.plotLines).where(eq(schema.plotLines.novelId, args.id)),
        db.delete(schema.emotionArcs).where(eq(schema.emotionArcs.novelId, args.id)),
        db.delete(schema.contrastMilestones).where(eq(schema.contrastMilestones.novelId, args.id)),
        db.delete(schema.contrastGroups).where(eq(schema.contrastGroups.novelId, args.id)),
        db.delete(schema.chapters).where(eq(schema.chapters.novelId, args.id)),
        db.delete(schema.characters).where(eq(schema.characters.novelId, args.id)),
        db.delete(schema.worldEntries).where(eq(schema.worldEntries.novelId, args.id)),
        db.delete(schema.foreshadows).where(eq(schema.foreshadows.novelId, args.id)),
        db.delete(schema.materials).where(eq(schema.materials.novelId, args.id)),
        db.delete(schema.aiRuns).where(eq(schema.aiRuns.novelId, args.id)),
        db.delete(schema.chapterVersions).where(eq(schema.chapterVersions.novelId, args.id)),
        db.delete(schema.aiJobs).where(eq(schema.aiJobs.novelId, args.id)),
        db
          .update(schema.topics)
          .set({ novelId: null, status: "收藏", updatedAt: new Date() })
          .where(eq(schema.topics.novelId, args.id)),
        db.delete(schema.novels).where(eq(schema.novels.id, args.id)),
      ];
      const [first, ...rest] = statements;
      if (first) await db.batch([first, ...rest]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  getNovel: defineAction({
    description: "读取一本小说的全部资料：章节目录（不含正文，含每章推进的剧情线与情绪规划）、剧情线（主线/支线/隐藏线）、情绪弧（先抑后扬）、对照组与成长对照节点（主角↔反派镜像对照、双线成长）、人物、世界观、伏笔与素材。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({
      chapters: z.array(chapterMetaShape),
      plotLines: z.array(
        z.object({
          id: z.number(),
          kind: plotLineKind,
          title: z.string(),
          goal: z.string(),
          detail: z.string(),
          status: plotLineStatus,
          startChapter: z.string(),
          payoffChapter: z.string(),
          characters: z.string(),
          sortOrder: z.number(),
          chapterIds: z.array(z.number()),
        }),
      ),
      emotionArcs: z.array(
        z.object({
          id: z.number(),
          pattern: emotionPattern,
          title: z.string(),
          suppress: z.string(),
          turning: z.string(),
          payoff: z.string(),
          status: emotionArcStatus,
          startChapter: z.string(),
          payoffChapter: z.string(),
          characters: z.string(),
          sortOrder: z.number(),
        }),
      ),
      contrastGroups: z.array(
        z.object({
          id: z.number(),
          kind: contrastKind,
          title: z.string(),
          leftName: z.string(),
          leftRole: z.string(),
          rightName: z.string(),
          rightRole: z.string(),
          axis: z.string(),
          mirror: z.string(),
          divergence: z.string(),
          theme: z.string(),
          status: contrastStatus,
          sortOrder: z.number(),
        }),
      ),
      contrastMilestones: z.array(
        z.object({
          id: z.number(),
          groupId: z.number(),
          chapterNum: z.number(),
          title: z.string(),
          eventKind: contrastEventKind,
          leftGrowth: z.string(),
          rightGrowth: z.string(),
          leftPower: z.number().nullable(),
          rightPower: z.number().nullable(),
          note: z.string(),
          sortOrder: z.number(),
        }),
      ),
      characters: z.array(
        z.object({
          id: z.number(),
          name: z.string(),
          role: z.string(),
          profile: z.string(),
        }),
      ),
      worldEntries: z.array(
        z.object({
          id: z.number(),
          category: z.string(),
          title: z.string(),
          content: z.string(),
        }),
      ),
      foreshadows: z.array(
        z.object({
          id: z.number(),
          title: z.string(),
          detail: z.string(),
          plantedChapter: z.string(),
          plannedPayoff: z.string(),
          status: foreshadowStatus,
        }),
      ),
      materials: z.array(
        z.object({
          id: z.number(),
          kind: materialKind,
          title: z.string(),
          content: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const chapterRows = await db
        .select()
        .from(schema.chapters)
        .where(eq(schema.chapters.novelId, args.id))
        .orderBy(asc(schema.chapters.sortOrder), asc(schema.chapters.id));
      const characterRows = await db
        .select()
        .from(schema.characters)
        .where(eq(schema.characters.novelId, args.id))
        .orderBy(asc(schema.characters.id));
      const worldRows = await db
        .select()
        .from(schema.worldEntries)
        .where(eq(schema.worldEntries.novelId, args.id))
        .orderBy(asc(schema.worldEntries.id));
      const foreshadowRows = await db
        .select()
        .from(schema.foreshadows)
        .where(eq(schema.foreshadows.novelId, args.id))
        .orderBy(asc(schema.foreshadows.id));
      const materialRows = await db
        .select()
        .from(schema.materials)
        .where(eq(schema.materials.novelId, args.id))
        .orderBy(asc(schema.materials.id));
      const plotLineRows = await db
        .select()
        .from(schema.plotLines)
        .where(eq(schema.plotLines.novelId, args.id))
        .orderBy(asc(schema.plotLines.sortOrder), asc(schema.plotLines.id));
      const linkRows = await db
        .select()
        .from(schema.chapterPlotLines)
        .where(eq(schema.chapterPlotLines.novelId, args.id));
      const emotionArcRows = await db
        .select()
        .from(schema.emotionArcs)
        .where(eq(schema.emotionArcs.novelId, args.id))
        .orderBy(asc(schema.emotionArcs.sortOrder), asc(schema.emotionArcs.id));
      const contrastGroupRows = await db
        .select()
        .from(schema.contrastGroups)
        .where(eq(schema.contrastGroups.novelId, args.id))
        .orderBy(asc(schema.contrastGroups.sortOrder), asc(schema.contrastGroups.id));
      const contrastMilestoneRows = await db
        .select()
        .from(schema.contrastMilestones)
        .where(eq(schema.contrastMilestones.novelId, args.id))
        .orderBy(asc(schema.contrastMilestones.sortOrder), asc(schema.contrastMilestones.id));
      return {
        chapters: chapterRows.map((c) => ({
          id: c.id,
          novelId: c.novelId,
          title: c.title,
          sortOrder: c.sortOrder,
          status: c.status,
          outline: c.outline,
          summary: c.summary,
          wordCount: countWords(c.content),
          updatedAt: c.updatedAt.toISOString(),
          plotLineIds: linkRows
            .filter((l) => l.chapterId === c.id)
            .map((l) => l.plotLineId),
          emotionPhase: c.emotionPhase,
          emotionValue: c.emotionValue,
          emotionNote: c.emotionNote,
        })),
        plotLines: plotLineRows.map((p) => ({
          id: p.id,
          kind: p.kind,
          title: p.title,
          goal: p.goal,
          detail: p.detail,
          status: p.status,
          startChapter: p.startChapter,
          payoffChapter: p.payoffChapter,
          characters: p.characters,
          sortOrder: p.sortOrder,
          chapterIds: linkRows
            .filter((l) => l.plotLineId === p.id)
            .map((l) => l.chapterId),
        })),
        emotionArcs: emotionArcRows.map((a) => ({
          id: a.id,
          pattern: a.pattern,
          title: a.title,
          suppress: a.suppress,
          turning: a.turning,
          payoff: a.payoff,
          status: a.status,
          startChapter: a.startChapter,
          payoffChapter: a.payoffChapter,
          characters: a.characters,
          sortOrder: a.sortOrder,
        })),
        contrastGroups: contrastGroupRows.map((g) => ({
          id: g.id,
          kind: g.kind,
          title: g.title,
          leftName: g.leftName,
          leftRole: g.leftRole,
          rightName: g.rightName,
          rightRole: g.rightRole,
          axis: g.axis,
          mirror: g.mirror,
          divergence: g.divergence,
          theme: g.theme,
          status: g.status,
          sortOrder: g.sortOrder,
        })),
        contrastMilestones: contrastMilestoneRows.map((m) => ({
          id: m.id,
          groupId: m.groupId,
          chapterNum: m.chapterNum,
          title: m.title,
          eventKind: m.eventKind,
          leftGrowth: m.leftGrowth,
          rightGrowth: m.rightGrowth,
          leftPower: m.leftPower,
          rightPower: m.rightPower,
          note: m.note,
          sortOrder: m.sortOrder,
        })),
        characters: characterRows.map((c) => ({
          id: c.id,
          name: c.name,
          role: c.role,
          profile: c.profile,
        })),
        worldEntries: worldRows.map((w) => ({
          id: w.id,
          category: w.category,
          title: w.title,
          content: w.content,
        })),
        foreshadows: foreshadowRows.map((f) => ({
          id: f.id,
          title: f.title,
          detail: f.detail,
          plantedChapter: f.plantedChapter,
          plannedPayoff: f.plannedPayoff,
          status: f.status,
        })),
        materials: materialRows.map((m) => ({
          id: m.id,
          kind: m.kind,
          title: m.title,
          content: m.content,
        })),
      };
    },
  }),

  getChapter: defineAction({
    description: "读取单个章节的正文全文。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({
      id: z.number(),
      content: z.string(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .select()
        .from(schema.chapters)
        .where(eq(schema.chapters.id, args.id));
      if (!row) throw new Error("章节不存在，可能已被删除");
      return { id: row.id, content: row.content };
    },
  }),

  createChapter: defineAction({
    description: "在指定小说末尾新建一章。",
    request: z.object({
      novelId: z.number().int().positive(),
      title: z.string().trim().min(1, "章名不能为空").max(100),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select()
        .from(schema.chapters)
        .where(eq(schema.chapters.novelId, args.novelId));
      const nextOrder =
        existing.reduce((max, c) => Math.max(max, c.sortOrder), -1) + 1;
      const [row] = await db
        .insert(schema.chapters)
        .values({ novelId: args.novelId, title: args.title, sortOrder: nextOrder })
        .returning();
      if (!row) throw new Error("新建章节失败，请重试");
      await touchNovel(ctx, args.novelId);
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  updateChapter: defineAction({
    description: "保存章节的标题、状态、本章细纲、摘要与正文。",
    request: z.object({
      id: z.number().int().positive(),
      title: z.string().trim().min(1, "章名不能为空").max(100),
      status: chapterStatus,
      outline: z.string().max(20000),
      summary: z.string().max(5000),
      content: z.string().max(300000),
      snapshotReason: z.string().trim().max(50).default(""),
    }),
    response: z.object({ ok: z.boolean(), wordCount: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [existing] = await db
        .select()
        .from(schema.chapters)
        .where(eq(schema.chapters.id, args.id));
      if (!existing) throw new Error("章节不存在，可能已被删除");
      if (
        args.snapshotReason &&
        (existing.content !== args.content || existing.outline !== args.outline)
      ) {
        await snapshotChapterRow(ctx, existing, args.snapshotReason);
      }
      await db
        .update(schema.chapters)
        .set({
          title: args.title,
          status: args.status,
          outline: args.outline,
          summary: args.summary,
          content: args.content,
          updatedAt: new Date(),
        })
        .where(eq(schema.chapters.id, args.id));
      await touchNovel(ctx, existing.novelId);
      ctx.invalidateQueries();
      return { ok: true, wordCount: countWords(args.content) };
    },
  }),

  createChaptersBatch: defineAction({
    description: "一次批量新建多章空章节（先建章、逐章填细纲，再写正文）。",
    request: z.object({
      novelId: z.number().int().positive(),
      count: z.number().int().min(1, "至少建 1 章").max(100, "一次最多建 100 章"),
    }),
    response: z.object({ created: z.number(), firstId: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select()
        .from(schema.chapters)
        .where(eq(schema.chapters.novelId, args.novelId));
      const startOrder =
        existing.reduce((max, c) => Math.max(max, c.sortOrder), -1) + 1;
      const rows = await db
        .insert(schema.chapters)
        .values(
          Array.from({ length: args.count }, (_, i) => ({
            novelId: args.novelId,
            title: "待定标题",
            sortOrder: startOrder + i,
          })),
        )
        .returning();
      const first = rows[0];
      if (!first) throw new Error("批量建章失败，请重试");
      await touchNovel(ctx, args.novelId);
      ctx.invalidateQueries();
      return { created: rows.length, firstId: first.id };
    },
  }),

  updateChapterOutline: defineAction({
    description: "只保存某一章的细纲（在大纲总览里逐章填写时用，不动正文）。",
    request: z.object({
      id: z.number().int().positive(),
      outline: z.string().max(20000),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [existing] = await db
        .select()
        .from(schema.chapters)
        .where(eq(schema.chapters.id, args.id));
      if (!existing) throw new Error("章节不存在，可能已被删除");
      await db
        .update(schema.chapters)
        .set({ outline: args.outline, updatedAt: new Date() })
        .where(eq(schema.chapters.id, args.id));
      await touchNovel(ctx, existing.novelId);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteChapter: defineAction({
    description: "删除一个章节（同时解除它与剧情线的关联）。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const statements: BatchItem<"sqlite">[] = [
        db
          .delete(schema.chapterVersions)
          .where(eq(schema.chapterVersions.chapterId, args.id)),
        db
          .delete(schema.chapterPlotLines)
          .where(eq(schema.chapterPlotLines.chapterId, args.id)),
        db.delete(schema.chapters).where(eq(schema.chapters.id, args.id)),
      ];
      const [first, ...rest] = statements;
      if (first) await db.batch([first, ...rest]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  moveChapter: defineAction({
    description: "把章节上移或下移一位，调整章节顺序。",
    request: z.object({
      id: z.number().int().positive(),
      direction: z.enum(["up", "down"]),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [current] = await db
        .select()
        .from(schema.chapters)
        .where(eq(schema.chapters.id, args.id));
      if (!current) throw new Error("章节不存在，可能已被删除");
      const siblings = await db
        .select()
        .from(schema.chapters)
        .where(eq(schema.chapters.novelId, current.novelId))
        .orderBy(asc(schema.chapters.sortOrder), asc(schema.chapters.id));
      const index = siblings.findIndex((c) => c.id === args.id);
      const swapIndex = args.direction === "up" ? index - 1 : index + 1;
      const other = siblings[swapIndex];
      if (!other) return { ok: true };
      // Renumber the whole list so order stays unambiguous after swaps.
      const reordered = [...siblings];
      reordered[index] = other;
      reordered[swapIndex] = current;
      const statements: BatchItem<"sqlite">[] = reordered.map((c, i) =>
        db
          .update(schema.chapters)
          .set({ sortOrder: i })
          .where(eq(schema.chapters.id, c.id)),
      );
      const [first, ...rest] = statements;
      if (first) await db.batch([first, ...rest]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  savePlotLine: defineAction({
    description: "新增或更新一条剧情线（主线/支线/隐藏线，支线可多条；传 id 为更新，不传为新增）。goal：主线/支线填核心目标，隐藏线填真相；payoffChapter：计划收束章节，隐藏线填计划揭晓。",
    request: z.object({
      id: z.number().int().positive().nullable().default(null),
      novelId: z.number().int().positive(),
      kind: plotLineKind.default("支线"),
      title: z.string().trim().min(1, "剧情线名不能为空").max(100),
      goal: z.string().max(5000).default(""),
      detail: z.string().max(10000).default(""),
      status: plotLineStatus.default("未开始"),
      startChapter: z.string().trim().max(100).default(""),
      payoffChapter: z.string().trim().max(200).default(""),
      characters: z.string().trim().max(500).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      if (args.id) {
        await db
          .update(schema.plotLines)
          .set({
            kind: args.kind,
            title: args.title,
            goal: args.goal,
            detail: args.detail,
            status: args.status,
            startChapter: args.startChapter,
            payoffChapter: args.payoffChapter,
            characters: args.characters,
            updatedAt: new Date(),
          })
          .where(eq(schema.plotLines.id, args.id));
        await touchNovel(ctx, args.novelId);
        ctx.invalidateQueries();
        return { id: args.id };
      }
      const existing = await db
        .select()
        .from(schema.plotLines)
        .where(eq(schema.plotLines.novelId, args.novelId));
      const nextOrder =
        existing.reduce((max, p) => Math.max(max, p.sortOrder), -1) + 1;
      const [row] = await db
        .insert(schema.plotLines)
        .values({
          novelId: args.novelId,
          kind: args.kind,
          title: args.title,
          goal: args.goal,
          detail: args.detail,
          status: args.status,
          startChapter: args.startChapter,
          payoffChapter: args.payoffChapter,
          characters: args.characters,
          sortOrder: nextOrder,
        })
        .returning();
      if (!row) throw new Error("保存剧情线失败，请重试");
      await touchNovel(ctx, args.novelId);
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deletePlotLine: defineAction({
    description: "删除一条剧情线（同时解除它与各章节的关联，章节本身保留）。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const statements: BatchItem<"sqlite">[] = [
        db
          .delete(schema.chapterPlotLines)
          .where(eq(schema.chapterPlotLines.plotLineId, args.id)),
        db.delete(schema.plotLines).where(eq(schema.plotLines.id, args.id)),
      ];
      const [first, ...rest] = statements;
      if (first) await db.batch([first, ...rest]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  movePlotLine: defineAction({
    description: "把一条剧情线在同类（主线/支线/隐藏线）中上移或下移一位。",
    request: z.object({
      id: z.number().int().positive(),
      direction: z.enum(["up", "down"]),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [current] = await db
        .select()
        .from(schema.plotLines)
        .where(eq(schema.plotLines.id, args.id));
      if (!current) throw new Error("剧情线不存在，可能已被删除");
      const siblings = (
        await db
          .select()
          .from(schema.plotLines)
          .where(eq(schema.plotLines.novelId, current.novelId))
          .orderBy(asc(schema.plotLines.sortOrder), asc(schema.plotLines.id))
      ).filter((p) => p.kind === current.kind);
      const index = siblings.findIndex((p) => p.id === args.id);
      const swapIndex = args.direction === "up" ? index - 1 : index + 1;
      const other = siblings[swapIndex];
      if (!other) return { ok: true };
      const reordered = [...siblings];
      reordered[index] = other;
      reordered[swapIndex] = current;
      // Renumber within the kind group, keeping the group's order slots.
      const slots = siblings.map((p) => p.sortOrder);
      const statements: BatchItem<"sqlite">[] = reordered.map((p, i) =>
        db
          .update(schema.plotLines)
          .set({ sortOrder: slots[i] ?? i })
          .where(eq(schema.plotLines.id, p.id)),
      );
      const [first, ...rest] = statements;
      if (first) await db.batch([first, ...rest]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setChapterPlotLines: defineAction({
    description: "设置某一章推进的剧情线（传该章关联的全部剧情线 id，覆盖原有关联；传空数组即解除全部）。",
    request: z.object({
      chapterId: z.number().int().positive(),
      plotLineIds: z.array(z.number().int().positive()).max(50),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [chapter] = await db
        .select()
        .from(schema.chapters)
        .where(eq(schema.chapters.id, args.chapterId));
      if (!chapter) throw new Error("章节不存在，可能已被删除");
      const novelLines = await db
        .select()
        .from(schema.plotLines)
        .where(eq(schema.plotLines.novelId, chapter.novelId));
      const validIds = new Set(novelLines.map((p) => p.id));
      const wanted = [...new Set(args.plotLineIds)].filter((id) =>
        validIds.has(id),
      );
      const statements: BatchItem<"sqlite">[] = [
        db
          .delete(schema.chapterPlotLines)
          .where(eq(schema.chapterPlotLines.chapterId, args.chapterId)),
        ...wanted.map((plotLineId) =>
          db.insert(schema.chapterPlotLines).values({
            novelId: chapter.novelId,
            chapterId: args.chapterId,
            plotLineId,
          }),
        ),
      ];
      const [first, ...rest] = statements;
      if (first) await db.batch([first, ...rest]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveEmotionArc: defineAction({
    description:
      "新增或更新一条情绪弧（一轮先抑后扬：suppress 填抑的憋屈点，turning 填蓄力/转折，payoff 填扬的爽点落地；传 id 为更新，不传为新增）。",
    request: z.object({
      id: z.number().int().positive().nullable().default(null),
      novelId: z.number().int().positive(),
      pattern: emotionPattern.default("先抑后扬"),
      title: z.string().trim().min(1, "情绪弧名不能为空").max(100),
      suppress: z.string().max(5000).default(""),
      turning: z.string().max(5000).default(""),
      payoff: z.string().max(5000).default(""),
      status: emotionArcStatus.default("未开始"),
      startChapter: z.string().trim().max(100).default(""),
      payoffChapter: z.string().trim().max(200).default(""),
      characters: z.string().trim().max(500).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      if (args.id) {
        await db
          .update(schema.emotionArcs)
          .set({
            pattern: args.pattern,
            title: args.title,
            suppress: args.suppress,
            turning: args.turning,
            payoff: args.payoff,
            status: args.status,
            startChapter: args.startChapter,
            payoffChapter: args.payoffChapter,
            characters: args.characters,
            updatedAt: new Date(),
          })
          .where(eq(schema.emotionArcs.id, args.id));
        await touchNovel(ctx, args.novelId);
        ctx.invalidateQueries();
        return { id: args.id };
      }
      const existing = await db
        .select()
        .from(schema.emotionArcs)
        .where(eq(schema.emotionArcs.novelId, args.novelId));
      const nextOrder =
        existing.reduce((max, a) => Math.max(max, a.sortOrder), -1) + 1;
      const [row] = await db
        .insert(schema.emotionArcs)
        .values({
          novelId: args.novelId,
          pattern: args.pattern,
          title: args.title,
          suppress: args.suppress,
          turning: args.turning,
          payoff: args.payoff,
          status: args.status,
          startChapter: args.startChapter,
          payoffChapter: args.payoffChapter,
          characters: args.characters,
          sortOrder: nextOrder,
        })
        .returning();
      if (!row) throw new Error("保存情绪弧失败，请重试");
      await touchNovel(ctx, args.novelId);
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteEmotionArc: defineAction({
    description: "删除一条情绪弧（章节的逐章情绪规划保留）。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.emotionArcs)
        .where(eq(schema.emotionArcs.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  moveEmotionArc: defineAction({
    description: "把一条情绪弧上移或下移一位，调整情绪弧顺序。",
    request: z.object({
      id: z.number().int().positive(),
      direction: z.enum(["up", "down"]),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [current] = await db
        .select()
        .from(schema.emotionArcs)
        .where(eq(schema.emotionArcs.id, args.id));
      if (!current) throw new Error("情绪弧不存在，可能已被删除");
      const siblings = await db
        .select()
        .from(schema.emotionArcs)
        .where(eq(schema.emotionArcs.novelId, current.novelId))
        .orderBy(asc(schema.emotionArcs.sortOrder), asc(schema.emotionArcs.id));
      const index = siblings.findIndex((a) => a.id === args.id);
      const swapIndex = args.direction === "up" ? index - 1 : index + 1;
      const other = siblings[swapIndex];
      if (!other) return { ok: true };
      const reordered = [...siblings];
      reordered[index] = other;
      reordered[swapIndex] = current;
      const statements: BatchItem<"sqlite">[] = reordered.map((a, i) =>
        db
          .update(schema.emotionArcs)
          .set({ sortOrder: i })
          .where(eq(schema.emotionArcs.id, a.id)),
      );
      const [first, ...rest] = statements;
      if (first) await db.batch([first, ...rest]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setChapterEmotion: defineAction({
    description:
      "设置某一章的情绪规划：phase 为抑/蓄/扬/爽/余波/平/未规划，value 为抑扬值 -5（最憋屈）到 +5（最爽，未规划传 null），note 记本章憋屈点或爽点。不动细纲与正文。",
    request: z.object({
      chapterId: z.number().int().positive(),
      phase: emotionPhase,
      value: z.number().int().min(-5).max(5).nullable().default(null),
      note: z.string().max(500).default(""),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [chapter] = await db
        .select()
        .from(schema.chapters)
        .where(eq(schema.chapters.id, args.chapterId));
      if (!chapter) throw new Error("章节不存在，可能已被删除");
      await db
        .update(schema.chapters)
        .set({
          emotionPhase: args.phase,
          emotionValue: args.phase === "未规划" ? null : args.value,
          emotionNote: args.note,
          updatedAt: new Date(),
        })
        .where(eq(schema.chapters.id, args.chapterId));
      await touchNovel(ctx, chapter.novelId);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setChapterEmotionsBatch: defineAction({
    description:
      "批量设置多章的情绪规划（套用先抑后扬周期时用：逐章传 phase 与抑扬值 -5..+5；只改情绪阶段与数值，保留每章情绪备注、细纲与正文）。",
    request: z.object({
      novelId: z.number().int().positive(),
      assignments: z
        .array(
          z.object({
            chapterId: z.number().int().positive(),
            phase: emotionPhase,
            value: z.number().int().min(-5).max(5).nullable().default(null),
          }),
        )
        .min(1)
        .max(500),
    }),
    response: z.object({ updated: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const novelChapters = await db
        .select()
        .from(schema.chapters)
        .where(eq(schema.chapters.novelId, args.novelId));
      const validIds = new Set(novelChapters.map((c) => c.id));
      const wanted = args.assignments.filter((a) => validIds.has(a.chapterId));
      if (!wanted.length) throw new Error("没有可更新的章节，请确认章节属于这本小说");
      const statements: BatchItem<"sqlite">[] = wanted.map((a) =>
        db
          .update(schema.chapters)
          .set({
            emotionPhase: a.phase,
            emotionValue: a.phase === "未规划" ? null : a.value,
            updatedAt: new Date(),
          })
          .where(eq(schema.chapters.id, a.chapterId)),
      );
      const [first, ...rest] = statements;
      if (first) await db.batch([first, ...rest]);
      await touchNovel(ctx, args.novelId);
      ctx.invalidateQueries();
      return { updated: wanted.length };
    },
  }),

  saveContrastGroup: defineAction({
    description:
      "新增或更新一组对照组（主角需要反派对照：leftName/leftRole 为主角方，rightName/rightRole 为反派/对照方，axis 填对照维度，mirror 填镜像点——同起点/同处境，divergence 填分叉点——同样处境下两人不同的选择，theme 填主题对照；传 id 为更新，不传为新增）。",
    request: z.object({
      id: z.number().int().positive().nullable().default(null),
      novelId: z.number().int().positive(),
      kind: contrastKind.default("主角↔反派"),
      title: z.string().trim().min(1, "对照组名不能为空").max(100),
      leftName: z.string().trim().max(100).default(""),
      leftRole: z.string().trim().max(50).default("主角"),
      rightName: z.string().trim().max(100).default(""),
      rightRole: z.string().trim().max(50).default("反派"),
      axis: z.string().max(5000).default(""),
      mirror: z.string().max(5000).default(""),
      divergence: z.string().max(5000).default(""),
      theme: z.string().max(5000).default(""),
      status: contrastStatus.default("未开始"),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const fields = {
        kind: args.kind,
        title: args.title,
        leftName: args.leftName,
        leftRole: args.leftRole,
        rightName: args.rightName,
        rightRole: args.rightRole,
        axis: args.axis,
        mirror: args.mirror,
        divergence: args.divergence,
        theme: args.theme,
        status: args.status,
      };
      if (args.id) {
        await db
          .update(schema.contrastGroups)
          .set({ ...fields, updatedAt: new Date() })
          .where(eq(schema.contrastGroups.id, args.id));
        await touchNovel(ctx, args.novelId);
        ctx.invalidateQueries();
        return { id: args.id };
      }
      const existing = await db
        .select()
        .from(schema.contrastGroups)
        .where(eq(schema.contrastGroups.novelId, args.novelId));
      const nextOrder =
        existing.reduce((max, g) => Math.max(max, g.sortOrder), -1) + 1;
      const [row] = await db
        .insert(schema.contrastGroups)
        .values({ novelId: args.novelId, ...fields, sortOrder: nextOrder })
        .returning();
      if (!row) throw new Error("保存对照组失败，请重试");
      await touchNovel(ctx, args.novelId);
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteContrastGroup: defineAction({
    description: "删除一组对照组及其全部成长对照节点。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const statements: BatchItem<"sqlite">[] = [
        db
          .delete(schema.contrastMilestones)
          .where(eq(schema.contrastMilestones.groupId, args.id)),
        db
          .delete(schema.contrastGroups)
          .where(eq(schema.contrastGroups.id, args.id)),
      ];
      const [first, ...rest] = statements;
      if (first) await db.batch([first, ...rest]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  moveContrastGroup: defineAction({
    description: "把一组对照组上移或下移一位，调整对照组顺序。",
    request: z.object({
      id: z.number().int().positive(),
      direction: z.enum(["up", "down"]),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [current] = await db
        .select()
        .from(schema.contrastGroups)
        .where(eq(schema.contrastGroups.id, args.id));
      if (!current) throw new Error("对照组不存在，可能已被删除");
      const siblings = await db
        .select()
        .from(schema.contrastGroups)
        .where(eq(schema.contrastGroups.novelId, current.novelId))
        .orderBy(asc(schema.contrastGroups.sortOrder), asc(schema.contrastGroups.id));
      const index = siblings.findIndex((g) => g.id === args.id);
      const swapIndex = args.direction === "up" ? index - 1 : index + 1;
      const other = siblings[swapIndex];
      if (!other) return { ok: true };
      const reordered = [...siblings];
      reordered[index] = other;
      reordered[swapIndex] = current;
      const statements: BatchItem<"sqlite">[] = reordered.map((g, i) =>
        db
          .update(schema.contrastGroups)
          .set({ sortOrder: i })
          .where(eq(schema.contrastGroups.id, g.id)),
      );
      const [first, ...rest] = statements;
      if (first) await db.batch([first, ...rest]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveContrastMilestone: defineAction({
    description:
      "新增或更新一个成长对照节点（某章/某阶段主角与反派各自成长到哪一步：leftGrowth 主角方成长，rightGrowth 反派方成长——反派也要同步变强，leftPower/rightPower 为双方实力/势头值 0-100，chapterNum 为计划章号、0 为未定，eventKind 为各自成长/正面交锋/反派压制/主角反超/反派反扑/镜像事件/终局对决；传 id 为更新）。",
    request: z.object({
      id: z.number().int().positive().nullable().default(null),
      novelId: z.number().int().positive(),
      groupId: z.number().int().positive(),
      chapterNum: z.number().int().min(0).max(100000).default(0),
      title: z.string().trim().min(1, "节点名不能为空").max(100),
      eventKind: contrastEventKind.default("各自成长"),
      leftGrowth: z.string().max(5000).default(""),
      rightGrowth: z.string().max(5000).default(""),
      leftPower: z.number().int().min(0).max(100).nullable().default(null),
      rightPower: z.number().int().min(0).max(100).nullable().default(null),
      note: z.string().max(2000).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [group] = await db
        .select()
        .from(schema.contrastGroups)
        .where(eq(schema.contrastGroups.id, args.groupId));
      if (!group || group.novelId !== args.novelId)
        throw new Error("对照组不存在或不属于这本小说");
      const fields = {
        chapterNum: args.chapterNum,
        title: args.title,
        eventKind: args.eventKind,
        leftGrowth: args.leftGrowth,
        rightGrowth: args.rightGrowth,
        leftPower: args.leftPower,
        rightPower: args.rightPower,
        note: args.note,
      };
      if (args.id) {
        await db
          .update(schema.contrastMilestones)
          .set({ ...fields, updatedAt: new Date() })
          .where(eq(schema.contrastMilestones.id, args.id));
        await touchNovel(ctx, args.novelId);
        ctx.invalidateQueries();
        return { id: args.id };
      }
      const existing = await db
        .select()
        .from(schema.contrastMilestones)
        .where(eq(schema.contrastMilestones.groupId, args.groupId));
      const nextOrder =
        existing.reduce((max, m) => Math.max(max, m.sortOrder), -1) + 1;
      const [row] = await db
        .insert(schema.contrastMilestones)
        .values({
          novelId: args.novelId,
          groupId: args.groupId,
          ...fields,
          sortOrder: nextOrder,
        })
        .returning();
      if (!row) throw new Error("保存成长对照节点失败，请重试");
      await touchNovel(ctx, args.novelId);
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteContrastMilestone: defineAction({
    description: "删除一个成长对照节点。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.contrastMilestones)
        .where(eq(schema.contrastMilestones.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  moveContrastMilestone: defineAction({
    description: "把一个成长对照节点在所属对照组内上移或下移一位，调整双线成长顺序。",
    request: z.object({
      id: z.number().int().positive(),
      direction: z.enum(["up", "down"]),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [current] = await db
        .select()
        .from(schema.contrastMilestones)
        .where(eq(schema.contrastMilestones.id, args.id));
      if (!current) throw new Error("成长对照节点不存在，可能已被删除");
      const siblings = await db
        .select()
        .from(schema.contrastMilestones)
        .where(eq(schema.contrastMilestones.groupId, current.groupId))
        .orderBy(asc(schema.contrastMilestones.sortOrder), asc(schema.contrastMilestones.id));
      const index = siblings.findIndex((m) => m.id === args.id);
      const swapIndex = args.direction === "up" ? index - 1 : index + 1;
      const other = siblings[swapIndex];
      if (!other) return { ok: true };
      const reordered = [...siblings];
      reordered[index] = other;
      reordered[swapIndex] = current;
      const statements: BatchItem<"sqlite">[] = reordered.map((m, i) =>
        db
          .update(schema.contrastMilestones)
          .set({ sortOrder: i })
          .where(eq(schema.contrastMilestones.id, m.id)),
      );
      const [first, ...rest] = statements;
      if (first) await db.batch([first, ...rest]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setContrastMilestonesBatch: defineAction({
    description:
      "批量写入一组对照组的成长对照节点（一键铺双线成长阶段时用：逐节点传章号、节点名、事件类型、双方成长与实力值 0-100；replace 为 true 时先删掉该组原有节点再写入）。",
    request: z.object({
      novelId: z.number().int().positive(),
      groupId: z.number().int().positive(),
      replace: z.boolean().default(false),
      milestones: z
        .array(
          z.object({
            chapterNum: z.number().int().min(0).max(100000).default(0),
            title: z.string().trim().min(1).max(100),
            eventKind: contrastEventKind.default("各自成长"),
            leftGrowth: z.string().max(5000).default(""),
            rightGrowth: z.string().max(5000).default(""),
            leftPower: z.number().int().min(0).max(100).nullable().default(null),
            rightPower: z.number().int().min(0).max(100).nullable().default(null),
            note: z.string().max(2000).default(""),
          }),
        )
        .min(1)
        .max(100),
    }),
    response: z.object({ created: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [group] = await db
        .select()
        .from(schema.contrastGroups)
        .where(eq(schema.contrastGroups.id, args.groupId));
      if (!group || group.novelId !== args.novelId)
        throw new Error("对照组不存在或不属于这本小说");
      const existing = await db
        .select()
        .from(schema.contrastMilestones)
        .where(eq(schema.contrastMilestones.groupId, args.groupId));
      const baseOrder = args.replace
        ? 0
        : existing.reduce((max, m) => Math.max(max, m.sortOrder), -1) + 1;
      const statements: BatchItem<"sqlite">[] = [];
      if (args.replace && existing.length)
        statements.push(
          db
            .delete(schema.contrastMilestones)
            .where(eq(schema.contrastMilestones.groupId, args.groupId)),
        );
      args.milestones.forEach((m, i) => {
        statements.push(
          db.insert(schema.contrastMilestones).values({
            novelId: args.novelId,
            groupId: args.groupId,
            chapterNum: m.chapterNum,
            title: m.title,
            eventKind: m.eventKind,
            leftGrowth: m.leftGrowth,
            rightGrowth: m.rightGrowth,
            leftPower: m.leftPower,
            rightPower: m.rightPower,
            note: m.note,
            sortOrder: baseOrder + i,
          }),
        );
      });
      const [first, ...rest] = statements;
      if (first) await db.batch([first, ...rest]);
      await touchNovel(ctx, args.novelId);
      ctx.invalidateQueries();
      return { created: args.milestones.length };
    },
  }),

  saveCharacter: defineAction({
    description: "新增或更新一张人物卡（传 id 为更新，不传为新增）。",
    request: z.object({
      id: z.number().int().positive().nullable().default(null),
      novelId: z.number().int().positive(),
      name: z.string().trim().min(1, "人物名不能为空").max(50),
      role: z.string().trim().max(50).default(""),
      profile: z.string().max(10000).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      if (args.id) {
        await db
          .update(schema.characters)
          .set({
            name: args.name,
            role: args.role,
            profile: args.profile,
            updatedAt: new Date(),
          })
          .where(eq(schema.characters.id, args.id));
        ctx.invalidateQueries();
        return { id: args.id };
      }
      const [row] = await db
        .insert(schema.characters)
        .values({
          novelId: args.novelId,
          name: args.name,
          role: args.role,
          profile: args.profile,
        })
        .returning();
      if (!row) throw new Error("保存人物失败，请重试");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteCharacter: defineAction({
    description: "删除一张人物卡。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.characters).where(eq(schema.characters.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveWorldEntry: defineAction({
    description: "新增或更新一条世界观/规则条目（传 id 为更新，不传为新增）。",
    request: z.object({
      id: z.number().int().positive().nullable().default(null),
      novelId: z.number().int().positive(),
      category: z.string().trim().max(50).default(""),
      title: z.string().trim().min(1, "条目标题不能为空").max(100),
      content: z.string().max(10000).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      if (args.id) {
        await db
          .update(schema.worldEntries)
          .set({
            category: args.category,
            title: args.title,
            content: args.content,
            updatedAt: new Date(),
          })
          .where(eq(schema.worldEntries.id, args.id));
        ctx.invalidateQueries();
        return { id: args.id };
      }
      const [row] = await db
        .insert(schema.worldEntries)
        .values({
          novelId: args.novelId,
          category: args.category,
          title: args.title,
          content: args.content,
        })
        .returning();
      if (!row) throw new Error("保存条目失败，请重试");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteWorldEntry: defineAction({
    description: "删除一条世界观/规则条目。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.worldEntries)
        .where(eq(schema.worldEntries.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveForeshadow: defineAction({
    description: "新增或更新一条伏笔，含埋设章节、计划回收与状态（传 id 为更新）。",
    request: z.object({
      id: z.number().int().positive().nullable().default(null),
      novelId: z.number().int().positive(),
      title: z.string().trim().min(1, "伏笔名不能为空").max(100),
      detail: z.string().max(5000).default(""),
      plantedChapter: z.string().trim().max(100).default(""),
      plannedPayoff: z.string().trim().max(200).default(""),
      status: foreshadowStatus.default("已埋设"),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      if (args.id) {
        await db
          .update(schema.foreshadows)
          .set({
            title: args.title,
            detail: args.detail,
            plantedChapter: args.plantedChapter,
            plannedPayoff: args.plannedPayoff,
            status: args.status,
            updatedAt: new Date(),
          })
          .where(eq(schema.foreshadows.id, args.id));
        ctx.invalidateQueries();
        return { id: args.id };
      }
      const [row] = await db
        .insert(schema.foreshadows)
        .values({
          novelId: args.novelId,
          title: args.title,
          detail: args.detail,
          plantedChapter: args.plantedChapter,
          plannedPayoff: args.plannedPayoff,
          status: args.status,
        })
        .returning();
      if (!row) throw new Error("保存伏笔失败，请重试");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteForeshadow: defineAction({
    description: "删除一条伏笔记录。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.foreshadows)
        .where(eq(schema.foreshadows.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveMaterial: defineAction({
    description: "新增或更新一条素材记录（封面/人物参考图/音色/H3分镜提示词等，文本或链接）。",
    request: z.object({
      id: z.number().int().positive().nullable().default(null),
      novelId: z.number().int().positive(),
      kind: materialKind.default("其他"),
      title: z.string().trim().min(1, "素材名不能为空").max(100),
      content: z.string().max(20000).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      if (args.id) {
        await db
          .update(schema.materials)
          .set({
            kind: args.kind,
            title: args.title,
            content: args.content,
            updatedAt: new Date(),
          })
          .where(eq(schema.materials.id, args.id));
        ctx.invalidateQueries();
        return { id: args.id };
      }
      const [row] = await db
        .insert(schema.materials)
        .values({
          novelId: args.novelId,
          kind: args.kind,
          title: args.title,
          content: args.content,
        })
        .returning();
      if (!row) throw new Error("保存素材失败，请重试");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteMaterial: defineAction({
    description: "删除一条素材记录。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.materials).where(eq(schema.materials.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  getAiSettings: defineAction({
    description: "读取 AI 设置：全部配置档（名称、OpenAI 协议地址、默认模型、Key 掩码）、全局参数（温度、最大输出、超时、重试、任务预设）。Key 明文永不返回。",
    request: z.object({}),
    response: aiSettingsShape,
    async handler(ctx) {
      const owner = !ctx.viewer || ctx.viewer.isOwner;
      const row = await loadAiSettings(ctx);
      const profiles = await loadAiProfiles(ctx);
      return publicAiSettings(row, profiles, owner);
    },
  }),

  saveAiSettings: defineAction({
    description: "保存 AI 全局参数：温度、最大输出、超时秒数、失败重试次数、默认系统提示词与按任务预设（选题/大纲/细纲/正文/审稿各自的配置档、模型、温度）。",
    request: z.object({
      temperature: z.number().min(0).max(2).default(0.8),
      maxTokens: z.number().int().min(0).max(500000).default(0),
      timeoutSecs: z.number().int().min(10).max(900).default(240),
      retryCount: z.number().int().min(0).max(5).default(1),
      systemPrompt: z.string().max(5000).default(""),
      taskPresets: z.string().max(5000).default("{}"),
    }),
    response: aiSettingsShape,
    async handler(ctx, args) {
      requireAiOwner(ctx);
      const db = ctx.db<typeof schema>();
      const existing = await loadAiSettings(ctx);
      const values = {
        id: 1,
        baseUrl: existing?.baseUrl ?? "",
        apiKey: existing?.apiKey ?? "",
        model: existing?.model ?? "",
        temperature: args.temperature,
        maxTokens: args.maxTokens,
        timeoutSecs: args.timeoutSecs,
        retryCount: args.retryCount,
        systemPrompt: args.systemPrompt,
        taskPresets: args.taskPresets,
        updatedAt: new Date(),
      };
      if (existing) {
        await db.update(schema.aiSettings).set(values).where(eq(schema.aiSettings.id, 1));
      } else {
        await db.insert(schema.aiSettings).values(values);
      }
      ctx.invalidateQueries();
      return publicAiSettings(await loadAiSettings(ctx), await loadAiProfiles(ctx), true);
    },
  }),

  saveAiProfile: defineAction({
    description: "新增或更新一个 AI 配置档：名称、OpenAI 协议地址（填到 /v1 为止）、Key（留空不改已存的，clearKey 清除）、默认模型；可设为默认档。",
    request: z.object({
      id: z.number().int().positive().nullable().default(null),
      name: z.string().trim().min(1, "配置档名称不能为空").max(50),
      baseUrl: z.string().trim().min(1, "请填写接口地址").max(500),
      apiKey: z.string().max(500).default(""),
      clearKey: z.boolean().default(false),
      model: z.string().trim().max(200).default(""),
      isDefault: z.boolean().default(false),
    }),
    response: aiSettingsShape,
    async handler(ctx, args) {
      requireAiOwner(ctx);
      const db = ctx.db<typeof schema>();
      const profiles = await loadAiProfiles(ctx);
      const existing = args.id ? profiles.find((p) => p.id === args.id) : undefined;
      if (args.id && !existing) throw new Error("配置档不存在，可能已被删除");
      const apiKey = args.clearKey
        ? ""
        : args.apiKey.trim()
          ? args.apiKey.trim()
          : existing?.apiKey ?? "";
      const makeDefault = args.isDefault || profiles.length === 0;
      if (makeDefault) {
        for (const p of profiles) {
          if (p.isDefault === 1 && p.id !== args.id) {
            await db
              .update(schema.aiProfiles)
              .set({ isDefault: 0, updatedAt: new Date() })
              .where(eq(schema.aiProfiles.id, p.id));
          }
        }
      }
      const values = {
        name: args.name,
        baseUrl: normalizeBaseUrl(args.baseUrl),
        apiKey,
        model: args.model.trim(),
        isDefault: makeDefault ? 1 : existing?.isDefault ?? 0,
        updatedAt: new Date(),
      };
      if (existing) {
        await db.update(schema.aiProfiles).set(values).where(eq(schema.aiProfiles.id, existing.id));
      } else {
        await db.insert(schema.aiProfiles).values(values);
      }
      ctx.invalidateQueries();
      return publicAiSettings(await loadAiSettings(ctx), await loadAiProfiles(ctx), true);
    },
  }),

  deleteAiProfile: defineAction({
    description: "删除一个 AI 配置档（含其中保存的 Key）；删掉默认档时自动把剩下的第一个设为默认。",
    request: z.object({ id: z.number().int().positive() }),
    response: aiSettingsShape,
    async handler(ctx, args) {
      requireAiOwner(ctx);
      const db = ctx.db<typeof schema>();
      await db.delete(schema.aiProfiles).where(eq(schema.aiProfiles.id, args.id));
      const rest = await loadAiProfiles(ctx);
      if (rest.length && !rest.some((p) => p.isDefault === 1)) {
        const first = rest[0];
        if (first) {
          await db
            .update(schema.aiProfiles)
            .set({ isDefault: 1, updatedAt: new Date() })
            .where(eq(schema.aiProfiles.id, first.id));
        }
      }
      ctx.invalidateQueries();
      return publicAiSettings(await loadAiSettings(ctx), await loadAiProfiles(ctx), true);
    },
  }),

  clearAiSettings: defineAction({
    description: "清除全部 AI 配置档（含所有 Key）与全局参数，恢复未配置状态。",
    request: z.object({}),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx) {
      requireAiOwner(ctx);
      const db = ctx.db<typeof schema>();
      await db.delete(schema.aiProfiles);
      await db.delete(schema.aiSettings).where(eq(schema.aiSettings.id, 1));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  testAiConnection: defineAction({
    description: "测试 AI 接口连通性并拉取可用模型列表（可传未保存的地址/Key/模型先试，留空则用已保存的）。",
    request: z.object({
      profileId: z.number().int().positive().nullable().default(null),
      baseUrl: z.string().max(500).default(""),
      apiKey: z.string().max(500).default(""),
      model: z.string().max(200).default(""),
    }),
    response: z.object({
      ok: z.boolean(),
      message: z.string(),
      models: z.array(z.string()),
      effectiveBaseUrl: z.string(),
    }),
    async handler(ctx, args) {
      requireAiOwner(ctx);
      const profiles = await loadAiProfiles(ctx);
      const profile =
        (args.profileId ? profiles.find((p) => p.id === args.profileId) : undefined) ??
        profiles.find((p) => p.isDefault === 1) ??
        profiles[0];
      const baseUrl = args.baseUrl.trim()
        ? normalizeBaseUrl(args.baseUrl)
        : profile?.baseUrl ?? "";
      if (!baseUrl) throw new Error("请先填写接口地址，例如 https://api.openai.com/v1");
      const apiKey = args.apiKey.trim() ? args.apiKey.trim() : profile?.apiKey ?? "";
      let lastError: Error | null = null;
      for (const base of candidateBases(baseUrl)) {
        try {
          const data = await aiFetchJson(
            `${base}/models`,
            apiKey,
            { method: "GET" },
            30_000,
          );
          const list = Array.isArray(data.data) ? data.data : [];
          const models = list
            .map((m) =>
              m && typeof m === "object" && "id" in m
                ? String((m as { id?: unknown }).id ?? "")
                : "",
            )
            .filter(Boolean)
            .slice(0, 500);
          return {
            ok: true,
            message: models.length
              ? `连接成功，拉到 ${models.length} 个模型。`
              : "连接成功，但接口没返回模型列表，模型名请手动填写。",
            models,
            effectiveBaseUrl: base,
          };
        } catch (e) {
          if (e instanceof AiHttpError && (e.status === 404 || e.status === 405)) {
            lastError = e;
            continue;
          }
          if (e instanceof AiHttpError && (e.status === 401 || e.status === 403)) {
            return {
              ok: false,
              message: `${e.message}（Key 不对或没权限，检查 Key 是否填对）`,
              models: [],
              effectiveBaseUrl: base,
            };
          }
          return {
            ok: false,
            message: e instanceof Error ? e.message : "连接失败",
            models: [],
            effectiveBaseUrl: base,
          };
        }
      }
      return {
        ok: false,
        message: `${lastError?.message ?? "连接失败"}。这个地址下没有 /models 接口——确认地址填到 /v1 为止；有些中转站不支持拉模型列表，可保存后直接生成试一次。`,
        models: [],
        effectiveBaseUrl: baseUrl,
      };
    },
  }),

  aiComplete: defineAction({
    description: "用已保存的 OpenAI 协议接口直接生成：传入消息（任务提示词或自由对话），返回模型回复并留档到生成记录。",
    request: z.object({
      task: z.string().trim().max(50).default("自由对话"),
      novelId: z.number().int().positive().nullable().default(null),
      chapterId: z.number().int().positive().nullable().default(null),
      profileId: z.number().int().positive().nullable().default(null),
      model: z.string().max(200).default(""),
      temperature: z.number().min(0).max(2).nullable().default(null),
      maxTokens: z.number().int().min(0).max(500000).nullable().default(null),
      messages: z
        .array(
          z.object({
            role: z.enum(["system", "user", "assistant"]),
            content: z.string().max(300000),
          }),
        )
        .min(1)
        .max(80),
    }),
    response: z.object({
      runId: z.number(),
      content: z.string(),
      reasoning: z.string(),
      model: z.string(),
      finishReason: z.string(),
      promptTokens: z.number().nullable(),
      completionTokens: z.number().nullable(),
      elapsedMs: z.number(),
    }),
    async handler(ctx, args) {
      requireAiOwner(ctx);
      const totalChars = args.messages.reduce((s, m) => s + m.content.length, 0);
      if (totalChars > 400000) {
        throw new Error("拼入的内容太长了（超过 40 万字）。取消勾选一部分拼入内容，或先精简大纲再生成。");
      }
      const config = await resolveAiConfig(ctx, { profileId: args.profileId, model: args.model });
      if (args.temperature !== null) config.temperature = args.temperature;
      if (args.maxTokens !== null) config.maxTokens = args.maxTokens;
      const messages: AiMessage[] = [
        ...(config.systemPrompt.trim()
          ? [{ role: "system" as const, content: config.systemPrompt.trim() }]
          : []),
        ...args.messages,
      ];
      const started = Date.now();
      const result = await callChatCompletion(config, messages);
      const elapsedMs = Date.now() - started;
      // 地址自动补 /v1 成功时，把修正后的地址存回去，下次直接用。
      if (result.effectiveBaseUrl !== config.baseUrl && config.profileId) {
        const db0 = ctx.db<typeof schema>();
        await db0
          .update(schema.aiProfiles)
          .set({ baseUrl: result.effectiveBaseUrl, updatedAt: new Date() })
          .where(eq(schema.aiProfiles.id, config.profileId));
      }
      const lastUser = [...args.messages].reverse().find((m) => m.role === "user");
      const db = ctx.db<typeof schema>();
      const [run] = await db
        .insert(schema.aiRuns)
        .values({
          novelId: args.novelId,
          chapterId: args.chapterId,
          task: args.task,
          model: result.model,
          prompt: (lastUser?.content ?? "").slice(0, 60000),
          result: result.content,
          promptTokens: result.promptTokens,
          completionTokens: result.completionTokens,
          elapsedMs,
        })
        .returning();
      ctx.invalidateQueries();
      return {
        runId: run?.id ?? 0,
        content: result.content,
        reasoning: result.reasoning,
        model: result.model,
        finishReason: result.finishReason,
        promptTokens: result.promptTokens,
        completionTokens: result.completionTokens,
        elapsedMs,
      };
    },
  }),

  listAiRuns: defineAction({
    description: "列出最近的 AI 生成记录（任务、模型、回复全文、用量），可按小说过滤。",
    request: z.object({
      novelId: z.number().int().positive().nullable().default(null),
      limit: z.number().int().min(1).max(100).default(30),
    }),
    response: z.object({
      runs: z.array(
        z.object({
          id: z.number(),
          novelId: z.number().nullable(),
          chapterId: z.number().nullable(),
          task: z.string(),
          model: z.string(),
          result: z.string(),
          promptTokens: z.number().nullable(),
          completionTokens: z.number().nullable(),
          elapsedMs: z.number(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.aiRuns)
        .orderBy(desc(schema.aiRuns.id))
        .limit(200);
      const filtered = (
        args.novelId === null
          ? rows
          : rows.filter((r) => r.novelId === args.novelId || r.novelId === null)
      ).slice(0, args.limit);
      return {
        runs: filtered.map((r) => ({
          id: r.id,
          novelId: r.novelId,
          chapterId: r.chapterId,
          task: r.task,
          model: r.model,
          result: r.result,
          promptTokens: r.promptTokens,
          completionTokens: r.completionTokens,
          elapsedMs: r.elapsedMs,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    },
  }),

  deleteAiRun: defineAction({
    description: "删除一条 AI 生成记录。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      requireAiOwner(ctx);
      const db = ctx.db<typeof schema>();
      await db.delete(schema.aiRuns).where(eq(schema.aiRuns.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  listTopics: defineAction({
    description: "列出选题库全部选题方案（书名、卖点、核心机制、开篇钩子、长线引擎、情绪引擎、对照组、风险、多维打分与收藏/淘汰/已选中状态）。",
    request: z.object({}),
    response: z.object({
      topics: z.array(
        z.object({
          id: z.number(),
          title: z.string(),
          genre: z.string(),
          sellingPoint: z.string(),
          mechanism: z.string(),
          hook: z.string(),
          engine: z.string(),
          emotionEngine: z.string(),
          contrast: z.string(),
          risk: z.string(),
          brief: z.string(),
          source: z.enum(["AI生成", "手动录入"]),
          status: z.enum(["待选", "收藏", "淘汰", "已选中"]),
          scoreHook: z.number(),
          scoreMarket: z.number(),
          scoreEmotion: z.number(),
          scoreContrast: z.number(),
          scoreLongevity: z.number(),
          scoreFeasibility: z.number(),
          scorePayoff: z.number(),
          scoreReason: z.string(),
          totalScore: z.number(),
          novelId: z.number().nullable(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.topics)
        .orderBy(desc(schema.topics.id));
      return {
        topics: rows.map((t) => ({
          id: t.id,
          title: t.title,
          genre: t.genre,
          sellingPoint: t.sellingPoint,
          mechanism: t.mechanism,
          hook: t.hook,
          engine: t.engine,
          emotionEngine: t.emotionEngine,
          contrast: t.contrast,
          risk: t.risk,
          brief: t.brief,
          source: t.source,
          status: t.status,
          scoreHook: t.scoreHook,
          scoreMarket: t.scoreMarket,
          scoreEmotion: t.scoreEmotion,
          scoreContrast: t.scoreContrast,
          scoreLongevity: t.scoreLongevity,
          scoreFeasibility: t.scoreFeasibility,
          scorePayoff: t.scorePayoff,
          scoreReason: t.scoreReason,
          totalScore:
            t.scoreHook +
            t.scoreEmotion +
            t.scoreContrast +
            t.scorePayoff +
            t.scoreLongevity,
          novelId: t.novelId,
          createdAt: t.createdAt.toISOString(),
        })),
      };
    },
  }),

  saveTopic: defineAction({
    description: "新增或更新一个选题方案（手动录入自己的选题，或修改 AI 生成的选题与打分；传 id 为更新）。",
    request: z.object({
      id: z.number().int().positive().nullable().default(null),
      title: z.string().trim().min(1, "书名不能为空").max(100),
      genre: z.string().trim().max(50).default(""),
      sellingPoint: z.string().max(2000).default(""),
      mechanism: z.string().max(4000).default(""),
      hook: z.string().max(4000).default(""),
      engine: z.string().max(4000).default(""),
      emotionEngine: z.string().max(4000).default(""),
      contrast: z.string().max(4000).default(""),
      risk: z.string().max(2000).default(""),
      brief: z.string().max(1000).default(""),
      status: z.enum(["待选", "收藏", "淘汰", "已选中"]).default("待选"),
      scoreHook: z.number().int().min(0).max(10).default(0),
      scoreMarket: z.number().int().min(0).max(10).default(0),
      scoreEmotion: z.number().int().min(0).max(10).default(0),
      scoreContrast: z.number().int().min(0).max(10).default(0),
      scoreLongevity: z.number().int().min(0).max(10).default(0),
      scoreFeasibility: z.number().int().min(0).max(10).default(0),
      scorePayoff: z.number().int().min(0).max(10).default(0),
      scoreReason: z.string().max(2000).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const { id, ...fields } = args;
      if (id) {
        await db
          .update(schema.topics)
          .set({ ...fields, updatedAt: new Date() })
          .where(eq(schema.topics.id, id));
        ctx.invalidateQueries();
        return { id };
      }
      const [row] = await db
        .insert(schema.topics)
        .values({ ...fields, source: "手动录入" })
        .returning();
      if (!row) throw new Error("保存选题失败，请重试");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  setTopicStatus: defineAction({
    description: "把选题设为待选、收藏或淘汰。",
    request: z.object({
      id: z.number().int().positive(),
      status: z.enum(["待选", "收藏", "淘汰"]),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [topic] = await db
        .select()
        .from(schema.topics)
        .where(eq(schema.topics.id, args.id));
      if (!topic) throw new Error("选题不存在，可能已被删除");
      if (topic.novelId) throw new Error("这个选题已经建书，不能再改状态。");
      await db
        .update(schema.topics)
        .set({ status: args.status, updatedAt: new Date() })
        .where(eq(schema.topics.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteTopic: defineAction({
    description: "删除一个选题方案（已建书的小说本身不受影响）。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.topics).where(eq(schema.topics.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  generateTopics: defineAction({
    description: "用已保存的 OpenAI 协议 AI 批量生成选题方案并存入选题库：每个含书名、卖点、核心机制、开篇钩子、长线引擎、情绪引擎（先抑后扬）、主角↔反派对照组、风险与多维打分。",
    request: z.object({
      direction: z.string().trim().max(500).default(""),
      platform: z.string().trim().max(200).default(""),
      extra: z.string().trim().max(2000).default(""),
      count: z.number().int().min(1).max(8).default(5),
      profileId: z.number().int().positive().nullable().default(null),
      model: z.string().max(200).default(""),
    }),
    response: z.object({
      created: z.number(),
      ids: z.array(z.number()),
      model: z.string(),
      elapsedMs: z.number(),
    }),
    async handler(ctx, args) {
      requireAiOwner(ctx);
      const config = await resolveAiConfig(ctx, { profileId: args.profileId, model: args.model });
      const db = ctx.db<typeof schema>();
      const existingTopics = await db.select().from(schema.topics);
      const existingNovels = await db.select().from(schema.novels);
      const avoidTitles = [
        ...existingTopics.map((t) => t.title),
        ...existingNovels.map((n) => n.title),
      ].slice(0, 50);
      const brief = [
        args.direction ? `方向：${args.direction}` : "",
        args.platform ? `平台/风格：${args.platform}` : "",
        args.extra ? `补充要求：${args.extra}` : "",
      ]
        .filter(Boolean)
        .join("；");
      const prompt = [
        `你是一位网文选题策划。请生成 ${args.count} 个互不雷同、可直接开书的长篇小说选题方案。`,
        args.direction ? `题材方向：${args.direction}` : "题材方向：不限，但每个方案题材/机制要拉开差异，不要换皮重复。",
        args.platform ? `目标平台与风格：${args.platform}` : "",
        args.extra ? `补充要求：${args.extra}` : "",
        avoidTitles.length
          ? `不要与这些已有书名/选题重复或高度相似：${avoidTitles.join("、")}`
          : "",
        "",
        "每个方案必须包含：",
        "- title：书名（抓眼、带钩子，符合目标平台的起名习惯）",
        "- genre：题材（如 都市脑洞带系统/后悔流）",
        "- sellingPoint：一句话卖点，读者为什么点开",
        "- mechanism：核心机制——金手指/系统/规则是什么、怎么触发、有什么限制与代价（防刷、防崩），奖励如何当场兑现成可见爽点",
        "- hook：开篇钩子——前三章怎么开局：第一章的冲突场面、主角被打压到什么程度、第一个爽点在哪一章当场落地、章末钩子",
        "- engine：长线引擎——几百章靠什么持续转：阶段目标如何升级、敌人/地图如何换挡、数值/资产/地位如何成长不崩",
        "- emotionEngine：情绪引擎——先抑后扬怎么成轮转：每轮谁打压（读者恨谁）、主角忍什么、蓄力靠什么、扬点如何当场打脸并实际得到东西、爽点峰值如何逐轮升高",
        "- contrast：主角↔反派对照组——镜像点（同起点/同处境）、分叉点（不同选择）、反派如何同步成长不掉线、交替领跑与终局对决证明什么主题",
        "- risk：风险——最容易写崩/写腻/被骂的点，以及规避办法",
        "- scores：50 分制五维打分（每维 0-10 整数，诚实拉开差距，不要全是高分）：hook 钩子强度、emotion 情绪引擎、contrast 对照组、payoff 爽点兑现（爽点能否当场落地、收益能否当场消费）、longevity 长线续航；scoreReason：一句话打分理由，指出最强项与最大短板",
        "",
        "只输出一个 JSON 数组，不要解释、不要 markdown 代码块。数组元素字段：title, genre, sellingPoint, mechanism, hook, engine, emotionEngine, contrast, risk, scoreReason, scores{hook,emotion,contrast,payoff,longevity}。每个文本字段 60-220 字，具体、能落地，不要空话套话。",
      ]
        .filter(Boolean)
        .join("\n");
      const messages: AiMessage[] = [
        ...(config.systemPrompt.trim()
          ? [{ role: "system" as const, content: config.systemPrompt.trim() }]
          : []),
        { role: "user", content: prompt },
      ];
      const started = Date.now();
      const result = await callChatCompletion(config, messages);
      const elapsedMs = Date.now() - started;
      await db.insert(schema.aiRuns).values({
        task: "生成选题",
        model: result.model,
        prompt: prompt.slice(0, 60000),
        result: result.content,
        promptTokens: result.promptTokens,
        completionTokens: result.completionTokens,
        elapsedMs,
      });
      const text = result.content
        .replace(/```(?:json)?/gi, "")
        .trim();
      const start = text.indexOf("[");
      const end = text.lastIndexOf("]");
      let parsed: unknown = null;
      if (start >= 0 && end > start) {
        try {
          parsed = JSON.parse(text.slice(start, end + 1));
        } catch {
          parsed = null;
        }
      }
      if (!Array.isArray(parsed) || parsed.length === 0) {
        throw new Error(
          "AI 返回的内容没法解析成选题列表，原文已存进「AI写作」的生成记录。换个模型或再生成一次试试。",
        );
      }
      const clampScore = (v: unknown) => {
        const n = typeof v === "number" ? v : Number(v);
        return Number.isFinite(n) ? Math.max(0, Math.min(10, Math.round(n))) : 0;
      };
      const str = (v: unknown, max: number) =>
        typeof v === "string" ? v.trim().slice(0, max) : "";
      const ids: number[] = [];
      for (const item of parsed.slice(0, 8)) {
        if (!item || typeof item !== "object") continue;
        const o = item as Record<string, unknown>;
        const title = str(o.title, 100);
        if (!title) continue;
        const scores =
          o.scores && typeof o.scores === "object"
            ? (o.scores as Record<string, unknown>)
            : {};
        const [row] = await db
          .insert(schema.topics)
          .values({
            title,
            genre: str(o.genre, 50),
            sellingPoint: str(o.sellingPoint, 2000),
            mechanism: str(o.mechanism, 4000),
            hook: str(o.hook, 4000),
            engine: str(o.engine, 4000),
            emotionEngine: str(o.emotionEngine, 4000),
            contrast: str(o.contrast, 4000),
            risk: str(o.risk, 2000),
            brief,
            source: "AI生成",
            status: "待选",
            scoreHook: clampScore(scores.hook),
            scoreEmotion: clampScore(scores.emotion),
            scoreContrast: clampScore(scores.contrast),
            scorePayoff: clampScore(scores.payoff),
            scoreLongevity: clampScore(scores.longevity),
            scoreReason: str(o.scoreReason, 2000),
          })
          .returning();
        if (row) ids.push(row.id);
      }
      if (ids.length === 0) {
        throw new Error("AI 返回的选题缺少书名，没能存入选题库，原文已存进生成记录。");
      }
      ctx.invalidateQueries();
      return { created: ids.length, ids, model: result.model, elapsedMs };
    },
  }),

  adoptTopic: defineAction({
    description: "选中选题一键建书：新建小说，并把选题内容带入完整大纲、主线、对照组与情绪弧的起点。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ novelId: z.number(), alreadyExisted: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [topic] = await db
        .select()
        .from(schema.topics)
        .where(eq(schema.topics.id, args.id));
      if (!topic) throw new Error("选题不存在，可能已被删除");
      if (topic.novelId) {
        const [existing] = await db
          .select()
          .from(schema.novels)
          .where(eq(schema.novels.id, topic.novelId));
        if (existing) return { novelId: existing.id, alreadyExisted: true };
      }
      const outline = [
        `【选题】《${topic.title}》${topic.genre ? `（${topic.genre}）` : ""}`,
        topic.sellingPoint ? `\n【核心卖点 / 一句话钩子】\n${topic.sellingPoint}` : "",
        topic.mechanism ? `\n【核心机制】\n${topic.mechanism}` : "",
        topic.hook ? `\n【开篇钩子（前三章）】\n${topic.hook}` : "",
        topic.engine
          ? `\n【主线与长线引擎】\n${topic.engine}\n（细化到「剧情线」页的主线，支线、隐藏线再补）`
          : "",
        topic.emotionEngine
          ? `\n【情绪规划·先抑后扬】\n${topic.emotionEngine}\n（细化到「情绪」页的情绪弧与逐章情绪）`
          : "",
        topic.contrast
          ? `\n【对照组】\n${topic.contrast}\n（细化到「对照」页的镜像点、分叉点与双线成长节点）`
          : "",
        topic.risk ? `\n【风险与规避】\n${topic.risk}` : "",
        "\n【分卷规划】（待补：每卷章节范围 / 目标 / 高潮 / 卷末钩子）",
        "【人物弧光】（待补：主角从__变成__）",
        "【伏笔总表】（待补：埋设章节 → 计划回收章节 → 真相）",
        "【结局】（待补：最终对决 / 情感落点 / 最后一幕画面）",
      ]
        .filter(Boolean)
        .join("\n");
      const synopsis = [topic.sellingPoint, topic.hook]
        .filter(Boolean)
        .join("\n")
        .slice(0, 2000);
      const [novel] = await db
        .insert(schema.novels)
        .values({
          title: topic.title,
          genre: topic.genre,
          status: "构思中",
          synopsis,
          outline: outline.slice(0, 100000),
        })
        .returning();
      if (!novel) throw new Error("建书失败，请重试");
      if (topic.mechanism || topic.engine) {
        await db.insert(schema.plotLines).values({
          novelId: novel.id,
          kind: "主线",
          title: "主线（选题）",
          goal: topic.mechanism,
          detail: topic.engine,
          status: "未开始",
          sortOrder: 0,
        });
      }
      if (topic.contrast) {
        await db.insert(schema.contrastGroups).values({
          novelId: novel.id,
          kind: "主角↔反派",
          title: "主角↔反派（选题）",
          axis: topic.contrast,
          status: "未开始",
          sortOrder: 0,
        });
      }
      if (topic.emotionEngine) {
        await db.insert(schema.emotionArcs).values({
          novelId: novel.id,
          pattern: "先抑后扬",
          title: "情绪引擎（选题）",
          turning: topic.emotionEngine,
          status: "未开始",
          sortOrder: 0,
        });
      }
      await db
        .update(schema.topics)
        .set({ status: "已选中", novelId: novel.id, updatedAt: new Date() })
        .where(eq(schema.topics.id, topic.id));
      ctx.invalidateQueries();
      return { novelId: novel.id, alreadyExisted: false };
    },
  }),

  startAiJob: defineAction({
    description: "启动一次流式 AI 生成：服务端边收边存已生成文本，客户端轮询 getAiJob 显示进度，可用 cancelAiJob 中途停止。",
    request: z.object({
      task: z.string().trim().max(50).default("自由对话"),
      novelId: z.number().int().positive().nullable().default(null),
      chapterId: z.number().int().positive().nullable().default(null),
      profileId: z.number().int().positive().nullable().default(null),
      model: z.string().max(200).default(""),
      temperature: z.number().min(0).max(2).nullable().default(null),
      maxTokens: z.number().int().min(0).max(500000).nullable().default(null),
      messages: z
        .array(
          z.object({
            role: z.enum(["system", "user", "assistant"]),
            content: z.string().max(300000),
          }),
        )
        .min(1)
        .max(80),
    }),
    response: z.object({ jobId: z.number(), model: z.string() }),
    async handler(ctx, args) {
      requireAiOwner(ctx);
      const totalChars = args.messages.reduce((s, m) => s + m.content.length, 0);
      if (totalChars > 400000) {
        throw new Error("拼入的内容太长了（超过 40 万字）。取消勾选一部分拼入内容，或先精简大纲再生成。");
      }
      const config = await resolveAiConfig(ctx, {
        profileId: args.profileId,
        model: args.model,
      });
      if (args.temperature !== null) config.temperature = args.temperature;
      if (args.maxTokens !== null) config.maxTokens = args.maxTokens;
      const messages: AiMessage[] = [
        ...(config.systemPrompt.trim()
          ? [{ role: "system" as const, content: config.systemPrompt.trim() }]
          : []),
        ...args.messages,
      ];
      const db = ctx.db<typeof schema>();
      const [job] = await db
        .insert(schema.aiJobs)
        .values({
          novelId: args.novelId,
          chapterId: args.chapterId,
          task: args.task,
          model: config.model,
          status: "running",
        })
        .returning();
      if (!job) throw new Error("启动生成失败，请重试");
      void runAiJob(ctx, job.id, config, messages, args.task, args.novelId, args.chapterId);
      return { jobId: job.id, model: config.model };
    },
  }),

  getAiJob: defineAction({
    description: "查询流式生成任务的进度：已生成的部分文本、状态、用量与错误。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({
      id: z.number(),
      status: z.enum(["running", "done", "error", "cancelled"]),
      partial: z.string(),
      result: z.string(),
      reasoning: z.string(),
      error: z.string(),
      model: z.string(),
      promptTokens: z.number().nullable(),
      completionTokens: z.number().nullable(),
      elapsedMs: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [job] = await db
        .select()
        .from(schema.aiJobs)
        .where(eq(schema.aiJobs.id, args.id));
      if (!job) throw new Error("生成任务不存在");
      let status = job.status;
      let error = job.error;
      if (status === "running" && Date.now() - job.createdAt.getTime() > 16 * 60 * 1000) {
        status = "error";
        error = "生成任务超时未完成（可能接口太慢或已中断）。可重试，或在 AI 设置里调大超时。";
        await db
          .update(schema.aiJobs)
          .set({ status, error, updatedAt: new Date() })
          .where(eq(schema.aiJobs.id, job.id));
      }
      return {
        id: job.id,
        status,
        partial: job.partial,
        result: job.result,
        reasoning: job.reasoning,
        error,
        model: job.model,
        promptTokens: job.promptTokens,
        completionTokens: job.completionTokens,
        elapsedMs: job.elapsedMs,
      };
    },
  }),

  cancelAiJob: defineAction({
    description: "停止正在进行的流式生成（已生成的部分文本保留）。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      requireAiOwner(ctx);
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.aiJobs)
        .set({ cancelRequested: 1, updatedAt: new Date() })
        .where(eq(schema.aiJobs.id, args.id));
      return { ok: true };
    },
  }),

  getAiUsage: defineAction({
    description: "AI 累计用量统计：总调用次数、输入/输出 token 合计、按模型拆分（只统计接口返回了 usage 的调用）。",
    request: z.object({}),
    response: z.object({
      totalCalls: z.number(),
      promptTokens: z.number(),
      completionTokens: z.number(),
      byModel: z.array(
        z.object({
          model: z.string(),
          calls: z.number(),
          promptTokens: z.number(),
          completionTokens: z.number(),
        }),
      ),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const runs = await db.select().from(schema.aiRuns);
      const byModel = new Map<
        string,
        { model: string; calls: number; promptTokens: number; completionTokens: number }
      >();
      for (const r of runs) {
        const entry = byModel.get(r.model) ?? {
          model: r.model || "（未知模型）",
          calls: 0,
          promptTokens: 0,
          completionTokens: 0,
        };
        entry.calls += 1;
        entry.promptTokens += r.promptTokens ?? 0;
        entry.completionTokens += r.completionTokens ?? 0;
        byModel.set(r.model, entry);
      }
      return {
        totalCalls: runs.length,
        promptTokens: runs.reduce((s, r) => s + (r.promptTokens ?? 0), 0),
        completionTokens: runs.reduce((s, r) => s + (r.completionTokens ?? 0), 0),
        byModel: [...byModel.values()].sort((a, b) => b.calls - a.calls),
      };
    },
  }),

  listPromptTemplates: defineAction({
    description: "列出提示词模板库（内置：番茄作者、快短准狠+去AI味、手机排版、收益当场消费、系统提示极简；可改可新增）。",
    request: z.object({}),
    response: z.object({
      templates: z.array(
        z.object({
          id: z.number(),
          name: z.string(),
          category: z.string(),
          content: z.string(),
          builtin: z.boolean(),
        }),
      ),
    }),
    async handler(ctx) {
      const rows = await ensureBuiltinTemplates(ctx);
      return {
        templates: rows.map((t) => ({
          id: t.id,
          name: t.name,
          category: t.category,
          content: t.content,
          builtin: Boolean(t.builtinKey),
        })),
      };
    },
  }),

  savePromptTemplate: defineAction({
    description: "新增或修改一个提示词模板（内置模板改完即存为你的版本）。",
    request: z.object({
      id: z.number().int().positive().nullable().default(null),
      name: z.string().trim().min(1, "模板名不能为空").max(50),
      category: z.string().trim().max(20).default("自定义"),
      content: z.string().max(5000).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      if (args.id) {
        await db
          .update(schema.promptTemplates)
          .set({
            name: args.name,
            category: args.category,
            content: args.content,
            updatedAt: new Date(),
          })
          .where(eq(schema.promptTemplates.id, args.id));
        ctx.invalidateQueries();
        return { id: args.id };
      }
      const existing = await db.select().from(schema.promptTemplates);
      const [row] = await db
        .insert(schema.promptTemplates)
        .values({
          name: args.name,
          category: args.category,
          content: args.content,
          sortOrder: existing.length,
        })
        .returning();
      if (!row) throw new Error("保存模板失败，请重试");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deletePromptTemplate: defineAction({
    description: "删除一个提示词模板。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.promptTemplates)
        .where(eq(schema.promptTemplates.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  resetBuiltinTemplates: defineAction({
    description: "把内置提示词模板恢复为默认内容（你自己新建的模板保留）。",
    request: z.object({}),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.promptTemplates);
      for (const [i, t] of BUILTIN_TEMPLATES.entries()) {
        const existing = rows.find((r) => r.builtinKey === t.key);
        if (existing) {
          await db
            .update(schema.promptTemplates)
            .set({ name: t.name, category: t.category, content: t.content, updatedAt: new Date() })
            .where(eq(schema.promptTemplates.id, existing.id));
        } else {
          await db.insert(schema.promptTemplates).values({
            name: t.name,
            category: t.category,
            content: t.content,
            builtinKey: t.key,
            sortOrder: i,
          });
        }
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  snapshotChapter: defineAction({
    description: "把章节当前标题、细纲、摘要、正文存为一个历史版本（AI 改稿前自动调用，也可手动存）。",
    request: z.object({
      chapterId: z.number().int().positive(),
      source: z.string().trim().max(50).default("手动存版"),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [chapter] = await db
        .select()
        .from(schema.chapters)
        .where(eq(schema.chapters.id, args.chapterId));
      if (!chapter) throw new Error("章节不存在，可能已被删除");
      await snapshotChapterRow(ctx, chapter, args.source);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  listChapterVersions: defineAction({
    description: "列出某章的历史版本（来源、时间、字数与全文），可对比与回滚。",
    request: z.object({ chapterId: z.number().int().positive() }),
    response: z.object({
      versions: z.array(
        z.object({
          id: z.number(),
          title: z.string(),
          outline: z.string(),
          summary: z.string(),
          content: z.string(),
          source: z.string(),
          wordCount: z.number(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.chapterVersions)
        .where(eq(schema.chapterVersions.chapterId, args.chapterId))
        .orderBy(desc(schema.chapterVersions.id));
      return {
        versions: rows.map((v) => ({
          id: v.id,
          title: v.title,
          outline: v.outline,
          summary: v.summary,
          content: v.content,
          source: v.source,
          wordCount: countWords(v.content),
          createdAt: v.createdAt.toISOString(),
        })),
      };
    },
  }),

  restoreChapterVersion: defineAction({
    description: "把章节回滚到某个历史版本（回滚前自动把当前版存为新版本）。",
    request: z.object({ versionId: z.number().int().positive() }),
    response: z.object({ chapterId: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [version] = await db
        .select()
        .from(schema.chapterVersions)
        .where(eq(schema.chapterVersions.id, args.versionId));
      if (!version) throw new Error("版本不存在，可能已被删除");
      const [chapter] = await db
        .select()
        .from(schema.chapters)
        .where(eq(schema.chapters.id, version.chapterId));
      if (!chapter) throw new Error("章节不存在，可能已被删除");
      await snapshotChapterRow(ctx, chapter, "回滚前自动存版");
      await db
        .update(schema.chapters)
        .set({
          title: version.title || chapter.title,
          outline: version.outline,
          summary: version.summary,
          content: version.content,
          updatedAt: new Date(),
        })
        .where(eq(schema.chapters.id, chapter.id));
      await touchNovel(ctx, chapter.novelId);
      ctx.invalidateQueries();
      return { chapterId: chapter.id };
    },
  }),

  deleteChapterVersion: defineAction({
    description: "删除一个章节历史版本。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.chapterVersions)
        .where(eq(schema.chapterVersions.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  importNovel: defineAction({
    description: "导入 TXT/Markdown 拆分好的章节建一本新书（每章标题+正文）。",
    request: z.object({
      title: z.string().trim().min(1, "书名不能为空").max(100),
      genre: z.string().trim().max(50).default(""),
      chapters: z
        .array(
          z.object({
            title: z.string().trim().min(1).max(100),
            content: z.string().max(300000).default(""),
          }),
        )
        .min(1)
        .max(2000),
    }),
    response: z.object({ novelId: z.number(), chapterCount: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [novel] = await db
        .insert(schema.novels)
        .values({ title: args.title, genre: args.genre, status: "连载中" })
        .returning();
      if (!novel) throw new Error("导入建书失败，请重试");
      for (const [i, c] of args.chapters.entries()) {
        await db.insert(schema.chapters).values({
          novelId: novel.id,
          title: c.title,
          sortOrder: i,
          status: c.content.trim() ? "草稿" : "未写",
          content: c.content,
        });
      }
      ctx.invalidateQueries();
      return { novelId: novel.id, chapterCount: args.chapters.length };
    },
  }),

  searchAll: defineAction({
    description: "全局搜索：章节标题/细纲/正文、人物、伏笔、素材、选题与小说名，返回命中位置可跳转。",
    request: z.object({ query: z.string().trim().min(1).max(100) }),
    response: z.object({
      results: z.array(
        z.object({
          kind: z.string(),
          novelId: z.number().nullable(),
          chapterId: z.number().nullable(),
          title: z.string(),
          snippet: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const q = args.query.toLowerCase();
      const results: Array<{
        kind: string;
        novelId: number | null;
        chapterId: number | null;
        title: string;
        snippet: string;
      }> = [];
      const snippetOf = (text: string) => {
        const idx = text.toLowerCase().indexOf(q);
        if (idx < 0) return text.slice(0, 80);
        return `${idx > 30 ? "…" : ""}${text.slice(Math.max(0, idx - 30), idx + 70)}…`;
      };
      const novels = await db.select().from(schema.novels);
      const novelTitle = new Map(novels.map((n) => [n.id, n.title]));
      for (const n of novels) {
        if (n.title.toLowerCase().includes(q) || n.outline.toLowerCase().includes(q)) {
          results.push({
            kind: "小说",
            novelId: n.id,
            chapterId: null,
            title: `《${n.title}》`,
            snippet: snippetOf(n.outline || n.synopsis),
          });
        }
      }
      const chapters = await db
        .select()
        .from(schema.chapters)
        .orderBy(asc(schema.chapters.novelId), asc(schema.chapters.sortOrder));
      const chapterNum = new Map<number, number>();
      const perNovel = new Map<number, number>();
      for (const c of chapters) {
        const n = (perNovel.get(c.novelId) ?? 0) + 1;
        perNovel.set(c.novelId, n);
        chapterNum.set(c.id, n);
      }
      for (const c of chapters) {
        const hay = `${c.title}\n${c.outline}\n${c.summary}\n${c.content}`;
        if (hay.toLowerCase().includes(q)) {
          results.push({
            kind: "章节",
            novelId: c.novelId,
            chapterId: c.id,
            title: `《${novelTitle.get(c.novelId) ?? ""}》第${chapterNum.get(c.id)}章 ${c.title}`,
            snippet: snippetOf(hay),
          });
        }
        if (results.length >= 80) break;
      }
      const characters = await db.select().from(schema.characters);
      for (const c of characters) {
        if (`${c.name}${c.role}${c.profile}`.toLowerCase().includes(q)) {
          results.push({
            kind: "人物",
            novelId: c.novelId,
            chapterId: null,
            title: `${c.name}${c.role ? `（${c.role}）` : ""}`,
            snippet: snippetOf(c.profile),
          });
        }
      }
      const foreshadows = await db.select().from(schema.foreshadows);
      for (const f of foreshadows) {
        if (`${f.title}${f.detail}`.toLowerCase().includes(q)) {
          results.push({
            kind: "伏笔",
            novelId: f.novelId,
            chapterId: null,
            title: f.title,
            snippet: snippetOf(f.detail),
          });
        }
      }
      const materials = await db.select().from(schema.materials);
      for (const m of materials) {
        if (`${m.title}${m.content}`.toLowerCase().includes(q)) {
          results.push({
            kind: "素材",
            novelId: m.novelId,
            chapterId: null,
            title: m.title,
            snippet: snippetOf(m.content),
          });
        }
      }
      const topics = await db.select().from(schema.topics);
      for (const t of topics) {
        const hay = `${t.title}${t.sellingPoint}${t.mechanism}${t.hook}`;
        if (hay.toLowerCase().includes(q)) {
          results.push({
            kind: "选题",
            novelId: t.novelId,
            chapterId: null,
            title: `选题《${t.title}》`,
            snippet: snippetOf(hay),
          });
        }
      }
      return { results: results.slice(0, 80) };
    },
  }),

  aiReview: defineAction({
    description: "AI 审稿/一致性检查：传入组装好的上下文与清单，返回结构化问题列表（类别、严重程度、章号、原文片段、问题、改法）。",
    request: z.object({
      kind: z.enum(["审本章", "全书一致性"]).default("审本章"),
      novelId: z.number().int().positive().nullable().default(null),
      chapterId: z.number().int().positive().nullable().default(null),
      profileId: z.number().int().positive().nullable().default(null),
      model: z.string().max(200).default(""),
      temperature: z.number().min(0).max(2).nullable().default(null),
      prompt: z.string().min(1).max(300000),
    }),
    response: z.object({
      issues: z.array(
        z.object({
          category: z.string(),
          severity: z.string(),
          chapterNum: z.number(),
          quote: z.string(),
          problem: z.string(),
          suggestion: z.string(),
        }),
      ),
      raw: z.string(),
      model: z.string(),
      promptTokens: z.number().nullable(),
      completionTokens: z.number().nullable(),
      elapsedMs: z.number(),
    }),
    async handler(ctx, args) {
      requireAiOwner(ctx);
      const config = await resolveAiConfig(ctx, {
        profileId: args.profileId,
        model: args.model,
      });
      if (args.temperature !== null) config.temperature = args.temperature;
      const instruction =
        args.kind === "审本章"
          ? [
              "",
              "【审稿清单】逐项检查，只报真问题，不要凑数：",
              "1. 剧情节奏：拖沓、无效日常、信息重复、钩子弱",
              "2. 爽点兑现：收益/到账是否当场消费成可见爽点，爽点是否当场落地、围观者反应是否写足",
              "3. 数字与设定一致性：金额、时间、等级、规则前后矛盾",
              "4. 人名与称呼：写错、混淆、称呼不一致",
              "5. 情绪拍：是否按本章情绪节拍落地（抑章提前给爽、爽章没兑现都算问题）",
              "6. 对照节点：主角与反派本章成长是否都推进、差距是否交锋验证",
              "7. 伏笔：该埋没埋、该呼应没呼应、提前揭底",
              "8. 去AI味：套话、排比、总结腔、对话不口语",
              "只输出 JSON 数组，不要解释。元素字段：category（上面八类之一）、severity（高/中/低）、chapterNum（章号数字）、quote（原文片段，30字内）、problem（问题）、suggestion（具体改法）。没问题就输出 []。",
            ].join("\n")
          : [
              "",
              "【全书一致性检查】跨章检查，只报真问题：数字/金额/时间线冲突、人名混淆、设定规则前后矛盾、伏笔逾期未回收、情绪连抑太久、反派掉线太久、对照组差距失控、细纲与正文走向偏离。",
              "只输出 JSON 数组，不要解释。元素字段：category、severity（高/中/低）、chapterNum（相关章号数字，不确定填0）、quote（依据片段）、problem（问题）、suggestion（改法）。没问题就输出 []。",
            ].join("\n");
      const messages: AiMessage[] = [
        ...(config.systemPrompt.trim()
          ? [{ role: "system" as const, content: config.systemPrompt.trim() }]
          : []),
        { role: "user", content: args.prompt + instruction },
      ];
      const started = Date.now();
      const result = await callChatCompletion(config, messages);
      const elapsedMs = Date.now() - started;
      const db = ctx.db<typeof schema>();
      await db.insert(schema.aiRuns).values({
        novelId: args.novelId,
        chapterId: args.chapterId,
        task: args.kind,
        model: result.model,
        prompt: args.prompt.slice(0, 60000),
        result: result.content,
        promptTokens: result.promptTokens,
        completionTokens: result.completionTokens,
        elapsedMs,
      });
      const parsed = parseJsonArray(result.content);
      const issues = (parsed ?? [])
        .filter((i) => i && typeof i === "object")
        .map((i) => {
          const o = i as Record<string, unknown>;
          const str = (v: unknown, max: number) =>
            typeof v === "string" ? v.slice(0, max) : "";
          return {
            category: str(o.category, 30) || "其他",
            severity: str(o.severity, 10) || "中",
            chapterNum:
              typeof o.chapterNum === "number" ? Math.round(o.chapterNum) : 0,
            quote: str(o.quote, 200),
            problem: str(o.problem, 1000),
            suggestion: str(o.suggestion, 1000),
          };
        })
        .filter((i) => i.problem);
      ctx.invalidateQueries();
      return {
        issues,
        raw: parsed ? "" : result.content,
        model: result.model,
        promptTokens: result.promptTokens,
        completionTokens: result.completionTokens,
        elapsedMs,
      };
    },
  }),

  mergeTopics: defineAction({
    description: "把两个选题方案的元素合并，让 AI 再生成一个融合版选题存入选题库。",
    request: z.object({
      idA: z.number().int().positive(),
      idB: z.number().int().positive(),
      note: z.string().trim().max(1000).default(""),
      profileId: z.number().int().positive().nullable().default(null),
      model: z.string().max(200).default(""),
    }),
    response: z.object({ created: z.number(), ids: z.array(z.number()), model: z.string() }),
    async handler(ctx, args) {
      requireAiOwner(ctx);
      const db = ctx.db<typeof schema>();
      const all = await db.select().from(schema.topics);
      const a = all.find((t) => t.id === args.idA);
      const b = all.find((t) => t.id === args.idB);
      if (!a || !b) throw new Error("选题不存在，可能已被删除");
      const describe = (t: typeof a) =>
        [
          `《${t.title}》(${t.genre})`,
          `卖点：${t.sellingPoint}`,
          `核心机制：${t.mechanism}`,
          `开篇钩子：${t.hook}`,
          `长线引擎：${t.engine}`,
          `情绪引擎：${t.emotionEngine}`,
          `对照组：${t.contrast}`,
          `风险：${t.risk}`,
        ].join("\n");
      const config = await resolveAiConfig(ctx, {
        profileId: args.profileId,
        model: args.model,
      });
      const prompt = [
        "把下面两个网文选题方案合并成一个更强的新方案：取两者的最强元素（机制、钩子、情绪引擎、对照组）融合，避开两者的风险，不要简单拼接，要形成自洽的新机制与新书名。",
        args.note ? `合并要求：${args.note}` : "",
        "",
        "【方案A】",
        describe(a),
        "",
        "【方案B】",
        describe(b),
        "",
        "只输出一个 JSON 数组（1 个元素），不要解释、不要 markdown 代码块。字段：title, genre, sellingPoint, mechanism, hook, engine, emotionEngine, contrast, risk, scoreReason, scores{hook,emotion,contrast,payoff,longevity}（50分制五维，每维0-10）。每个文本字段 60-220 字。",
      ]
        .filter(Boolean)
        .join("\n");
      const messages: AiMessage[] = [
        ...(config.systemPrompt.trim()
          ? [{ role: "system" as const, content: config.systemPrompt.trim() }]
          : []),
        { role: "user", content: prompt },
      ];
      const started = Date.now();
      const result = await callChatCompletion(config, messages);
      await db.insert(schema.aiRuns).values({
        task: "合并选题",
        model: result.model,
        prompt: prompt.slice(0, 60000),
        result: result.content,
        promptTokens: result.promptTokens,
        completionTokens: result.completionTokens,
        elapsedMs: Date.now() - started,
      });
      const ids = await insertTopicsFromAiText(
        ctx,
        result.content,
        `合并《${a.title}》+《${b.title}》${args.note ? `；${args.note}` : ""}`,
      );
      if (ids.length === 0) {
        throw new Error("AI 返回的内容没法解析成选题，原文已存进生成记录。");
      }
      ctx.invalidateQueries();
      return { created: ids.length, ids, model: result.model };
    },
  }),

  generateTitleVariants: defineAction({
    description: "为一个选题再生成一批书名变体，点选即可替换原书名。",
    request: z.object({
      topicId: z.number().int().positive(),
      profileId: z.number().int().positive().nullable().default(null),
      model: z.string().max(200).default(""),
    }),
    response: z.object({ titles: z.array(z.string()), model: z.string() }),
    async handler(ctx, args) {
      requireAiOwner(ctx);
      const db = ctx.db<typeof schema>();
      const [topic] = await db
        .select()
        .from(schema.topics)
        .where(eq(schema.topics.id, args.topicId));
      if (!topic) throw new Error("选题不存在，可能已被删除");
      const config = await resolveAiConfig(ctx, {
        profileId: args.profileId,
        model: args.model,
      });
      const prompt = [
        `为这个网文选题生成 8 个书名变体，抓眼、带钩子、符合番茄等平台起名习惯，风格拉开差异（强冲突型、反差型、悬念型、直白爽点型各几个）。`,
        `原书名：《${topic.title}》 题材：${topic.genre}`,
        `卖点：${topic.sellingPoint}`,
        `核心机制：${topic.mechanism}`,
        `开篇钩子：${topic.hook}`,
        "只输出 JSON 字符串数组，不要解释。例：[\"书名1\",\"书名2\"]",
      ].join("\n");
      const messages: AiMessage[] = [
        ...(config.systemPrompt.trim()
          ? [{ role: "system" as const, content: config.systemPrompt.trim() }]
          : []),
        { role: "user", content: prompt },
      ];
      const result = await callChatCompletion(config, messages);
      const parsed = parseJsonArray(result.content);
      const titles = (parsed ?? [])
        .filter((t): t is string => typeof t === "string" && t.trim().length > 0)
        .map((t) => t.trim().slice(0, 100))
        .slice(0, 12);
      if (titles.length === 0) throw new Error("AI 没返回可用的书名，换个模型再试。");
      return { titles, model: result.model };
    },
  }),

  exportNovel: defineAction({
    description: "把整本小说（完整大纲、剧情线、情绪规划、对照组与双线成长节点、每章细纲、设定、人物、伏笔与全部章节正文）导出为 TXT 或 Markdown 文本。",
    request: z.object({
      id: z.number().int().positive(),
      format: z.enum(["txt", "md"]),
    }),
    response: z.object({ filename: z.string(), text: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [novel] = await db
        .select()
        .from(schema.novels)
        .where(eq(schema.novels.id, args.id));
      if (!novel) throw new Error("小说不存在，可能已被删除");
      const chapterRows = await db
        .select()
        .from(schema.chapters)
        .where(eq(schema.chapters.novelId, args.id))
        .orderBy(asc(schema.chapters.sortOrder), asc(schema.chapters.id));
      const characterRows = await db
        .select()
        .from(schema.characters)
        .where(eq(schema.characters.novelId, args.id))
        .orderBy(asc(schema.characters.id));
      const worldRows = await db
        .select()
        .from(schema.worldEntries)
        .where(eq(schema.worldEntries.novelId, args.id))
        .orderBy(asc(schema.worldEntries.id));
      const foreshadowRows = await db
        .select()
        .from(schema.foreshadows)
        .where(eq(schema.foreshadows.novelId, args.id))
        .orderBy(asc(schema.foreshadows.id));
      const materialRows = await db
        .select()
        .from(schema.materials)
        .where(eq(schema.materials.novelId, args.id))
        .orderBy(asc(schema.materials.id));
      const plotLineRows = await db
        .select()
        .from(schema.plotLines)
        .where(eq(schema.plotLines.novelId, args.id))
        .orderBy(asc(schema.plotLines.sortOrder), asc(schema.plotLines.id));
      const linkRows = await db
        .select()
        .from(schema.chapterPlotLines)
        .where(eq(schema.chapterPlotLines.novelId, args.id));
      const emotionArcRows = await db
        .select()
        .from(schema.emotionArcs)
        .where(eq(schema.emotionArcs.novelId, args.id))
        .orderBy(asc(schema.emotionArcs.sortOrder), asc(schema.emotionArcs.id));
      const contrastGroupRows = await db
        .select()
        .from(schema.contrastGroups)
        .where(eq(schema.contrastGroups.novelId, args.id))
        .orderBy(asc(schema.contrastGroups.sortOrder), asc(schema.contrastGroups.id));
      const contrastMilestoneRows = await db
        .select()
        .from(schema.contrastMilestones)
        .where(eq(schema.contrastMilestones.novelId, args.id))
        .orderBy(asc(schema.contrastMilestones.sortOrder), asc(schema.contrastMilestones.id));
      const chapterNumber = new Map(chapterRows.map((c, i) => [c.id, i + 1]));
      const linesOfChapter = (chapterId: number) =>
        plotLineRows.filter((p) =>
          linkRows.some(
            (l) => l.chapterId === chapterId && l.plotLineId === p.id,
          ),
        );

      const md = args.format === "md";
      const h1 = (t: string) => (md ? `# ${t}` : t);
      const h2 = (t: string) => (md ? `## ${t}` : `\n【${t}】`);
      const h3 = (t: string) => (md ? `### ${t}` : `\n— ${t} —`);
      const lines: string[] = [h1(novel.title), ""];
      if (novel.genre) lines.push(`题材：${novel.genre}`);
      lines.push(`状态：${novel.status}`);
      if (novel.synopsis) lines.push("", h2("简介"), novel.synopsis);
      const [adoptedTopic] = await db
        .select()
        .from(schema.topics)
        .where(eq(schema.topics.novelId, args.id));
      if (adoptedTopic) {
        lines.push("", h2("选题"));
        lines.push(`《${adoptedTopic.title}》${adoptedTopic.genre ? `（${adoptedTopic.genre}）` : ""}（${adoptedTopic.source}）`);
        if (adoptedTopic.sellingPoint) lines.push(`卖点：${adoptedTopic.sellingPoint}`);
        if (adoptedTopic.mechanism) lines.push(`核心机制：${adoptedTopic.mechanism}`);
        if (adoptedTopic.hook) lines.push(`开篇钩子：${adoptedTopic.hook}`);
        if (adoptedTopic.engine) lines.push(`长线引擎：${adoptedTopic.engine}`);
        if (adoptedTopic.emotionEngine) lines.push(`情绪引擎（先抑后扬）：${adoptedTopic.emotionEngine}`);
        if (adoptedTopic.contrast) lines.push(`对照组（主角↔反派）：${adoptedTopic.contrast}`);
        if (adoptedTopic.risk) lines.push(`风险：${adoptedTopic.risk}`);
        lines.push(
          `打分（50分制）：钩子 ${adoptedTopic.scoreHook} / 情绪引擎 ${adoptedTopic.scoreEmotion} / 对照组 ${adoptedTopic.scoreContrast} / 爽点兑现 ${adoptedTopic.scorePayoff} / 长线 ${adoptedTopic.scoreLongevity}（总分 ${
            adoptedTopic.scoreHook +
            adoptedTopic.scoreEmotion +
            adoptedTopic.scoreContrast +
            adoptedTopic.scorePayoff +
            adoptedTopic.scoreLongevity
          }/50）${adoptedTopic.scoreReason ? `；理由：${adoptedTopic.scoreReason}` : ""}`,
        );
      }
      if (novel.outline) lines.push("", h2("完整大纲"), novel.outline);
      if (novel.volumeOutline) lines.push("", h2("卷纲"), novel.volumeOutline);
      if (novel.styleNotes) lines.push("", h2("文风要求"), novel.styleNotes);
      if (plotLineRows.length) {
        lines.push("", h2("剧情线"));
        for (const kind of ["主线", "支线", "隐藏线"] as const) {
          const group = plotLineRows.filter((p) => p.kind === kind);
          if (!group.length) continue;
          lines.push("", h3(kind));
          for (const p of group) {
            const meta = [
              `状态：${p.status}`,
              p.startChapter ? `起始：${p.startChapter}` : "",
              p.payoffChapter
                ? `${kind === "隐藏线" ? "计划揭晓" : "计划收束"}：${p.payoffChapter}`
                : "",
              p.characters ? `涉及人物：${p.characters}` : "",
            ]
              .filter(Boolean)
              .join("；");
            lines.push("", md ? `#### ${p.title}` : `— ${p.title} —`, meta);
            if (p.goal)
              lines.push(`${kind === "隐藏线" ? "真相" : "核心目标"}：${p.goal}`);
            if (p.detail)
              lines.push(
                `${kind === "隐藏线" ? "埋设与揭晓节奏" : "走向与关键节点"}：${p.detail}`,
              );
            const advancing = linkRows
              .filter((l) => l.plotLineId === p.id)
              .map((l) => chapterNumber.get(l.chapterId))
              .filter((n): n is number => n !== undefined)
              .sort((a, b) => a - b);
            if (advancing.length)
              lines.push(
                `推进章节：${advancing.map((n) => `第${n}章`).join("、")}`,
              );
          }
        }
      }
      const emotionOf = (c: (typeof chapterRows)[number]) =>
        c.emotionPhase === "未规划"
          ? ""
          : `${c.emotionPhase}${c.emotionValue === null ? "" : ` ${c.emotionValue > 0 ? "+" : ""}${c.emotionValue}`}${c.emotionNote ? `（${c.emotionNote}）` : ""}`;
      if (emotionArcRows.length || chapterRows.some((c) => c.emotionPhase !== "未规划")) {
        lines.push("", h2("情绪规划（先抑后扬）"));
        for (const a of emotionArcRows) {
          const meta = [
            a.pattern,
            `状态：${a.status}`,
            a.startChapter ? `起始：${a.startChapter}` : "",
            a.payoffChapter ? `扬点：${a.payoffChapter}` : "",
            a.characters ? `打压者/围观者：${a.characters}` : "",
          ]
            .filter(Boolean)
            .join("；");
          lines.push("", md ? `#### ${a.title}` : `— ${a.title} —`, meta);
          if (a.suppress) lines.push(`抑（憋屈点）：${a.suppress}`);
          if (a.turning) lines.push(`蓄/转折：${a.turning}`);
          if (a.payoff) lines.push(`扬（爽点）：${a.payoff}`);
        }
        const planned = chapterRows
          .map((c, i) => ({ c, n: i + 1 }))
          .filter(({ c }) => c.emotionPhase !== "未规划");
        if (planned.length) {
          lines.push("", h3("逐章情绪曲线"));
          for (const { c, n } of planned)
            lines.push(`- 第${n}章《${c.title}》：${emotionOf(c)}`);
        }
      }
      if (contrastGroupRows.length) {
        lines.push("", h2("对照组（主角↔反派 · 双线成长）"));
        for (const g of contrastGroupRows) {
          const left = `${g.leftName || "（未命名）"}（${g.leftRole}）`;
          const right = `${g.rightName || "（未命名）"}（${g.rightRole}）`;
          lines.push("", md ? `#### ${g.title}` : `— ${g.title} —`);
          lines.push(`${g.kind}：${left} ↔ ${right}；状态：${g.status}`);
          if (g.axis) lines.push(`对照维度：${g.axis}`);
          if (g.mirror) lines.push(`镜像点（同起点/同处境）：${g.mirror}`);
          if (g.divergence) lines.push(`分叉点（不同选择）：${g.divergence}`);
          if (g.theme) lines.push(`主题对照：${g.theme}`);
          const nodes = contrastMilestoneRows.filter((m) => m.groupId === g.id);
          if (nodes.length) {
            lines.push("双线成长节点：");
            for (const m of nodes) {
              const power =
                m.leftPower !== null && m.rightPower !== null
                  ? `实力 ${m.leftPower} : ${m.rightPower}（${m.leftPower >= m.rightPower ? g.leftName || "主角方" : g.rightName || "反派方"}领先 ${Math.abs(m.leftPower - m.rightPower)}）`
                  : "";
              lines.push(
                `- ${m.chapterNum > 0 ? `第${m.chapterNum}章 ` : ""}《${m.title}》[${m.eventKind}]${power ? ` ${power}` : ""}`,
              );
              if (m.leftGrowth) lines.push(`  ${g.leftName || "主角方"}成长：${m.leftGrowth}`);
              if (m.rightGrowth) lines.push(`  ${g.rightName || "反派方"}成长：${m.rightGrowth}`);
              if (m.note) lines.push(`  备注：${m.note}`);
            }
          }
        }
      }
      if (characterRows.length) {
        lines.push("", h2("人物"));
        for (const c of characterRows) {
          lines.push("", h3(c.role ? `${c.name}（${c.role}）` : c.name));
          if (c.profile) lines.push(c.profile);
        }
      }
      if (worldRows.length) {
        lines.push("", h2("世界观 / 规则"));
        for (const w of worldRows) {
          lines.push("", h3(w.category ? `${w.category} · ${w.title}` : w.title));
          if (w.content) lines.push(w.content);
        }
      }
      if (foreshadowRows.length) {
        lines.push("", h2("伏笔"));
        for (const f of foreshadowRows) {
          const meta = [
            `状态：${f.status}`,
            f.plantedChapter ? `埋设：${f.plantedChapter}` : "",
            f.plannedPayoff ? `计划回收：${f.plannedPayoff}` : "",
          ]
            .filter(Boolean)
            .join("；");
          lines.push("", h3(f.title), meta);
          if (f.detail) lines.push(f.detail);
        }
      }
      if (materialRows.length) {
        lines.push("", h2("素材"));
        for (const m of materialRows) {
          lines.push("", h3(`${m.kind} · ${m.title}`));
          if (m.content) lines.push(m.content);
        }
      }
      if (chapterRows.length) {
        lines.push("", h2("每章细纲总览"));
        chapterRows.forEach((c, i) => {
          lines.push("", h3(`第${i + 1}章 ${c.title}`));
          const advancing = linesOfChapter(c.id);
          if (advancing.length)
            lines.push(
              `推进剧情线：${advancing.map((p) => `${p.kind}·${p.title}`).join("、")}`,
            );
          if (emotionOf(c)) lines.push(`本章情绪：${emotionOf(c)}`);
          for (const m of contrastMilestoneRows.filter((x) => x.chapterNum === i + 1)) {
            const g = contrastGroupRows.find((x) => x.id === m.groupId);
            if (g)
              lines.push(
                `本章对照节点：${g.title}《${m.title}》[${m.eventKind}] ${g.leftName || "主角方"}：${m.leftGrowth || "—"}；${g.rightName || "反派方"}：${m.rightGrowth || "—"}`,
              );
          }
          lines.push(c.outline.trim() ? c.outline : "（缺细纲）");
        });
      }
      lines.push("", h2("正文"));
      for (const c of chapterRows) {
        lines.push("", h3(c.title));
        const advancing = linesOfChapter(c.id);
        if (advancing.length)
          lines.push(
            md
              ? `> 本章推进：${advancing.map((p) => `${p.kind}·${p.title}`).join("、")}`
              : `本章推进：${advancing.map((p) => `${p.kind}·${p.title}`).join("、")}`,
          );
        if (emotionOf(c))
          lines.push(md ? `> 本章情绪：${emotionOf(c)}` : `本章情绪：${emotionOf(c)}`);
        {
          const n = chapterNumber.get(c.id) ?? 0;
          for (const m of contrastMilestoneRows.filter((x) => x.chapterNum === n)) {
            const g = contrastGroupRows.find((x) => x.id === m.groupId);
            if (g) {
              const text = `本章对照节点：${g.title}《${m.title}》[${m.eventKind}]`;
              lines.push(md ? `> ${text}` : text);
            }
          }
        }
        if (c.outline) lines.push(md ? `> 本章细纲：${c.outline}` : `本章细纲：${c.outline}`, "");
        if (c.content) lines.push(c.content);
      }
      const safeTitle = novel.title.replace(/[\\/:*?"<>|]/g, "_");
      return {
        filename: `${safeTitle}.${args.format}`,
        text: lines.join("\n"),
      };
    },
  }),
} satisfies ActionsModule;
