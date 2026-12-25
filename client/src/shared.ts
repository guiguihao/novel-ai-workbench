import { api, type ApiResponse } from "./api";

export type Novel = ApiResponse<typeof api, "listNovels">["novels"][number];
export type NovelData = ApiResponse<typeof api, "getNovel">;
export type ChapterMeta = NovelData["chapters"][number];
export type Topic = ApiResponse<typeof api, "listTopics">["topics"][number];
export type AiSettings = ApiResponse<typeof api, "getAiSettings">;
export type AiProfile = AiSettings["profiles"][number];

export interface ChapterDraft {
  id: number;
  title: string;
  status: ChapterMeta["status"];
  outline: string;
  summary: string;
  content: string;
}

export const inputCls =
  "w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]";
export const labelCls = "mb-1 block text-xs font-medium text-[var(--dim)]";
export const btnCls =
  "rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm text-[var(--text)] hover:border-[var(--accent)] disabled:opacity-50";
export const primaryBtnCls =
  "rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)] disabled:opacity-50";
export const chipCls =
  "inline-block shrink-0 rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-xs text-[var(--dim)]";

export function countWords(text: string): number {
  return text.replace(/\s/g, "").length;
}

/** 粗估 token：汉字约 1 个/token，其余字符约 4 个/token。 */
export function estimateTokens(text: string): number {
  let han = 0;
  let other = 0;
  for (const ch of text) {
    if (/[\u4e00-\u9fff]/.test(ch)) han += 1;
    else if (!/\s/.test(ch)) other += 1;
  }
  return Math.round(han + other / 4);
}

export type EmotionPhase = ChapterMeta["emotionPhase"];
export const EMOTION_PHASE_HINTS: Record<string, string> = {
  抑: "读者憋屈、恨打压者：本章不给爽，或只给一线小希望。",
  蓄: "主角暗中准备、底牌将亮：把读者的期待拉满，卡在爆发前。",
  扬: "反击开始、局势翻转：打压者开始慌，围观者态度松动。",
  爽: "打脸/收获当场落地：围观者反应拉满，主角实际得到东西。",
  余波: "清点收获、立新规矩，并抛出下一轮的钩子。",
  平: "过渡章：别连平，平完下一章必须抑或扬。",
};

export function emotionLabel(phase: EmotionPhase, value: number | null): string {
  if (phase === "未规划") return "情绪未规划";
  return value === null ? phase : `${phase} ${value > 0 ? "+" : ""}${value}`;
}

export function contrastGapLabel(
  group: NovelData["contrastGroups"][number],
  m: NovelData["contrastMilestones"][number],
): string {
  if (m.leftPower === null || m.rightPower === null) return "实力未填";
  const diff = m.leftPower - m.rightPower;
  if (diff === 0) return "势均力敌";
  return diff > 0
    ? `${group.leftName || "主角方"}领先 ${diff}`
    : `${group.rightName || "反派方"}领先 ${-diff}`;
}

export const TASK_CATEGORIES = ["选题", "大纲", "细纲", "正文", "审稿"] as const;
export type TaskCategory = (typeof TASK_CATEGORIES)[number];

export interface TaskPreset {
  profileId: number | null;
  model: string;
  temperature: number | null;
}

export function parseTaskPresets(json: string): Partial<Record<TaskCategory, TaskPreset>> {
  try {
    const parsed = JSON.parse(json) as Record<string, unknown>;
    const out: Partial<Record<TaskCategory, TaskPreset>> = {};
    for (const cat of TASK_CATEGORIES) {
      const v = parsed[cat];
      if (v && typeof v === "object") {
        const o = v as Record<string, unknown>;
        out[cat] = {
          profileId: typeof o.profileId === "number" ? o.profileId : null,
          model: typeof o.model === "string" ? o.model : "",
          temperature: typeof o.temperature === "number" ? o.temperature : null,
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function categoryOfTask(task: string): TaskCategory {
  if (task.includes("选题")) return "选题";
  if (task.includes("审") || task.includes("一致性")) return "审稿";
  if (task.includes("细纲")) return "细纲";
  if (
    task.includes("大纲") ||
    task.includes("卷纲") ||
    task.includes("骨架") ||
    task.includes("剧情线") ||
    task.includes("情绪") ||
    task.includes("对照")
  )
    return "大纲";
  return "正文";
}

/** 按任务类别取预设（配置档/模型/温度），没设就用默认。 */
export function presetFor(
  settings: AiSettings | undefined,
  task: string,
): { profileId: number | null; model: string; temperature: number | null } {
  if (!settings) return { profileId: null, model: "", temperature: null };
  const preset = parseTaskPresets(settings.taskPresets)[categoryOfTask(task)];
  return {
    profileId: preset?.profileId ?? null,
    model: preset?.model ?? "",
    temperature: preset?.temperature ?? null,
  };
}

export function formatElapsed(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}秒`;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
