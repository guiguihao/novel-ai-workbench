import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";
import {
  btnCls,
  chipCls,
  contrastGapLabel,
  copyText,
  countWords,
  EMOTION_PHASE_HINTS,
  emotionLabel,
  estimateTokens,
  formatElapsed,
  inputCls,
  labelCls,
  presetFor,
  primaryBtnCls,
  type ChapterDraft,
  type ChapterMeta,
  type Novel,
  type NovelData,
} from "./shared";

const FIELDS = actionFields<typeof Actions>();

const PLOT_LINE_KINDS = ["主线", "支线", "隐藏线"] as const;
type PlannedEmotionPhase = "抑" | "蓄" | "扬" | "爽" | "余波" | "平";

const PROMPT_TASKS = [
  "生成本章",
  "续写本章",
  "骨架一页纸",
  "生成完整大纲",
  "生成卷纲",
  "规划剧情线",
  "规划情绪曲线",
  "规划对照组",
  "生成本章细纲",
  "生成全书每章细纲",
  "扩写片段",
  "压缩片段",
  "润色片段",
  "去AI味",
  "换结尾钩子",
  "审本章挑问题",
  "生成本章摘要",
  "自定义任务",
] as const;
export type PromptTaskName = (typeof PROMPT_TASKS)[number];
type PromptTask = (typeof PROMPT_TASKS)[number];

function plannedCountOf(data: NovelData): number {
  return data.chapters.filter((c) => c.emotionPhase !== "未规划").length;
}

export interface AiPanelProps {
  novel: Novel;
  data: NovelData;
  draft: ChapterDraft | null;
  chapterMeta: ChapterMeta | undefined;
  onNotice: (msg: string) => void;
  onEditDraft: (patch: Partial<ChapterDraft>) => void;
  invalidate: () => void;
  onOpenSettings: () => void;
  onJumpChapter: (id: number) => void;
  onOpenTab: (tab: string) => void;
  externalRequest: { task: string; fragment: string; nonce: number } | null;
}

function PromptAssembler(props: AiPanelProps) {
  const { novel, data, draft, chapterMeta, onNotice } = props;
  const [task, setTask] = useState<PromptTask>("续写本章");
  const [onlyRelevantCharacters, setOnlyRelevantCharacters] = useState(false);
  useEffect(() => {
    const req = props.externalRequest;
    if (!req) return;
    if ((PROMPT_TASKS as readonly string[]).includes(req.task)) {
      setTask(req.task as PromptTask);
    }
    if (req.fragment) setFragment(req.fragment);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.externalRequest?.nonce]);
  const [includeOutline, setIncludeOutline] = useState(true);
  const [includePlotLines, setIncludePlotLines] = useState(true);
  const [includeEmotion, setIncludeEmotion] = useState(true);
  const [includeContrast, setIncludeContrast] = useState(true);
  const [includeCharacters, setIncludeCharacters] = useState(true);
  const [includeWorld, setIncludeWorld] = useState(true);
  const [includeForeshadows, setIncludeForeshadows] = useState(true);
  const [includePrevSummary, setIncludePrevSummary] = useState(true);
  const [targetWords, setTargetWords] = useState("2000");
  const [extra, setExtra] = useState("");
  const [fragment, setFragment] = useState("");
  const [copied, setCopied] = useState(false);
  const promptRef = useRef<HTMLTextAreaElement>(null);

  const prevChapterMeta = chapterMeta
    ? data.chapters[data.chapters.findIndex((c) => c.id === chapterMeta.id) - 1]
    : undefined;
  const prevChapterQuery = useQuery({
    queryKey: ["chapter", prevChapterMeta?.id],
    queryFn: () => api.getChapter({ id: prevChapterMeta?.id as number }),
    enabled: prevChapterMeta !== undefined && includePrevSummary,
  });
  const prevChapterEnding = prevChapterQuery.data?.content.trim().slice(-800) ?? "";

  const prompt = useMemo(() => {
    const lines: string[] = [];
    lines.push(
      `你是一位长篇小说写作助手。请严格依据下面的设定完成【${task}】，不要改动已确立的人物关系、世界观规则和伏笔真相，不要提前揭晓未到回收时机的伏笔。`,
    );
    lines.push("", `【小说】《${novel.title}》${novel.genre ? `（题材：${novel.genre}）` : ""}`);
    if (novel.synopsis) lines.push(`【简介】${novel.synopsis}`);
    const cap = (text: string, max: number) =>
      text.length > max ? `${text.slice(0, max)}\n（……此处截断，原文 ${text.length} 字）` : text;
    if (includeOutline && novel.outline) lines.push("", "【完整大纲】", cap(novel.outline, 16000));
    if (includeOutline && novel.volumeOutline) lines.push("", "【卷纲】", cap(novel.volumeOutline, 8000));
    const activeLines = data.plotLines.filter((p) => p.status !== "已放弃");
    if (includePlotLines && activeLines.length) {
      lines.push(
        "",
        "【剧情线】（主线是骨架；支线可多条，须与主线交汇；隐藏线的真相不要提前揭晓，只按埋设节奏露线索）",
      );
      for (const kind of PLOT_LINE_KINDS) {
        for (const p of activeLines.filter((x) => x.kind === kind)) {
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
          lines.push(`- ${kind}《${p.title}》（${meta}）`);
          if (p.goal)
            lines.push(`  ${kind === "隐藏线" ? "真相" : "核心目标"}：${p.goal}`);
          if (p.detail)
            lines.push(
              `  ${kind === "隐藏线" ? "埋设与揭晓节奏" : "走向与关键节点"}：${p.detail}`,
            );
        }
      }
    }
    const activeArcs = data.emotionArcs.filter((a) => a.status !== "已放弃");
    if (includeEmotion && (activeArcs.length || data.chapters.some((c) => c.emotionPhase !== "未规划"))) {
      lines.push(
        "",
        "【情绪规划·先抑后扬】（抑=读者憋屈恨打压者，蓄=期待拉满，扬/爽=当场打脸或收获落地，余波=清点收获抛新钩子；抑扬值 -5 最憋屈、+5 最爽。写正文时严格按本章节拍走：抑章不提前给爽，爽章必须当场兑现并写足围观者反应）",
      );
      for (const a of activeArcs) {
        const meta = [
          a.pattern,
          `状态：${a.status}`,
          a.startChapter ? `起始：${a.startChapter}` : "",
          a.payoffChapter ? `扬点：${a.payoffChapter}` : "",
          a.characters ? `打压者/围观者：${a.characters}` : "",
        ]
          .filter(Boolean)
          .join("；");
        lines.push(`- 情绪弧《${a.title}》（${meta}）`);
        if (a.suppress) lines.push(`  抑（憋屈点）：${a.suppress}`);
        if (a.turning) lines.push(`  蓄/转折：${a.turning}`);
        if (a.payoff) lines.push(`  扬（爽点）：${a.payoff}`);
      }
      const plannedChapters = data.chapters
        .map((c, i) => ({ c, n: i + 1 }))
        .filter(({ c }) => c.emotionPhase !== "未规划");
      const wholeCurve =
        task === "规划情绪曲线" ||
        task === "生成全书每章细纲" ||
        task === "生成完整大纲";
      const curveChapters = wholeCurve
        ? plannedChapters
        : plannedChapters.filter(({ n }) => {
            const cur = chapterMeta
              ? data.chapters.findIndex((c) => c.id === chapterMeta.id) + 1
              : 0;
            return Math.abs(n - cur) <= 3;
          });
      if (curveChapters.length) {
        lines.push(
          `${wholeCurve ? "逐章情绪曲线" : "本章前后情绪节拍"}：${curveChapters
            .map(
              ({ c, n }) =>
                `第${n}章${emotionLabel(c.emotionPhase, c.emotionValue)}${c.emotionNote ? `（${c.emotionNote}）` : ""}`,
            )
            .join(" → ")}`,
        );
      }
    }
    const activeGroups = data.contrastGroups.filter((g) => g.status !== "已放弃");
    if (includeContrast && activeGroups.length) {
      lines.push(
        "",
        "【对照组·主角↔反派双线成长】（主角需要反派对照，主角的成长需要反派的成长对照：两人镜像同起点、同处境，做不同的选择分叉，然后同步变强、交替领跑；实力/势头值 0-100。写正文时：反派不能掉线降智等着被打脸，他要在暗处同步成长；主角每次变强都要有反派的成长作参照，交锋当场验证差距；镜像事件里同样的考验两人不同做法要写出对照）",
      );
      const curNum = chapterMeta
        ? data.chapters.findIndex((c) => c.id === chapterMeta.id) + 1
        : 0;
      const wholeContrast =
        task === "规划对照组" ||
        task === "生成全书每章细纲" ||
        task === "生成完整大纲";
      for (const g of activeGroups) {
        lines.push(
          `- 对照组《${g.title}》[${g.kind}，状态：${g.status}] ${g.leftName || "主角方"}（${g.leftRole}）↔ ${g.rightName || "反派方"}（${g.rightRole}）`,
        );
        if (g.axis) lines.push(`  对照维度：${g.axis}`);
        if (g.mirror) lines.push(`  镜像点（同起点/同处境）：${g.mirror}`);
        if (g.divergence) lines.push(`  分叉点（不同选择）：${g.divergence}`);
        if (g.theme) lines.push(`  主题对照：${g.theme}`);
        const nodes = data.contrastMilestones.filter((m) => m.groupId === g.id);
        const shown = wholeContrast
          ? nodes
          : nodes.filter(
              (m) => m.chapterNum === 0 || Math.abs(m.chapterNum - curNum) <= 15,
            );
        for (const m of shown) {
          const power =
            m.leftPower !== null && m.rightPower !== null
              ? `实力 ${m.leftPower}:${m.rightPower}（${contrastGapLabel(g, m)}）`
              : "";
          lines.push(
            `  · ${m.chapterNum > 0 ? `第${m.chapterNum}章 ` : ""}《${m.title}》[${m.eventKind}]${power ? ` ${power}` : ""}`,
          );
          if (m.leftGrowth) lines.push(`    ${g.leftName || "主角方"}成长：${m.leftGrowth}`);
          if (m.rightGrowth) lines.push(`    ${g.rightName || "反派方"}成长：${m.rightGrowth}`);
          if (m.note) lines.push(`    备注：${m.note}`);
        }
        if (!wholeContrast && shown.length < nodes.length)
          lines.push(`  （另有 ${nodes.length - shown.length} 个离本章较远的节点未拼入）`);
      }
    }
    if (novel.styleNotes) lines.push("", "【文风要求】", novel.styleNotes);
    const relevantText = `${draft?.outline ?? chapterMeta?.outline ?? ""}${draft?.content.slice(-2000) ?? ""}`;
    const shownCharacters = onlyRelevantCharacters
      ? data.characters.filter((c) => relevantText.includes(c.name))
      : data.characters;
    if (includeCharacters && shownCharacters.length) {
      lines.push("", onlyRelevantCharacters ? "【相关人物】" : "【人物】");
      for (const c of shownCharacters) {
        lines.push(`- ${c.name}${c.role ? `（${c.role}）` : ""}${c.profile ? `：${c.profile}` : ""}`);
      }
    }
    if (includeWorld && data.worldEntries.length) {
      lines.push("", "【世界观 / 规则】");
      for (const w of data.worldEntries) {
        lines.push(`- ${w.category ? `${w.category} · ` : ""}${w.title}${w.content ? `：${w.content}` : ""}`);
      }
    }
    const open = data.foreshadows.filter(
      (f) => f.status === "已埋设" || f.status === "推进中",
    );
    if (includeForeshadows && open.length) {
      lines.push("", "【未回收伏笔】（注意呼应，不要遗忘，也不要提前揭底）");
      const curChapterNum = chapterMeta
        ? data.chapters.findIndex((c) => c.id === chapterMeta.id) + 1
        : 0;
      for (const f of open) {
        const payoffNum = Number(f.plannedPayoff.match(/\d+/)?.[0] ?? 0);
        const dueMark =
          payoffNum > 0 && curChapterNum > 0 && payoffNum <= curChapterNum + 2
            ? payoffNum < curChapterNum
              ? "⚠已逾期未回收，尽快回收或改期"
              : "⚠临近回收，本章注意呼应"
            : "";
        const meta = [
          dueMark,
          f.plantedChapter ? `埋设于${f.plantedChapter}` : "",
          f.plannedPayoff ? `计划回收：${f.plannedPayoff}` : "",
          `状态：${f.status}`,
        ]
          .filter(Boolean)
          .join("；");
        lines.push(`- ${f.title}（${meta}）${f.detail ? `：${f.detail}` : ""}`);
      }
    }
    if (includePrevSummary && chapterMeta) {
      const idx = data.chapters.findIndex((c) => c.id === chapterMeta.id);
      const prev = data.chapters
        .slice(0, idx)
        .filter((c) => c.summary.trim() || c.outline.trim())
        .slice(-5);
      if (prev.length) {
        lines.push("", "【前文摘要】");
        for (const c of prev) {
          const n = data.chapters.findIndex((x) => x.id === c.id) + 1;
          lines.push(`- 第${n}章《${c.title}》：${c.summary.trim() || c.outline.trim()}`);
        }
      }
    }
    if (includePrevSummary && prevChapterEnding) {
      lines.push("", "【上一章结尾（衔接语气与场景）】", prevChapterEnding);
    }
    if (chapterMeta) {
      const n = data.chapters.findIndex((c) => c.id === chapterMeta.id) + 1;
      lines.push("", `【当前章节】第${n}章《${draft?.title || chapterMeta.title}》`);
      const chapterLines = data.plotLines.filter((p) =>
        chapterMeta.plotLineIds.includes(p.id),
      );
      if (chapterLines.length)
        lines.push(
          `【本章推进的剧情线】${chapterLines.map((p) => `${p.kind}《${p.title}》`).join("、")}（本章须实质推进这几条线，不要只推进其中一条）`,
        );
      if (includeEmotion && chapterMeta.emotionPhase !== "未规划") {
        const phase = chapterMeta.emotionPhase as PlannedEmotionPhase;
        lines.push(
          `【本章情绪】${emotionLabel(chapterMeta.emotionPhase, chapterMeta.emotionValue)}：${EMOTION_PHASE_HINTS[phase]}${chapterMeta.emotionNote ? `本章备注：${chapterMeta.emotionNote}` : ""}`,
        );
      }
      if (includeContrast) {
        const here = data.contrastMilestones.filter((m) => m.chapterNum === n);
        for (const m of here) {
          const g = data.contrastGroups.find((x) => x.id === m.groupId);
          if (g)
            lines.push(
              `【本章对照节点】${g.title}《${m.title}》[${m.eventKind}] ${contrastGapLabel(g, m)}：${g.leftName || "主角方"}——${m.leftGrowth || "（未填）"}；${g.rightName || "反派方"}——${m.rightGrowth || "（未填）"}。本章须把双方这一阶段的成长都写到场（反派不在场也要有暗线笔墨），交锋/镜像要当场写出对照。`,
            );
        }
      }
      const outline = draft?.outline ?? chapterMeta.outline;
      if (outline.trim()) lines.push(`【本章细纲】${outline.trim()}`);
    }

    if (
      (task === "生成完整大纲" ||
        task === "生成卷纲" ||
        task === "骨架一页纸" ||
        task === "生成全书每章细纲" ||
        task === "规划剧情线" ||
        task === "规划情绪曲线" ||
        task === "规划对照组") &&
      data.chapters.length
    ) {
      lines.push("", "【现有章节与细纲】");
      data.chapters.forEach((c, i) => {
        const tags = data.plotLines
          .filter((p) => c.plotLineIds.includes(p.id))
          .map((p) => `${p.kind}·${p.title}`)
          .join("、");
        lines.push(
          `- 第${i + 1}章《${c.title}》（${c.status}${tags ? `；推进：${tags}` : ""}；情绪：${emotionLabel(c.emotionPhase, c.emotionValue)}${c.emotionNote ? `，${c.emotionNote}` : ""}）：${c.outline.trim() || "（缺细纲）"}`,
        );
      });
    }

    const words = targetWords.trim();
    lines.push("", "【任务要求】");
    if (task === "续写本章") {
      if (draft?.content.trim()) {
        lines.push("【本章已写正文（结尾部分）】", draft.content.trim().slice(-1200), "");
      }
      lines.push(
        `紧接上文（若无上文则从本章开头）续写正文${words ? `，约 ${words} 字` : ""}，严格按【本章细纲】的场景推进与结尾钩子写，不偏离完整大纲。只输出正文，不要解释。`,
      );
    } else if (task === "生成本章") {
      lines.push(
        `按【本章细纲】从头写完整章正文${words ? `，约 ${words} 字` : ""}：开场钩子先行，场景推进、冲突升级、情绪节拍、对照节点、伏笔呼应全部落地，结尾卡在钩子上。收益/到账当场消费成可见爽点。只输出正文，不要解释。`,
      );
    } else if (task === "骨架一页纸") {
      lines.push(
        "把这本书压成一页纸骨架（试写先行，先定骨架再扩纲）：一句话卖点、核心机制与限制、主线一句话、支线与隐藏线各一句话、主角↔反派对照组（镜像/分叉/终局）、前30章情绪弧（几轮先抑后扬、每轮打压者与扬点）、前三章钩子与第一个爽点、长线引擎（几百章靠什么转）、最大风险与规避。用条目列出，控制在一页内，不要写正文。",
      );
    } else if (task === "生成卷纲") {
      lines.push(
        novel.volumeOutline.trim()
          ? "在【卷纲】现有内容基础上补全、细化，不要推翻已定的分卷走向。"
          : "依据【完整大纲】、剧情线、情绪规划与对照组，为这本书生成卷纲。",
        "逐卷输出：第X卷《卷名》（第A-B章）/ 本卷目标 / 核心冲突 / 情绪轮次（几轮先抑后扬、卷内最高爽点）/ 对照组本卷节点（谁领先、交锋几次）/ 卷末高潮与钩子 / 本卷回收与新埋的伏笔。卷与卷之间目标升级、敌人换挡。用条目列出，不要写正文。",
      );
    } else if (task === "压缩片段") {
      lines.push("【待压缩片段】", fragment.trim() || "（在此粘贴要压缩的片段）", "");
      lines.push(
        `把上面片段压缩${words ? `到约 ${words} 字` : "到原来的一半左右"}：删无效日常、重复信息与解释腔，保留全部关键情节、爽点与钩子，节奏更紧。只输出压缩后的正文。`,
      );
    } else if (task === "去AI味") {
      lines.push("【待处理正文】", fragment.trim() || draft?.content.trim() || "（在此粘贴正文）", "");
      lines.push(
        "给上面正文去AI味：删套话与总结腔，打散工整排比，对话改口语，细节接地气，删「不禁/仿佛/这一刻」类高频词；情节、数字、人名、钩子一个不动。只输出改后的正文。",
      );
    } else if (task === "换结尾钩子") {
      lines.push("【本章正文】", draft?.content.trim() || fragment.trim() || "（本章还没有正文）", "");
      lines.push(
        "只重写本章结尾：给出一个更强的章末钩子段落（悬念、反转、危机或爽点预告，卡在最想点下一章的地方），与前文衔接自然。只输出新的结尾段落，不要输出全文，不要解释。",
      );
    } else if (task === "审本章挑问题") {
      lines.push("【本章正文】", draft?.content.trim() || "（本章还没有正文）", "");
      lines.push(
        "按清单审这一章，只报真问题：剧情节奏、爽点兑现（收益是否当场消费）、数字与设定一致性、人名、章末钩子、情绪拍是否落地、对照节点是否推进、伏笔呼应、去AI味。逐条输出：【类别·严重程度】原文片段 → 问题 → 具体改法。最后给一句总评：这一章能不能发、最大的问题是什么。不要直接重写正文。",
      );
    } else if (task === "自定义任务") {
      if (draft?.content.trim()) {
        lines.push("【本章正文】", draft.content.trim(), "");
      }
      lines.push(extra.trim() || "（在下面「补充要求」里写你要 AI 做的事）");
    } else if (task === "扩写片段") {
      lines.push("【待扩写片段】", fragment.trim() || "（在此粘贴要扩写的片段）", "");
      lines.push(
        `把上面片段扩写${words ? `到约 ${words} 字` : ""}：补足动作、神态、环境与心理描写，保持原意与视角不变。只输出扩写后的正文。`,
      );
    } else if (task === "润色片段") {
      lines.push("【待润色片段】", fragment.trim() || "（在此粘贴要润色的片段）", "");
      lines.push(
        "润色上面片段：修正语病与重复用词，提升画面感与节奏，不改变情节、信息量和人物语气。只输出润色后的正文。",
      );
    } else if (task === "生成完整大纲") {
      lines.push(
        novel.outline.trim()
          ? "在【完整大纲】现有内容基础上补全、细化成一份完整大纲，不要推翻已确立的主线与结局。"
          : "根据上面的题材、简介、人物与世界观，为这本书生成一份完整大纲。",
        "完整大纲须包含：核心卖点/一句话钩子、主线（主角想要什么→阻碍→如何解决）、分卷规划（每卷的章节范围、目标、高潮、卷末钩子）、情绪规划（先抑后扬：每卷几轮抑→蓄→扬、每轮打压者与爽点、爽点峰值如何逐轮升高）、对照组（主角↔反派：镜像点、分叉点、双线同步成长与交替领跑、终局对决如何证明主题）、主要人物弧光、伏笔总表（埋设章节→计划回收章节→真相）、结局（最终对决、情感落点、最后一幕）。若已有剧情线（主线/支线/隐藏线）、情绪弧、对照组与章节细纲，大纲须与之对齐。用条目列出，不要写正文。",
      );
    } else if (task === "规划剧情线") {
      lines.push(
        data.plotLines.length
          ? "在【剧情线】现有内容基础上补全、细化，不要推翻已确立的主线走向与隐藏线真相；缺哪类补哪类。"
          : "依据【完整大纲】、卷纲、人物与世界观，为这本书规划剧情线。",
        "按下面格式逐条输出（方便我录回工作台「剧情线」页）：",
        "【主线】一条。线名 / 核心目标（主角想要什么、最大阻碍、最终如何解决）/ 走向与关键节点（起点→升级→中点转折→最低谷→最终对决，标注大致章节）/ 起始章节 / 计划收束 / 涉及人物。",
        "【支线】2-4 条，每条：线名 / 支线目标（解决什么、和主线在哪里交汇、如何反哺主线）/ 走向与关键节点（开启→推进→与主线交汇→收束）/ 起始章节 / 计划收束 / 涉及人物。支线之间节奏错开，不要同章一起收束。",
        "【隐藏线】一条。线名 / 真相（读者暂时不知道什么、揭晓时颠覆什么认知）/ 埋设与揭晓节奏（前期露什么线索、误导方向、加深怀疑的节点、揭晓章节与方式、揭晓后如何改写主线局势）/ 起始章节 / 计划揭晓 / 涉及人物。",
        "若已有章节与细纲，各条线的节点须与之对齐，并指出每章主要推进哪几条线。用条目列出，不要写正文。",
      );
    } else if (task === "规划情绪曲线") {
      lines.push(
        activeArcs.length || plannedCountOf(data) > 0
          ? "在【情绪规划·先抑后扬】现有内容基础上补全、校准，不要推翻已定的扬点与爽点；指出连抑太久、爽点间隔太长、抑扬失衡的章节并给出改法。"
          : "依据【完整大纲】、卷纲、剧情线与现有章节细纲，为这本书规划先抑后扬的情绪曲线。",
        "硬规则：①先抑后扬成轮推进，每轮 3-7 章（大弧可到 10 章），连抑不超过 3 章，抑章只给一线小希望、不提前给爽；②抑必须具体：打压者当众做了什么、围观者如何附和、主角为什么暂时忍，读者要恨得起来；③蓄要让读者知道主角有底牌、打压者不知道，期待拉满卡在爆发前；④扬/爽必须当场兑现：打脸或收获落地、打压者失态付出代价、围观者改口、主角实际得到钱/地位/证据/人情中的至少一样，不许只口头占便宜；⑤爽点峰值一轮比一轮高，爽后用余波章清点收获并抛下一轮钩子；⑥不要连平，过渡章并入抑或蓄。",
        "按下面格式输出（方便我录回工作台「情绪」页）：",
        "【情绪弧】逐条：弧名 / 模式（先抑后扬）/ 起始章节 / 扬点章节 / 打压者与围观者 / 抑（憋屈点）/ 蓄与转折 / 扬（爽点与实际收获）。",
        "【逐章情绪表】逐章一行：第N章 阶段（抑/蓄/扬/爽/余波/平） 抑扬值（-5到+5） 本章憋屈点或爽点一句话。须覆盖【现有章节与细纲】的每一章，并与细纲情节对齐。",
        "用条目列出，不要写正文。",
      );
    } else if (task === "规划对照组") {
      lines.push(
        activeGroups.length
          ? "在【对照组·主角↔反派双线成长】现有内容基础上补全、校准，不要推翻已定的镜像点、分叉点与终局胜负；指出反派不成长、掉线太久、反超太早、差距过大没悬念、没有交锋验证的阶段并给出改法。"
          : "依据【完整大纲】、卷纲、剧情线、人物与现有章节细纲，为这本书规划对照组：主角需要反派对照，主角的成长需要反派的成长对照。",
        "硬规则：①先立镜像再分叉：主角与反派同起点/同处境/同遭遇（反派是「主角走了另一条路」的样子），面对同样的处境做不同的选择，由此走向相反；没有镜像的对照只是两个人打架。②反派必须同步成长：主角每变强一阶，反派也要用他的手段变强一阶（靠掠夺/靠山/禁术/算计，各有代价与隐患），不许反派原地等打脸、不许降智、不许掉线超过二三十章。③交替领跑：起点反派领先压制主角，中段你追我赶，正面交锋当场验证差距（谁占上风、围观者如何判断、输方失去什么），反超不能太早，反超后反派要有反扑或新对照组接棒。④镜像事件成对出现：同样的考验/处境（被羞辱、面对诱惑、救人还是自保）两人不同做法写出对照，主题在对照里自己长出来，不要喊口号。⑤差距要有悬念：双方实力/势头值（0-100）差距长期不超过约 30，终局对决正面对决分出胜负，胜负要证明主题对照（靠自己 vs 靠掠夺、守底线 vs 无底线）。⑥若是真假对照（真少爷↔假少爷等）：假方的每一次维持位置都要付出代价并留下把柄，真方的成长不靠身份靠自己挣，家人偏心的账要在对照里一笔笔攒。",
        "按下面格式输出（方便我录回工作台「对照」页）：",
        "【对照组】逐组：组名 / 类型（主角↔反派/真假对照/同门对手/兄弟姐妹/师徒/双主角）/ 主角方名字与身份 / 反派方名字与身份 / 对照维度（出身、资源、性格、成长路径、底线逐项对照）/ 镜像点 / 分叉点 / 主题对照。核心组一组必备，可再配 1-2 组次级对照（同门、兄弟姐妹等）错开节奏。",
        "【双线成长节点表】逐节点一行：第N章 节点名 [事件类型：各自成长/正面交锋/反派压制/主角反超/反派反扑/镜像事件/终局对决] 实力 主角方:反派方（0-100） 主角这一阶段的成长（靠什么、付什么代价） / 反派这一阶段的成长（靠什么手段、付什么代价）。须与【现有章节与细纲】对齐，节点间隔不要让反派掉线太久。",
        "用条目列出，不要写正文。",
      );
    } else if (task === "生成本章细纲") {
      const existing = (draft?.outline ?? chapterMeta?.outline ?? "").trim();
      lines.push(
        existing
          ? "把【本章细纲】细化、补全成可直接照着写正文的细纲，保留已定的情节与钩子。"
          : "依据【完整大纲】、卷纲与前文摘要，为当前章节生成一份细纲。",
        "细纲须包含：本章目标、开场钩子、2-3 个场景推进（每场写清谁在场、发生什么、信息增量）、冲突升级点、人物关系或状态变化、本章埋设/呼应/回收的伏笔、结尾钩子，并标注本章情绪节拍（抑/蓄/扬/爽/余波/平与抑扬值，须与【情绪规划·先抑后扬】一致：抑章写清憋屈点，爽章写清当场兑现与围观者反应），若本章有对照节点，写清主角与反派各自成长到哪一步、谁领先、如何交锋或镜像对照。用条目列出，不要写正文。",
      );
    } else if (task === "生成全书每章细纲") {
      lines.push(
        data.chapters.length
          ? "依据【完整大纲】与卷纲，为【现有章节与细纲】中的每一章生成细纲；已有细纲的章节在此基础上细化，不要推翻已写正文对应的情节。"
          : "依据【完整大纲】与卷纲，先规划全书（或第一卷）的章节划分，再为每一章生成细纲。",
        "逐章输出：第N章《章名》+ 本章目标、开场钩子、2-3 个场景推进、冲突升级、人物变化、伏笔埋设/回收、结尾钩子，并标注本章情绪节拍（抑/蓄/扬/爽/余波/平与抑扬值 -5到+5；全书按先抑后扬成轮推进，连抑不超过3章，爽点峰值逐轮升高），有对照节点的章节标注主角↔反派双线成长与谁领先（反派同步成长、不掉线）。章与章之间因果衔接，伏笔的埋设与回收要前后对应。用条目列出，不要写正文。",
      );
    } else {
      if (draft?.content.trim()) {
        lines.push("【本章正文】", draft.content.trim(), "");
      }
      lines.push(
        "用 100-200 字概括本章：发生了什么、人物关系或局势有什么变化、埋下或回收了什么伏笔。只输出摘要本身。",
      );
    }
    if (extra.trim()) lines.push(`补充要求：${extra.trim()}`);
    return lines.join("\n");
  }, [
    task, novel, data, draft, chapterMeta,
    includeOutline, includePlotLines, includeEmotion, includeContrast, includeCharacters, includeWorld,
    includeForeshadows, includePrevSummary, targetWords, extra, fragment,
    prevChapterEnding, onlyRelevantCharacters,
  ]);

  // ---- 直接生成（流式） ----
  const queryClient = useQueryClient();
  const settingsQuery = useQuery({
    queryKey: ["aiSettings"],
    queryFn: () => api.getAiSettings({}),
  });
  const settings = settingsQuery.data;
  const templatesQuery = useQuery({
    queryKey: ["promptTemplates"],
    queryFn: () => api.listPromptTemplates({}),
  });
  const [selectedTemplateIds, setSelectedTemplateIds] = useState<number[]>(() => {
    try {
      const raw = localStorage.getItem("ai-template-ids");
      return raw ? (JSON.parse(raw) as number[]) : [];
    } catch {
      return [];
    }
  });
  const toggleTemplate = (id: number) => {
    setSelectedTemplateIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        localStorage.setItem("ai-template-ids", JSON.stringify(next));
      } catch {
        // 忽略本地存储失败
      }
      return next;
    });
  };
  interface GenResult {
    text: string;
    task: string;
    model: string;
    promptTokens: number | null;
    completionTokens: number | null;
    elapsedMs: number;
    reasoning: string;
  }
  const [result, setResult] = useState<GenResult | null>(null);
  const [jobId, setJobId] = useState<number | null>(null);
  const [genTask, setGenTask] = useState("");
  const [genError, setGenError] = useState("");
  const [confirmApply, setConfirmApply] = useState("");
  const [applying, setApplying] = useState(false);
  const jobQuery = useQuery({
    queryKey: ["aiJob", jobId],
    queryFn: () => api.getAiJob({ id: jobId as number }),
    enabled: jobId !== null,
    refetchInterval: (q) => (q.state.data?.status === "running" ? 700 : false),
  });
  const job = jobQuery.data;
  const generating = jobId !== null && (!job || job.status === "running");
  useEffect(() => {
    if (!job || job.status === "running") return;
    if (job.status === "done" || job.status === "cancelled") {
      setResult({
        text: job.result || job.partial,
        task: genTask,
        model: job.model,
        promptTokens: job.promptTokens,
        completionTokens: job.completionTokens,
        elapsedMs: job.elapsedMs,
        reasoning: job.reasoning,
      });
      if (job.status === "cancelled") onNotice("已停止生成，已生成的部分保留在结果里。");
      void queryClient.invalidateQueries({ queryKey: ["aiRuns"] });
      void queryClient.invalidateQueries({ queryKey: ["aiUsage"] });
    } else if (job.status === "error") {
      setGenError(job.error || "生成失败");
      if (job.partial) {
        setResult({
          text: job.partial,
          task: genTask,
          model: job.model,
          promptTokens: job.promptTokens,
          completionTokens: job.completionTokens,
          elapsedMs: job.elapsedMs,
          reasoning: job.reasoning,
        });
      }
    }
    setJobId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.status]);

  const templateMessages = () =>
    (templatesQuery.data?.templates ?? [])
      .filter((t) => selectedTemplateIds.includes(t.id))
      .map((t) => ({ role: "system" as const, content: t.content }));

  const startGenerate = async () => {
    setGenError("");
    setConfirmApply("");
    if (!settings?.configured) {
      onNotice("还没配 AI：点右上角「AI 设置」填 OpenAI 协议地址、Key 和模型，填好就能在这里直接生成。");
      props.onOpenSettings();
      return;
    }
    if (task === "自定义任务" && !extra.trim()) {
      setGenError("自定义任务要先在「补充要求」里写清你要 AI 做的事。");
      return;
    }
    try {
      const preset = presetFor(settings, task);
      const { jobId: id } = await api.startAiJob({
        task,
        novelId: novel.id,
        chapterId: chapterMeta?.id ?? null,
        profileId: preset.profileId,
        model: preset.model,
        temperature: preset.temperature,
        messages: [...templateMessages(), { role: "user", content: prompt }],
      });
      setGenTask(task);
      setJobId(id);
    } catch (e) {
      setGenError(e instanceof Error ? e.message : "启动生成失败");
    }
  };

  const applyResult = async (mode: string) => {
    if (!result) return;
    const text = result.text.trim();
    if (!text) return;
    const needsConfirm =
      (mode === "replaceContent" && (draft?.content.trim() ?? "")) ||
      (mode === "outline" && novel.outline.trim()) ||
      (mode === "volumeOutline" && novel.volumeOutline.trim()) ||
      (mode === "chapterOutline" && (draft?.outline.trim() ?? ""));
    if (needsConfirm && confirmApply !== mode) {
      setConfirmApply(mode);
      onNotice("这会覆盖已有内容（章节正文/细纲覆盖前会自动存历史版本），再点一次确认写入。");
      return;
    }
    setConfirmApply("");
    setApplying(true);
    try {
      if (mode === "appendContent") {
        if (!draft) throw new Error("先选一章再写入正文");
        props.onEditDraft({
          content: draft.content.trim()
            ? `${draft.content.replace(/\s+$/, "")}\n\n${text}`
            : text,
          status: draft.status === "未写" ? "草稿" : draft.status,
        });
        onNotice("已追加到本章正文，自动保存中。");
      } else if (mode === "replaceContent") {
        if (!draft) throw new Error("先选一章再写入正文");
        await api.snapshotChapter({ chapterId: draft.id, source: `AI${result.task}改稿前` });
        props.onEditDraft({
          content: text,
          status: draft.status === "未写" ? "草稿" : draft.status,
        });
        onNotice("已替换本章正文，旧版已存入历史版本。");
      } else if (mode === "replaceEnding") {
        if (!draft) throw new Error("先选一章再写入正文");
        await api.snapshotChapter({ chapterId: draft.id, source: "AI换结尾钩子前" });
        const blocks = draft.content.replace(/\s+$/, "").split(/\n{2,}/);
        blocks[blocks.length - 1] = text;
        props.onEditDraft({ content: blocks.join("\n\n") });
        onNotice("已换上新结尾钩子，旧版已存入历史版本。");
      } else if (mode === "outline" || mode === "volumeOutline") {
        await api.updateNovel({
          id: novel.id,
          title: novel.title,
          genre: novel.genre,
          status: novel.status,
          synopsis: novel.synopsis,
          outline: mode === "outline" ? text.slice(0, 100000) : novel.outline,
          volumeOutline:
            mode === "volumeOutline" ? text.slice(0, 60000) : novel.volumeOutline,
          styleNotes: novel.styleNotes,
        });
        props.invalidate();
        onNotice(mode === "outline" ? "已写入完整大纲。" : "已写入卷纲。");
      } else if (mode === "chapterOutline") {
        if (!chapterMeta) throw new Error("先选一章再写入细纲");
        if (draft && draft.id === chapterMeta.id) {
          await api.snapshotChapter({ chapterId: draft.id, source: "AI细纲写入前" });
          props.onEditDraft({ outline: text.slice(0, 20000) });
        } else {
          await api.updateChapterOutline({
            id: chapterMeta.id,
            outline: text.slice(0, 20000),
          });
          props.invalidate();
        }
        onNotice("已写入本章细纲。");
      } else if (mode === "summary") {
        if (!draft) throw new Error("先选一章再写入摘要");
        props.onEditDraft({ summary: text.slice(0, 5000) });
        onNotice("已写入本章摘要。");
      } else if (mode === "material") {
        await api.saveMaterial({
          novelId: novel.id,
          kind: "其他",
          title: `AI·${result.task}·${new Date().toLocaleString("zh-CN", { hour12: false })}`.slice(0, 100),
          content: text.slice(0, 20000),
        });
        props.invalidate();
        onNotice("已存为素材，在「素材」页查看。");
      } else if (mode === "emotionTable") {
        const assignments: Array<{
          chapterId: number;
          phase: "抑" | "蓄" | "扬" | "爽" | "余波" | "平";
          value: number | null;
        }> = [];
        for (const line of text.split("\n")) {
          const m = line.match(/第\s*(\d+)\s*章[^抑蓄扬爽余平]*(抑|蓄|扬|爽|余波|平)\s*([+-]?\d+)?/);
          if (!m) continue;
          const chapter = data.chapters[Number(m[1]) - 1];
          if (!chapter) continue;
          assignments.push({
            chapterId: chapter.id,
            phase: m[2] as (typeof assignments)[number]["phase"],
            value: m[3] ? Math.max(-5, Math.min(5, Number(m[3]))) : null,
          });
        }
        if (!assignments.length) {
          throw new Error("没解析出逐章情绪表（需要「第N章 阶段 抑扬值」格式的行），可先存为素材手动录入。");
        }
        const { updated } = await api.setChapterEmotionsBatch({
          novelId: novel.id,
          assignments,
        });
        props.invalidate();
        onNotice(`已把 ${updated} 章情绪写入「情绪」页。`);
      } else if (mode === "contrastNodes") {
        const group = data.contrastGroups[0];
        if (!group) throw new Error("还没有对照组，先在「对照」页建一组（或从选题建书自动带入），再写入节点。");
        const kinds = ["各自成长", "正面交锋", "反派压制", "主角反超", "反派反扑", "镜像事件", "终局对决"] as const;
        const milestones: Array<{
          chapterNum: number;
          title: string;
          eventKind: (typeof kinds)[number];
          leftGrowth: string;
          rightGrowth: string;
          leftPower: number | null;
          rightPower: number | null;
          note: string;
        }> = [];
        for (const line of text.split("\n")) {
          const m = line.match(/第\s*(\d+)\s*章\s*《?([^》\[【\n]{1,40})》?\s*\[?(各自成长|正面交锋|反派压制|主角反超|反派反扑|镜像事件|终局对决)?\]?[^0-9]*(\d{1,3})\s*[:：]\s*(\d{1,3})(.*)$/);
          if (!m) continue;
          const rest = (m[6] ?? "").replace(/^[\s·\-—:：]+/, "");
          const [left = "", right = ""] = rest.split(/\s*\/\s*/);
          milestones.push({
            chapterNum: Number(m[1]),
            title: (m[2] ?? "成长节点").trim().slice(0, 100),
            eventKind: (m[3] as (typeof kinds)[number]) ?? "各自成长",
            leftGrowth: left.slice(0, 5000),
            rightGrowth: right.slice(0, 5000),
            leftPower: Math.min(100, Number(m[4])),
            rightPower: Math.min(100, Number(m[5])),
            note: "",
          });
        }
        if (!milestones.length) {
          throw new Error("没解析出成长节点（需要「第N章 节点名 [事件] 实力 a:b 主角成长 / 反派成长」格式），可先存为素材手动录入。");
        }
        const { created } = await api.setContrastMilestonesBatch({
          novelId: novel.id,
          groupId: group.id,
          replace: false,
          milestones,
        });
        props.invalidate();
        onNotice(`已把 ${created} 个成长节点写入对照组《${group.title}》。`);
      } else if (mode === "allOutlines") {
        const parts = text.split(/(?=第\s*\d+\s*章)/);
        let written = 0;
        for (const part of parts) {
          const m = part.match(/^第\s*(\d+)\s*章[^\n]*\n?([\s\S]*)$/);
          if (!m) continue;
          const chapter = data.chapters[Number(m[1]) - 1];
          if (!chapter) continue;
          await api.updateChapterOutline({
            id: chapter.id,
            outline: part.trim().slice(0, 20000),
          });
          written += 1;
        }
        if (!written) throw new Error("没解析出逐章细纲（需要以「第N章」开头的段落），可先存为素材。");
        props.invalidate();
        onNotice(`已写入 ${written} 章细纲。`);
      }
    } catch (e) {
      onNotice(e instanceof Error ? e.message : "写入失败");
    } finally {
      setApplying(false);
    }
  };

  const applyButtons: Array<{ mode: string; label: string }> = (() => {
    if (!result) return [];
    const t = result.task;
    const buttons: Array<{ mode: string; label: string }> = [];
    if (["生成本章", "续写本章", "扩写片段", "压缩片段", "润色片段", "去AI味", "自定义任务", "自由对话"].includes(t)) {
      buttons.push({ mode: "appendContent", label: "追加到本章正文" });
      buttons.push({ mode: "replaceContent", label: "替换本章正文" });
    }
    if (t === "换结尾钩子") buttons.push({ mode: "replaceEnding", label: "替换本章结尾" });
    if (t === "生成完整大纲" || t === "骨架一页纸")
      buttons.push({ mode: "outline", label: "写入完整大纲" });
    if (t === "生成卷纲") buttons.push({ mode: "volumeOutline", label: "写入卷纲" });
    if (t === "生成本章细纲") buttons.push({ mode: "chapterOutline", label: "写入本章细纲" });
    if (t === "生成本章摘要") buttons.push({ mode: "summary", label: "写入本章摘要" });
    if (t === "规划情绪曲线") buttons.push({ mode: "emotionTable", label: "解析情绪表并写入" });
    if (t === "规划对照组") buttons.push({ mode: "contrastNodes", label: "解析成长节点并写入" });
    if (t === "生成全书每章细纲") buttons.push({ mode: "allOutlines", label: "解析逐章细纲并写入" });
    buttons.push({ mode: "material", label: "存为素材" });
    return buttons;
  })();

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      const el = promptRef.current;
      if (el) {
        el.focus();
        el.select();
        const ok = document.execCommand("copy");
        if (ok) {
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
          return;
        }
      }
      onNotice("复制失败，提示词已全选，可手动复制。");
    }
  };

  const toggle = (
    label: string,
    value: boolean,
    set: (v: boolean) => void,
  ) => (
    <label className="flex cursor-pointer items-center gap-1.5 text-sm">
      <input
        type="checkbox"
        aria-label={`拼入${label}`}
        className="h-4 w-4 accent-[var(--accent)]"
        checked={value}
        onChange={(e) => set(e.target.checked)}
      />
      {label}
    </label>
  );

  return (
    <section aria-label="AI 上下文组装器" className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <p className="text-sm text-[var(--dim)]">
        自动拼入完整大纲、剧情线（隐藏线带不提前揭露提醒）、情绪规划（先抑后扬）、对照组（主角↔反派双线成长）、本章细纲、人物、世界观、到期伏笔、上一章结尾与前文摘要；配好 AI 后直接在这里生成、预览、确认写入，没配 AI 也可复制提示词到外部用。
        {chapterMeta
          ? `当前章节：《${draft?.title || chapterMeta.title}》`
          : "先批量建章并填细纲，组装会带上本章细纲。"}
      </p>
      {(novel.outlineWordCount === 0 ||
        novel.mainLineCount === 0 ||
        (novel.chapterCount > 0 && novel.emotionPlannedCount === 0) ||
        novel.contrastGroupCount === 0 ||
        (chapterMeta && !(draft?.outline ?? chapterMeta.outline).trim())) && (
        <p className="mt-2 rounded-[var(--radius)] bg-[var(--surface-alt)] px-3 py-2 text-sm" style={{ color: "var(--vermillion)" }}>
          {novel.outlineWordCount === 0 && "完整大纲还没填，"}
          {novel.mainLineCount === 0 && "剧情线缺主线，"}
          {novel.chapterCount > 0 &&
            novel.emotionPlannedCount === 0 &&
            "情绪还没规划（先抑后扬），"}
          {novel.contrastGroupCount === 0 && "对照组还没定（主角需要反派对照），"}
          {chapterMeta &&
            !(draft?.outline ?? chapterMeta.outline).trim() &&
            "本章细纲还没填，"}
          建议先用下面的「生成完整大纲 / 规划剧情线 / 规划情绪曲线 / 规划对照组 / 生成本章细纲」任务补齐，再续写正文。
        </p>
      )}
      <div className="mt-3 grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="prompt-task" className={labelCls}>任务</label>
          <select id="prompt-task" className={inputCls} value={task}
            onChange={(e) => setTask(e.target.value as PromptTask)}>
            {PROMPT_TASKS.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="prompt-words" className={labelCls}>目标字数（续写/扩写）</label>
          <input id="prompt-words" className={inputCls} inputMode="numeric" value={targetWords}
            onChange={(e) => setTargetWords(e.target.value.replace(/[^\d]/g, ""))}
            placeholder="2000" />
        </div>
      </div>
      <fieldset className="mt-3">
        <legend className="text-xs font-medium text-[var(--dim)]">拼入内容</legend>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-2">
          {toggle("完整大纲/卷纲", includeOutline, setIncludeOutline)}
          {toggle("剧情线", includePlotLines, setIncludePlotLines)}
          {toggle("情绪规划", includeEmotion, setIncludeEmotion)}
          {toggle("对照组", includeContrast, setIncludeContrast)}
          {toggle("人物", includeCharacters, setIncludeCharacters)}
          {toggle("世界观", includeWorld, setIncludeWorld)}
          {toggle("未回收伏笔", includeForeshadows, setIncludeForeshadows)}
          {toggle("前文摘要", includePrevSummary, setIncludePrevSummary)}
          {toggle("仅相关人物", onlyRelevantCharacters, setOnlyRelevantCharacters)}
        </div>
      </fieldset>
      {(task === "扩写片段" || task === "润色片段" || task === "压缩片段" || task === "去AI味") && (
        <div className="mt-3">
          <label htmlFor="prompt-fragment" className={labelCls}>待处理片段</label>
          <textarea id="prompt-fragment" className={inputCls} rows={5} value={fragment}
            onChange={(e) => setFragment(e.target.value)}
            placeholder="粘贴要扩写/润色的文字…" />
          {draft?.content.trim() && (
            <button type="button" className="mt-1 text-xs text-[var(--accent)] underline"
              onClick={() => setFragment(draft.content)}>
              填入本章正文
            </button>
          )}
        </div>
      )}
      <div className="mt-3">
        <label htmlFor="prompt-extra" className={labelCls}>补充要求（可选）</label>
        <input id="prompt-extra" className={inputCls} value={extra}
          onChange={(e) => setExtra(e.target.value)}
          placeholder="例如：这一章多写对话，结尾卡在敲门声" />
      </div>
      <div className="mt-3">
        <label htmlFor="prompt-output" className={labelCls}>
          组装好的提示词（{countWords(prompt).toLocaleString()} 字）
        </label>
        <textarea id="prompt-output" {...FIELDS.startAiJob.messages.content} ref={promptRef} readOnly
          className={`${inputCls} font-mono text-xs leading-relaxed`} rows={14} value={prompt} />
      </div>
      <div className="mt-3">
        <p className={labelCls}>
          提示词模板（生成时作为系统提示词拼入，可多选；在「AI 设置 → 模板库」里改）
        </p>
        <div className="flex flex-wrap gap-1.5">
          {(templatesQuery.data?.templates ?? []).map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={selectedTemplateIds.includes(t.id)}
              title={t.content}
              onClick={() => toggleTemplate(t.id)}
              className={`rounded-full border px-2.5 py-1 text-xs ${
                selectedTemplateIds.includes(t.id)
                  ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                  : "border-[var(--border)] text-[var(--dim)]"
              }`}
            >
              {t.name}
            </button>
          ))}
          {templatesQuery.isPending && <span className="text-xs text-[var(--dim)]">加载模板…</span>}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={`${primaryBtnCls} flex-1`}
          disabled={generating}
          onClick={() => void startGenerate()}
        >
          {generating
            ? `生成中…已出 ${countWords(job?.partial ?? "").toLocaleString()} 字`
            : settings?.configured
              ? `直接生成（${presetFor(settings, task).model || settings.model}）`
              : "直接生成（先配 AI）"}
        </button>
        {generating && jobId !== null && (
          <button
            type="button"
            className={btnCls}
            onClick={() => void api.cancelAiJob({ id: jobId })}
          >
            停止
          </button>
        )}
        <button type="button" className={btnCls} onClick={() => void copyPrompt()}>
          {copied ? "已复制" : "复制提示词"}
        </button>
      </div>
      <p className="mt-1 text-xs text-[var(--dim)]">
        提示词约 {countWords(prompt).toLocaleString()} 字 · 预估 {estimateTokens(prompt).toLocaleString()} tokens
        {settings?.configured
          ? ` · 配置档 ${settings.profiles.find((p) => p.isDefault)?.name ?? "默认"}`
          : " · 还没配 AI，生成前先点右上角「AI 设置」填地址、Key、模型；没配也能复制提示词到外部 AI 用"}
      </p>
      {genError && (
        <p role="alert" className="mt-2 rounded-[var(--radius)] bg-[var(--surface-alt)] px-3 py-2 text-sm" style={{ color: "var(--vermillion)" }}>
          {genError}
        </p>
      )}
      {generating && (
        <div className="mt-3">
          <p className={labelCls}>正在生成（{genTask}）…</p>
          <div className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2 text-sm leading-relaxed">
            {job?.partial || "等模型开口…"}
          </div>
        </div>
      )}
      {result && !generating && (
        <div className="mt-3">
          <label htmlFor="ai-result" className={labelCls}>
            生成结果 · {result.task} · {result.model} · {countWords(result.text).toLocaleString()} 字 · {formatElapsed(result.elapsedMs)}
            {result.promptTokens !== null &&
              ` · 用量 输入 ${result.promptTokens.toLocaleString()} / 输出 ${(result.completionTokens ?? 0).toLocaleString()} tokens`}
            （可先改再写入）
          </label>
          <textarea
            id="ai-result"
            {...FIELDS.updateChapter.content}
            className={`${inputCls} leading-relaxed`}
            rows={12}
            value={result.text}
            onChange={(e) => setResult({ ...result, text: e.target.value })}
          />
          {result.reasoning && (
            <details className="mt-1">
              <summary className="cursor-pointer text-xs text-[var(--dim)]">模型思考过程</summary>
              <p className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap text-xs text-[var(--dim)]">{result.reasoning}</p>
            </details>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {applyButtons.map((b) => (
              <button
                key={b.mode}
                type="button"
                className={b.mode === "material" ? btnCls : primaryBtnCls}
                disabled={applying}
                onClick={() => void applyResult(b.mode)}
              >
                {confirmApply === b.mode ? `确认${b.label}` : b.label}
              </button>
            ))}
            <button
              type="button"
              className={btnCls}
              onClick={() => void copyText(result.text).then((ok) => onNotice(ok ? "结果已复制。" : "复制失败，请手动选中复制。"))}
            >
              复制结果
            </button>
            <button type="button" className={btnCls} disabled={generating} onClick={() => void startGenerate()}>
              重新生成
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

// ---------- 流水线 / 队列 / 审稿 / 对话 / 记录 / 版本 ----------

type AiMode = "任务生成" | "流水线" | "批量队列" | "审稿" | "自由对话" | "生成记录";

export function AiPanel(props: AiPanelProps) {
  const [mode, setMode] = useState<AiMode>("任务生成");
  const [innerRequest, setInnerRequest] = useState<{
    task: string;
    fragment: string;
    nonce: number;
  } | null>(null);
  const [queueKind, setQueueKind] = useState<"细纲" | "正文">("细纲");
  useEffect(() => {
    if (props.externalRequest) setMode("任务生成");
  }, [props.externalRequest?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  const goTask = (task: string) => {
    setInnerRequest({ task, fragment: "", nonce: Date.now() });
    setMode("任务生成");
  };
  return (
    <div className="space-y-3">
      <div role="tablist" aria-label="AI 模式" className="flex flex-wrap gap-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-1">
        {(["任务生成", "流水线", "批量队列", "审稿", "自由对话", "生成记录"] as AiMode[]).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => setMode(m)}
            className={`flex-1 whitespace-nowrap rounded-[calc(var(--radius)-4px)] px-2 py-1.5 text-sm ${
              mode === m
                ? "bg-[var(--accent)] font-medium text-[var(--on-accent)]"
                : "text-[var(--dim)] hover:bg-[var(--surface-alt)]"
            }`}
          >
            {m}
          </button>
        ))}
      </div>
      {mode === "任务生成" && (
        <PromptAssembler
          {...props}
          externalRequest={innerRequest ?? props.externalRequest}
        />
      )}
      {mode === "流水线" && (
        <PipelinePanel
          {...props}
          goTask={goTask}
          goQueue={(kind) => {
            setQueueKind(kind);
            setMode("批量队列");
          }}
          goReview={() => setMode("审稿")}
        />
      )}
      {mode === "批量队列" && <QueuePanel {...props} initialKind={queueKind} />}
      {mode === "审稿" && <ReviewPanel {...props} />}
      {mode === "自由对话" && <ChatPanel {...props} />}
      {mode === "生成记录" && <HistoryPanel {...props} />}
    </div>
  );
}

function PipelinePanel(
  props: AiPanelProps & {
    goTask: (task: string) => void;
    goQueue: (kind: "细纲" | "正文") => void;
    goReview: () => void;
  },
) {
  const { novel, data } = props;
  const chapters = data.chapters;
  const outlined = chapters.filter((c) => c.outline.trim()).length;
  const written = chapters.filter((c) => c.wordCount > 0).length;
  const emotionPlanned = chapters.filter((c) => c.emotionPhase !== "未规划").length;
  const draftCount = chapters.filter((c) => c.status === "草稿").length;
  const steps: Array<{
    name: string;
    status: string;
    done: boolean;
    action: () => void;
    actionLabel: string;
  }> = [
    {
      name: "选题",
      status: "在选题库生成/打分/收藏，选中一键建书",
      done: true,
      action: () => props.onOpenTab("选题库"),
      actionLabel: "去选题库",
    },
    {
      name: "骨架一页纸",
      status: novel.outline.trim() ? "大纲已有内容，可重跑压缩成一页纸" : "还没定骨架，先一页纸再扩纲",
      done: Boolean(novel.outline.trim()),
      action: () => props.goTask("骨架一页纸"),
      actionLabel: "AI 生成",
    },
    {
      name: "完整大纲",
      status: novel.outlineWordCount > 0 ? `${novel.outlineWordCount.toLocaleString()} 字` : "未填",
      done: novel.outlineWordCount > 0,
      action: () => props.goTask("生成完整大纲"),
      actionLabel: "AI 生成",
    },
    {
      name: "卷纲",
      status: novel.volumeOutline.trim() ? `${countWords(novel.volumeOutline).toLocaleString()} 字` : "未填",
      done: Boolean(novel.volumeOutline.trim()),
      action: () => props.goTask("生成卷纲"),
      actionLabel: "AI 生成",
    },
    {
      name: "剧情线 / 情绪曲线 / 对照组",
      status: `主线 ${novel.mainLineCount} · 支线 ${novel.sideLineCount} · 隐藏线 ${novel.hiddenLineCount}；情绪 ${emotionPlanned}/${chapters.length} 章；对照组 ${novel.contrastGroupCount} 组 ${novel.contrastMilestoneCount} 节点`,
      done: novel.mainLineCount > 0 && novel.contrastGroupCount > 0,
      action: () => props.goTask("规划剧情线"),
      actionLabel: "AI 规划",
    },
    {
      name: "章节细纲（批量）",
      status: chapters.length ? `细纲 ${outlined}/${chapters.length} 章` : "还没建章，先在左侧批量建章",
      done: chapters.length > 0 && outlined >= chapters.length,
      action: () => props.goQueue("细纲"),
      actionLabel: "批量生成",
    },
    {
      name: "正文批次",
      status: chapters.length ? `已写 ${written}/${chapters.length} 章 · ${novel.totalWords.toLocaleString()} 字` : "还没建章",
      done: chapters.length > 0 && written >= chapters.length,
      action: () => props.goQueue("正文"),
      actionLabel: "批量生成",
    },
    {
      name: "审稿",
      status: draftCount ? `${draftCount} 章草稿待审` : "按清单审本章 / 全书一致性检查",
      done: draftCount === 0 && written > 0,
      action: props.goReview,
      actionLabel: "去审稿",
    },
    {
      name: "改稿",
      status: "去AI味 / 润色 / 压缩 / 换结尾钩子，改前自动存版本",
      done: false,
      action: () => props.goTask("去AI味"),
      actionLabel: "AI 改稿",
    },
  ];
  return (
    <section aria-label="创作流水线" className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <p className="text-sm text-[var(--dim)]">
        一条龙：选题 → 骨架一页纸 → 完整大纲 → 卷纲 → 剧情线/情绪/对照 → 细纲批量 → 正文批次 → 审稿 → 改稿。每步生成后先预览、确认才写入；可跳步、可重跑单步。
      </p>
      <ol className="mt-3 space-y-2">
        {steps.map((step, i) => (
          <li key={step.name} className="flex items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] px-3 py-2">
            <span
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold"
              style={{
                background: step.done ? "var(--accent)" : "var(--surface-alt)",
                color: step.done ? "var(--on-accent)" : "var(--dim)",
              }}
            >
              {step.done ? "✓" : i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{step.name}</p>
              <p className="truncate text-xs text-[var(--dim)]">{step.status}</p>
            </div>
            <button type="button" className={`${btnCls} shrink-0`} onClick={step.action}>
              {step.actionLabel}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

interface QueueItem {
  id: string;
  chapterId: number;
  chapterNum: number;
  title: string;
  kind: "细纲" | "正文";
  status: "pending" | "running" | "done" | "failed" | "written";
  result: string;
  error: string;
}

function queuePrompt(props: AiPanelProps, item: QueueItem): string {
  const { novel, data } = props;
  const chapter = data.chapters.find((c) => c.id === item.chapterId);
  const idx = data.chapters.findIndex((c) => c.id === item.chapterId);
  const prev = data.chapters
    .slice(0, idx)
    .filter((c) => c.summary.trim() || c.outline.trim())
    .slice(-3)
    .map((c) => `- 《${c.title}》：${c.summary.trim() || c.outline.trim()}`)
    .join("\n");
  const lines = [
    `你是一位长篇小说写作助手，严格依据设定完成任务，不改人物关系与世界观规则，隐藏线真相不要提前揭晓。`,
    `【小说】《${novel.title}》${novel.genre ? `（${novel.genre}）` : ""}`,
    novel.outline ? `【完整大纲】\n${novel.outline.slice(0, 12000)}` : "",
    data.plotLines.length
      ? `【剧情线】\n${data.plotLines.map((p) => `- ${p.kind}《${p.title}》：${p.goal}`).join("\n")}`
      : "",
    data.emotionArcs.length
      ? `【情绪弧·先抑后扬】\n${data.emotionArcs.map((a) => `- 《${a.title}》抑：${a.suppress} 蓄：${a.turning} 扬：${a.payoff}`).join("\n")}`
      : "",
    data.contrastGroups.length
      ? `【对照组】\n${data.contrastGroups.map((g) => `- 《${g.title}》${g.leftName}↔${g.rightName} 镜像：${g.mirror} 分叉：${g.divergence}`).join("\n")}`
      : "",
    data.characters.length
      ? `【人物】\n${data.characters.map((c) => `- ${c.name}（${c.role}）：${c.profile}`).join("\n")}`
      : "",
    novel.styleNotes ? `【文风要求】\n${novel.styleNotes}` : "",
    prev ? `【前文摘要】\n${prev}` : "",
    `【当前章节】第${item.chapterNum}章《${item.title}》`,
    chapter && chapter.emotionPhase !== "未规划"
      ? `【本章情绪】${emotionLabel(chapter.emotionPhase, chapter.emotionValue)}：${EMOTION_PHASE_HINTS[chapter.emotionPhase] ?? ""}${chapter.emotionNote ? `备注：${chapter.emotionNote}` : ""}`
      : "",
    chapter?.outline.trim() ? `【本章细纲】\n${chapter.outline.trim()}` : "",
    item.kind === "细纲"
      ? "【任务】为本章生成细纲：本章目标、开场钩子、2-3 个场景推进、冲突升级、人物变化、本章情绪节拍、对照节点、伏笔埋设/回收、结尾钩子。用条目列出，不要写正文。"
      : "【任务】按本章细纲写完整章正文，约 2000 字：开场钩子、情绪节拍落地、收益当场消费成可见爽点、结尾卡钩子。只输出正文，不要解释。",
  ];
  return lines.filter(Boolean).join("\n\n");
}

function QueuePanel(props: AiPanelProps & { initialKind: "细纲" | "正文" }) {
  const { novel, data, onNotice } = props;
  const storageKey = `ai-queue-${novel.id}`;
  const [items, setItems] = useState<QueueItem[]>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as QueueItem[];
      return parsed.map((i) => (i.status === "running" ? { ...i, status: "pending" as const } : i));
    } catch {
      return [];
    }
  });
  const [kind, setKind] = useState<"细纲" | "正文">(props.initialKind);
  const [fromNum, setFromNum] = useState("1");
  const [toNum, setToNum] = useState(String(Math.max(1, data.chapters.length)));
  const [skipExisting, setSkipExisting] = useState(true);
  const [running, setRunning] = useState(false);
  const controlRef = useRef<{ paused: boolean; cancelled: boolean }>({ paused: false, cancelled: false });
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const settingsQuery = useQuery({ queryKey: ["aiSettings"], queryFn: () => api.getAiSettings({}) });

  const persist = (next: QueueItem[]) => {
    // 同步更新 ref：队列循环在两次渲染之间连续改状态时不能互相覆盖。
    itemsRef.current = next;
    setItems(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // 结果太长存不下时仅内存保留
    }
  };
  const updateItem = (id: string, patch: Partial<QueueItem>) => {
    persist(itemsRef.current.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  };

  const buildQueue = () => {
    const from = Math.max(1, Number(fromNum) || 1);
    const to = Math.min(data.chapters.length, Number(toNum) || data.chapters.length);
    const next: QueueItem[] = [];
    data.chapters.forEach((c, i) => {
      const num = i + 1;
      if (num < from || num > to) return;
      if (skipExisting && kind === "细纲" && c.outline.trim()) return;
      if (skipExisting && kind === "正文" && c.wordCount > 0) return;
      next.push({
        id: `${c.id}-${kind}-${Date.now()}-${num}`,
        chapterId: c.id,
        chapterNum: num,
        title: c.title,
        kind,
        status: "pending",
        result: "",
        error: "",
      });
    });
    if (!next.length) {
      onNotice("这个范围内没有要生成的章节（可能都已有内容且勾了跳过）。");
      return;
    }
    persist([...items.filter((i) => i.status !== "written"), ...next]);
    onNotice(`已排队 ${next.length} 章${kind}，预计 ${next.length} 次 AI 调用。点「开始执行」逐章生成，结果先预览、确认才写入。`);
  };

  const runQueue = async () => {
    if (running) return;
    if (!settingsQuery.data?.configured) {
      onNotice("还没配 AI，先点右上角「AI 设置」填地址、Key、模型。");
      props.onOpenSettings();
      return;
    }
    controlRef.current = { paused: false, cancelled: false };
    setRunning(true);
    try {
      for (;;) {
        if (controlRef.current.cancelled || controlRef.current.paused) break;
        const item = itemsRef.current.find((i) => i.status === "pending");
        if (!item) break;
        updateItem(item.id, { status: "running", error: "" });
        try {
          const preset = presetFor(settingsQuery.data, item.kind === "细纲" ? "生成本章细纲" : "生成本章");
          const res = await api.aiComplete({
            task: item.kind === "细纲" ? "批量细纲" : "批量正文",
            novelId: novel.id,
            chapterId: item.chapterId,
            profileId: preset.profileId,
            model: preset.model,
            temperature: preset.temperature,
            messages: [{ role: "user", content: queuePrompt(props, item) }],
          });
          updateItem(item.id, { status: "done", result: res.content });
        } catch (e) {
          updateItem(item.id, {
            status: "failed",
            error: e instanceof Error ? e.message : "生成失败",
          });
        }
      }
    } finally {
      setRunning(false);
    }
  };

  const writeItem = async (item: QueueItem) => {
    try {
      if (item.kind === "细纲") {
        await api.updateChapterOutline({ id: item.chapterId, outline: item.result.slice(0, 20000) });
      } else {
        const meta = data.chapters.find((c) => c.id === item.chapterId);
        if (!meta) throw new Error("章节不存在");
        await api.snapshotChapter({ chapterId: item.chapterId, source: "AI批量正文写入前" });
        await api.updateChapter({
          id: item.chapterId,
          title: meta.title,
          status: meta.status === "未写" ? "草稿" : meta.status,
          outline: meta.outline,
          summary: meta.summary,
          content: item.result.slice(0, 300000),
        });
      }
      updateItem(item.id, { status: "written" });
      props.invalidate();
      onNotice(`第${item.chapterNum}章${item.kind}已写入。`);
    } catch (e) {
      onNotice(e instanceof Error ? e.message : "写入失败");
    }
  };

  const pendingCount = items.filter((i) => i.status === "pending").length;
  const doneCount = items.filter((i) => i.status === "done").length;
  return (
    <section aria-label="批量生成队列" className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <p className="text-sm text-[var(--dim)]">
        批量生成细纲/正文排队逐章执行：可暂停、取消、失败单章重试，刷新页面后队列保留可续跑；结果先预览，确认才写入，不覆盖已确认内容。
      </p>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="queue-kind" className={labelCls}>生成类型</label>
          <select id="queue-kind" className={inputCls} value={kind} onChange={(e) => setKind(e.target.value as "细纲" | "正文")}>
            <option value="细纲">章节细纲</option>
            <option value="正文">章节正文</option>
          </select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="queue-from" className={labelCls}>起始章</label>
            <input id="queue-from" aria-label="起始章" className={inputCls} inputMode="numeric" value={fromNum} onChange={(e) => setFromNum(e.target.value.replace(/[^\d]/g, ""))} />
          </div>
          <div>
            <label htmlFor="queue-to" className={labelCls}>结束章</label>
            <input id="queue-to" aria-label="结束章" className={inputCls} inputMode="numeric" value={toNum} onChange={(e) => setToNum(e.target.value.replace(/[^\d]/g, ""))} />
          </div>
        </div>
      </div>
      <label className="mt-2 flex cursor-pointer items-center gap-1.5 text-sm">
        <input type="checkbox" aria-label="跳过已有内容" className="h-4 w-4 accent-[var(--accent)]" checked={skipExisting} onChange={(e) => setSkipExisting(e.target.checked)} />
        跳过已有{kind}的章节（不覆盖）
      </label>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={btnCls} onClick={buildQueue}>加入队列</button>
        <button type="button" className={primaryBtnCls} disabled={running || pendingCount === 0} onClick={() => void runQueue()}>
          {running ? "执行中…" : `开始执行（预计 ${pendingCount} 次调用）`}
        </button>
        {running && (
          <>
            <button type="button" className={btnCls} onClick={() => { controlRef.current.paused = true; onNotice("当前章生成完后暂停，可随时继续。"); }}>暂停</button>
            <button type="button" className={btnCls} onClick={() => { controlRef.current.cancelled = true; onNotice("当前章生成完后取消剩余队列。"); }}>取消剩余</button>
          </>
        )}
        {doneCount > 0 && (
          <button
            type="button"
            className={btnCls}
            onClick={() => void (async () => {
              for (const item of itemsRef.current.filter((i) => i.status === "done")) {
                await writeItem(item);
              }
            })()}
          >
            全部确认写入（{doneCount}）
          </button>
        )}
        {items.length > 0 && !running && (
          <button type="button" className={btnCls} onClick={() => persist([])}>清空队列</button>
        )}
      </div>
      {items.length > 0 && (
        <p className="mt-2 text-xs text-[var(--dim)]">
          进度：已写入 {items.filter((i) => i.status === "written").length} · 待确认 {doneCount} · 排队 {pendingCount} · 失败 {items.filter((i) => i.status === "failed").length} / 共 {items.length}
        </p>
      )}
      <ul className="mt-3 space-y-2">
        {items.map((item) => (
          <li key={item.id} className="rounded-[var(--radius)] border border-[var(--border)] px-3 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">第{item.chapterNum}章《{item.title}》· {item.kind}</span>
              <span className={chipCls}>
                {item.status === "pending" && "排队中"}
                {item.status === "running" && "生成中…"}
                {item.status === "done" && `待确认 · ${countWords(item.result).toLocaleString()} 字`}
                {item.status === "failed" && "失败"}
                {item.status === "written" && "已写入 ✓"}
              </span>
              <span className="ml-auto flex gap-1.5">
                {item.status === "done" && (
                  <button type="button" className={primaryBtnCls} onClick={() => void writeItem(item)}>确认写入</button>
                )}
                {item.status === "failed" && (
                  <button type="button" className={btnCls} onClick={() => { updateItem(item.id, { status: "pending", error: "" }); }}>重试</button>
                )}
                {item.status !== "running" && (
                  <button type="button" aria-label={`移除第${item.chapterNum}章队列项`} className={btnCls} onClick={() => persist(items.filter((i) => i.id !== item.id))}>移除</button>
                )}
              </span>
            </div>
            {item.error && <p className="mt-1 text-xs" style={{ color: "var(--vermillion)" }}>{item.error}</p>}
            {item.result && item.status !== "written" && (
              <details className="mt-1">
                <summary className="cursor-pointer text-xs text-[var(--accent)]">预览结果</summary>
                <textarea
                  {...FIELDS.updateChapter.content}
                  aria-label={`第${item.chapterNum}章${item.kind}结果`}
                  className={`${inputCls} mt-1 leading-relaxed`}
                  rows={8}
                  value={item.result}
                  onChange={(e) => updateItem(item.id, { result: e.target.value })}
                />
              </details>
            )}
          </li>
        ))}
      </ul>
      {items.length === 0 && (
        <p className="mt-3 text-sm text-[var(--dim)]">队列是空的。选好类型与章节范围，点「加入队列」。</p>
      )}
    </section>
  );
}

interface ReviewIssue {
  category: string;
  severity: string;
  chapterNum: number;
  quote: string;
  problem: string;
  suggestion: string;
}

function ReviewPanel(props: AiPanelProps) {
  const { novel, data, draft, chapterMeta, onNotice } = props;
  const [issues, setIssues] = useState<ReviewIssue[]>([]);
  const [issueKind, setIssueKind] = useState("");
  const [ignored, setIgnored] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState("");
  const [fixPreview, setFixPreview] = useState<{ issueIndex: number; text: string } | null>(null);
  const [contentError, setContentError] = useState("");
  const settingsQuery = useQuery({ queryKey: ["aiSettings"], queryFn: () => api.getAiSettings({}) });

  const chapters = data.chapters;
  const writtenCount = chapters.filter((c) => c.wordCount > 0).length;
  const suppressStreak = (() => {
    let max = 0;
    let cur = 0;
    for (const c of chapters) {
      if (c.emotionPhase === "抑") {
        cur += 1;
        max = Math.max(max, cur);
      } else cur = 0;
    }
    return max;
  })();
  const overdueForeshadows = data.foreshadows.filter((f) => {
    const n = Number(f.plannedPayoff.match(/\d+/)?.[0] ?? 0);
    return (f.status === "已埋设" || f.status === "推进中") && n > 0 && n < writtenCount;
  });
  const contrastGaps: string[] = [];
  for (const g of data.contrastGroups) {
    const nodes = data.contrastMilestones
      .filter((m) => m.groupId === g.id && m.chapterNum > 0)
      .sort((a, b) => a.chapterNum - b.chapterNum);
    let prevNum = 0;
    for (const node of nodes) {
      if (prevNum && node.chapterNum - prevNum > 30) {
        contrastGaps.push(`《${g.title}》第${prevNum}章到第${node.chapterNum}章之间反派掉线 ${node.chapterNum - prevNum} 章`);
      }
      prevNum = node.chapterNum;
    }
    if (nodes.length === 0) contrastGaps.push(`《${g.title}》还没有成长节点`);
  }
  const localChecks: Array<{ label: string; bad: boolean }> = [
    { label: `主线 ${novel.mainLineCount} 条${novel.mainLineCount === 0 ? "（缺主线）" : ""}`, bad: novel.mainLineCount === 0 },
    { label: `对照组 ${novel.contrastGroupCount} 组 · 节点 ${novel.contrastMilestoneCount} 个`, bad: novel.contrastGroupCount === 0 },
    { label: `细纲覆盖 ${chapters.filter((c) => c.outline.trim()).length}/${chapters.length} 章`, bad: chapters.some((c) => !c.outline.trim()) },
    { label: `情绪规划 ${chapters.filter((c) => c.emotionPhase !== "未规划").length}/${chapters.length} 章 · 最长连抑 ${suppressStreak} 章`, bad: suppressStreak >= 4 },
    { label: `伏笔逾期未回收 ${overdueForeshadows.length} 条${overdueForeshadows.length ? `：${overdueForeshadows.map((f) => f.title).join("、")}` : ""}`, bad: overdueForeshadows.length > 0 },
    ...contrastGaps.map((g) => ({ label: g, bad: true })),
    { label: `待审草稿 ${chapters.filter((c) => c.status === "草稿").length} 章`, bad: false },
  ];

  const runReview = async (kind: "审本章" | "全书一致性") => {
    if (!settingsQuery.data?.configured) {
      onNotice("还没配 AI，先点右上角「AI 设置」填地址、Key、模型。");
      props.onOpenSettings();
      return;
    }
    setBusy(kind);
    setIgnored(new Set());
    setFixPreview(null);
    try {
      const preset = presetFor(settingsQuery.data, "审稿");
      const prompt =
        kind === "审本章"
          ? [
              `【小说】《${novel.title}》`,
              novel.outline ? `【完整大纲】\n${novel.outline.slice(0, 8000)}` : "",
              chapterMeta
                ? `【本章】第${chapters.findIndex((c) => c.id === chapterMeta.id) + 1}章《${draft?.title || chapterMeta.title}》 情绪：${emotionLabel(chapterMeta.emotionPhase, chapterMeta.emotionValue)}`
                : "",
              draft?.outline ? `【本章细纲】\n${draft.outline}` : "",
              data.characters.length
                ? `【人物】${data.characters.map((c) => c.name).join("、")}`
                : "",
              data.foreshadows.length
                ? `【伏笔】\n${data.foreshadows.map((f) => `- ${f.title}（${f.status}，计划回收 ${f.plannedPayoff || "未定"}）`).join("\n")}`
                : "",
              `【本章正文】\n${draft?.content.trim() || "（本章还没有正文）"}`,
            ]
              .filter(Boolean)
              .join("\n\n")
          : [
              `【小说】《${novel.title}》共 ${chapters.length} 章，已写 ${writtenCount} 章`,
              novel.outline ? `【完整大纲】\n${novel.outline.slice(0, 12000)}` : "",
              `【逐章目录与摘要】\n${chapters.map((c, i) => `- 第${i + 1}章《${c.title}》（${c.status}，情绪 ${emotionLabel(c.emotionPhase, c.emotionValue)}）：${(c.summary.trim() || c.outline.trim()).slice(0, 300) || "（无摘要/细纲）"}`).join("\n")}`,
              data.characters.length
                ? `【人物】\n${data.characters.map((c) => `- ${c.name}（${c.role}）：${c.profile.slice(0, 200)}`).join("\n")}`
                : "",
              data.foreshadows.length
                ? `【伏笔】\n${data.foreshadows.map((f) => `- ${f.title}（${f.status}，埋设 ${f.plantedChapter || "?"}，计划回收 ${f.plannedPayoff || "未定"}）`).join("\n")}`
                : "",
              data.contrastGroups.length
                ? `【对照组节点】\n${data.contrastMilestones.map((m) => `- 第${m.chapterNum}章《${m.title}》[${m.eventKind}] 实力 ${m.leftPower ?? "?"}:${m.rightPower ?? "?"}`).join("\n")}`
                : "",
            ]
              .filter(Boolean)
              .join("\n\n");
      const res = await api.aiReview({
        kind,
        novelId: novel.id,
        chapterId: kind === "审本章" ? chapterMeta?.id ?? null : null,
        profileId: preset.profileId,
        model: preset.model,
        temperature: preset.temperature,
        prompt: prompt.slice(0, 120000),
      });
      setIssues(res.issues);
      setIssueKind(kind);
      onNotice(
        res.issues.length
          ? `${kind}完成：${res.issues.length} 条问题（${res.model}，用量 输入 ${res.promptTokens ?? "?"} / 输出 ${res.completionTokens ?? "?"} tokens）。`
          : res.raw
            ? "AI 返回了非结构化结果，已存入生成记录，可去「生成记录」查看。"
            : `${kind}完成：没发现问题。`,
      );
    } catch (e) {
      onNotice(e instanceof Error ? e.message : "审稿失败");
    } finally {
      setBusy("");
    }
  };

  const fixIssue = async (issue: ReviewIssue, index: number) => {
    if (!draft?.content.trim()) {
      setContentError("本章还没有正文，先写正文或选中已有正文的章节再一键改。");
      return;
    }
    setContentError("");
    setBusy(`fix-${index}`);
    try {
      const preset = presetFor(settingsQuery.data, "正文");
      const res = await api.aiComplete({
        task: "审稿改稿",
        novelId: novel.id,
        chapterId: draft.id,
        profileId: preset.profileId,
        model: preset.model,
        temperature: preset.temperature,
        messages: [
          {
            role: "user",
            content: [
              `按审稿意见改这一章，只改与问题相关的地方，其他情节、数字、人名、钩子不动。只输出改后的完整正文。`,
              `【问题】[${issue.category}·${issue.severity}] ${issue.problem}`,
              issue.quote ? `【原文片段】${issue.quote}` : "",
              `【改法】${issue.suggestion}`,
              `【本章正文】\n${draft.content}`,
            ]
              .filter(Boolean)
              .join("\n\n"),
          },
        ],
      });
      setFixPreview({ issueIndex: index, text: res.content });
    } catch (e) {
      onNotice(e instanceof Error ? e.message : "改稿失败");
    } finally {
      setBusy("");
    }
  };

  return (
    <section aria-label="审稿" className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <p className="text-sm text-[var(--dim)]">
        一键审稿按清单出问题：节奏、爽点兑现/消费、数字与设定、人名、钩子、情绪拍、对照节点、伏笔、去AI味。每条可一键让 AI 改（先对比再确认）或忽略。
      </p>
      <div className="mt-3 rounded-[var(--radius)] bg-[var(--surface-alt)] px-3 py-2">
        <p className="text-xs font-medium text-[var(--dim)]">本地一致性速检（不花额度）</p>
        <ul className="mt-1 space-y-0.5 text-sm">
          {localChecks.map((c) => (
            <li key={c.label} style={{ color: c.bad ? "var(--vermillion)" : undefined }}>
              {c.bad ? "⚠ " : "✓ "}{c.label}
            </li>
          ))}
        </ul>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={primaryBtnCls} disabled={Boolean(busy)} onClick={() => void runReview("审本章")}>
          {busy === "审本章" ? "审稿中…" : "AI 审本章"}
        </button>
        <button type="button" className={btnCls} disabled={Boolean(busy)} onClick={() => void runReview("全书一致性")}>
          {busy === "全书一致性" ? "检查中…" : "AI 全书一致性检查"}
        </button>
      </div>
      {contentError && (
        <p role="alert" className="mt-2 text-sm" style={{ color: "var(--vermillion)" }}>{contentError}</p>
      )}
      {issues.length > 0 && (
        <div className="mt-3">
          <p className="text-sm font-medium">{issueKind}问题清单（{issues.filter((_, i) => !ignored.has(i)).length} 条待处理）</p>
          <ul className="mt-2 space-y-2">
            {issues.map((issue, i) =>
              ignored.has(i) ? null : (
                <li key={i} className="rounded-[var(--radius)] border border-[var(--border)] px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={chipCls} style={{ color: issue.severity === "高" ? "var(--vermillion)" : issue.severity === "中" ? "var(--gold)" : undefined }}>
                      {issue.category} · {issue.severity}
                    </span>
                    {issue.chapterNum > 0 && chapters[issue.chapterNum - 1] && (
                      <button
                        type="button"
                        className="text-xs text-[var(--accent)] underline"
                        onClick={() => {
                          const target = chapters[issue.chapterNum - 1];
                          if (target) props.onJumpChapter(target.id);
                        }}
                      >
                        跳到第{issue.chapterNum}章
                      </button>
                    )}
                  </div>
                  {issue.quote && <p className="mt-1 text-xs text-[var(--dim)]">「{issue.quote}」</p>}
                  <p className="mt-1 text-sm">{issue.problem}</p>
                  {issue.suggestion && <p className="mt-1 text-sm text-[var(--dim)]">改法：{issue.suggestion}</p>}
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button type="button" className={btnCls} disabled={Boolean(busy)} onClick={() => void fixIssue(issue, i)}>
                      {busy === `fix-${i}` ? "改稿中…" : "一键 AI 改"}
                    </button>
                    <button type="button" className={btnCls} onClick={() => setIgnored(new Set(ignored).add(i))}>
                      忽略
                    </button>
                  </div>
                  {fixPreview?.issueIndex === i && draft && (
                    <div className="mt-2">
                      <div className="grid gap-2 md:grid-cols-2">
                        <div>
                          <p className={labelCls}>改前（{countWords(draft.content).toLocaleString()} 字）</p>
                          <div className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-[var(--radius)] border border-[var(--border)] px-3 py-2 text-sm leading-relaxed">{draft.content}</div>
                        </div>
                        <div>
                          <p className={labelCls}>改后（{countWords(fixPreview.text).toLocaleString()} 字，可编辑）</p>
                          <textarea
                            {...FIELDS.updateChapter.content}
                            aria-label="改后正文"
                            className={`${inputCls} leading-relaxed`}
                            rows={10}
                            value={fixPreview.text}
                            onChange={(e) => setFixPreview({ ...fixPreview, text: e.target.value })}
                          />
                        </div>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button
                          type="button"
                          className={primaryBtnCls}
                          onClick={() => void (async () => {
                            await api.snapshotChapter({ chapterId: draft.id, source: "审稿改稿前" });
                            props.onEditDraft({ content: fixPreview.text });
                            setIgnored(new Set(ignored).add(i));
                            setFixPreview(null);
                            onNotice("已写入改后正文，旧版已存入历史版本。");
                          })()}
                        >
                          确认写入
                        </button>
                        <button type="button" className={btnCls} onClick={() => setFixPreview(null)}>放弃这次改稿</button>
                      </div>
                    </div>
                  )}
                </li>
              ),
            )}
          </ul>
        </div>
      )}
    </section>
  );
}

function ChatPanel(props: AiPanelProps) {
  const { novel, data, draft, chapterMeta, onNotice } = props;
  const [messages, setMessages] = useState<Array<{ role: "user" | "assistant"; content: string }>>([]);
  const [input, setInput] = useState("");
  const [includeContext, setIncludeContext] = useState(true);
  const [busy, setBusy] = useState(false);
  const settingsQuery = useQuery({ queryKey: ["aiSettings"], queryFn: () => api.getAiSettings({}) });

  const contextText = () =>
    [
      `你正在帮作者写长篇小说《${novel.title}》${novel.genre ? `（${novel.genre}）` : ""}。回答具体、可落地，不要空话。`,
      novel.synopsis ? `【简介】${novel.synopsis}` : "",
      novel.outline ? `【完整大纲】\n${novel.outline.slice(0, 10000)}` : "",
      data.plotLines.length
        ? `【剧情线】\n${data.plotLines.map((p) => `- ${p.kind}《${p.title}》：${p.goal}`).join("\n")}`
        : "",
      data.characters.length
        ? `【人物】\n${data.characters.map((c) => `- ${c.name}（${c.role}）：${c.profile.slice(0, 300)}`).join("\n")}`
        : "",
      chapterMeta
        ? `【当前章节】第${data.chapters.findIndex((c) => c.id === chapterMeta.id) + 1}章《${draft?.title || chapterMeta.title}》 情绪 ${emotionLabel(chapterMeta.emotionPhase, chapterMeta.emotionValue)}${draft?.outline ? `\n细纲：${draft.outline}` : ""}`
        : "",
      novel.styleNotes ? `【文风要求】${novel.styleNotes}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");

  const send = async () => {
    const text = input.trim();
    if (!text || busy) return;
    if (!settingsQuery.data?.configured) {
      onNotice("还没配 AI，先点右上角「AI 设置」填地址、Key、模型。");
      props.onOpenSettings();
      return;
    }
    const next = [...messages, { role: "user" as const, content: text }];
    setMessages(next);
    setInput("");
    setBusy(true);
    try {
      const preset = presetFor(settingsQuery.data, "正文");
      const res = await api.aiComplete({
        task: "自由对话",
        novelId: novel.id,
        chapterId: chapterMeta?.id ?? null,
        profileId: preset.profileId,
        model: preset.model,
        temperature: preset.temperature,
        messages: [
          ...(includeContext ? [{ role: "system" as const, content: contextText() }] : []),
          ...next.slice(-20),
        ],
      });
      setMessages([...next, { role: "assistant", content: res.content }]);
    } catch (e) {
      onNotice(e instanceof Error ? e.message : "发送失败");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="自由对话" className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex cursor-pointer items-center gap-1.5 text-sm">
          <input type="checkbox" aria-label="带上本书设定" className="h-4 w-4 accent-[var(--accent)]" checked={includeContext} onChange={(e) => setIncludeContext(e.target.checked)} />
          带上本书设定（大纲/剧情线/人物/本章）
        </label>
        {messages.length > 0 && (
          <button type="button" className={`${btnCls} ml-auto`} onClick={() => setMessages([])}>清空对话</button>
        )}
      </div>
      <div className="mt-3 space-y-3">
        {messages.length === 0 && (
          <p className="text-sm text-[var(--dim)]">
            选题、审稿、改设定、想桥段……直接问。例：「前三章钩子怎么排」「反派这阶段怎么同步成长不掉线」「这一章爽点不够，怎么改」。
          </p>
        )}
        {messages.map((m, i) => (
          <div
            key={i}
            className={`rounded-[var(--radius)] px-3 py-2 text-sm leading-relaxed ${
              m.role === "user" ? "bg-[var(--surface-alt)]" : "border border-[var(--border)]"
            }`}
          >
            <p className="mb-1 text-xs font-medium text-[var(--dim)]">{m.role === "user" ? "我" : "AI"}</p>
            <p className="whitespace-pre-wrap">{m.content}</p>
            {m.role === "assistant" && (
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  className={btnCls}
                  onClick={() => void copyText(m.content).then((ok) => onNotice(ok ? "已复制。" : "复制失败"))}
                >
                  复制
                </button>
                {draft && (
                  <button
                    type="button"
                    className={btnCls}
                    onClick={() => {
                      props.onEditDraft({
                        content: draft.content.trim()
                          ? `${draft.content.replace(/\s+$/, "")}\n\n${m.content}`
                          : m.content,
                      });
                      onNotice("已追加到本章正文。");
                    }}
                  >
                    追加到本章正文
                  </button>
                )}
                <button
                  type="button"
                  className={btnCls}
                  onClick={() => void api.saveMaterial({
                    novelId: novel.id,
                    kind: "其他",
                    title: `AI对话·${new Date().toLocaleString("zh-CN", { hour12: false })}`.slice(0, 100),
                    content: m.content.slice(0, 20000),
                  }).then(() => {
                    props.invalidate();
                    onNotice("已存为素材。");
                  })}
                >
                  存为素材
                </button>
              </div>
            )}
          </div>
        ))}
        {busy && <p className="text-sm text-[var(--dim)]">AI 思考中…</p>}
      </div>
      <div className="mt-3">
        <label htmlFor="chat-input" className={labelCls}>问 AI</label>
        <textarea
          id="chat-input"
          {...FIELDS.aiComplete.messages.content}
          className={inputCls}
          rows={3}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="想问什么、想让它写什么，直接说…"
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void send();
          }}
        />
        <button type="button" className={`${primaryBtnCls} mt-2 w-full`} disabled={busy || !input.trim()} onClick={() => void send()}>
          {busy ? "发送中…" : "发送（Ctrl+回车）"}
        </button>
      </div>
    </section>
  );
}

function HistoryPanel(props: AiPanelProps) {
  const { novel, draft, onNotice } = props;
  const runsQuery = useQuery({
    queryKey: ["aiRuns", novel.id],
    queryFn: () => api.listAiRuns({ novelId: novel.id, limit: 30 }),
  });
  const usageQuery = useQuery({ queryKey: ["aiUsage"], queryFn: () => api.getAiUsage({}) });
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const usage = usageQuery.data;
  return (
    <section aria-label="生成记录" className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      {usage && (
        <p className="text-sm text-[var(--dim)]">
          累计调用 {usage.totalCalls} 次 · 输入 {usage.promptTokens.toLocaleString()} / 输出 {usage.completionTokens.toLocaleString()} tokens
          {usage.byModel.length > 0 &&
            ` · ${usage.byModel.map((m) => `${m.model}×${m.calls}`).join("、")}`}
        </p>
      )}
      <ul className="mt-3 space-y-2">
        {(runsQuery.data?.runs ?? []).map((run) => (
          <li key={run.id} className="rounded-[var(--radius)] border border-[var(--border)] px-3 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">{run.task}</span>
              <span className={chipCls}>{run.model}</span>
              <span className="text-xs text-[var(--dim)]">
                {new Date(run.createdAt).toLocaleString("zh-CN", { hour12: false })} · {countWords(run.result).toLocaleString()} 字 · {formatElapsed(run.elapsedMs)}
                {run.promptTokens !== null && ` · ${run.promptTokens}+${run.completionTokens ?? 0} tokens`}
              </span>
              <span className="ml-auto flex gap-1.5">
                <button type="button" className={btnCls} onClick={() => void copyText(run.result).then((ok) => onNotice(ok ? "已复制。" : "复制失败"))}>复制</button>
                {draft && (
                  <button
                    type="button"
                    className={btnCls}
                    onClick={() => {
                      props.onEditDraft({
                        content: draft.content.trim()
                          ? `${draft.content.replace(/\s+$/, "")}\n\n${run.result}`
                          : run.result,
                      });
                      onNotice("已追加到本章正文。");
                    }}
                  >
                    追加到正文
                  </button>
                )}
                {confirmDeleteId === run.id ? (
                  <button
                    type="button"
                    className={btnCls}
                    style={{ color: "var(--vermillion)" }}
                    onClick={() => void api.deleteAiRun({ id: run.id }).then(() => {
                      setConfirmDeleteId(null);
                      void runsQuery.refetch();
                    })}
                  >
                    确认删除
                  </button>
                ) : (
                  <button type="button" aria-label="删除这条生成记录" className={btnCls} onClick={() => setConfirmDeleteId(run.id)}>删除</button>
                )}
              </span>
            </div>
            <details className="mt-1">
              <summary className="cursor-pointer text-xs text-[var(--accent)]">查看全文</summary>
              <p className="mt-1 max-h-64 overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed">{run.result}</p>
            </details>
          </li>
        ))}
      </ul>
      {runsQuery.data && runsQuery.data.runs.length === 0 && (
        <p className="mt-3 text-sm text-[var(--dim)]">还没有生成记录。在「任务生成」或「自由对话」里用一次 AI，这里就会留档。</p>
      )}
    </section>
  );
}

export function ChapterVersionsPanel({
  chapterId,
  currentContent,
  onNotice,
  onRestored,
}: {
  chapterId: number;
  currentContent: string;
  onNotice: (msg: string) => void;
  onRestored: () => void;
}) {
  const queryClient = useQueryClient();
  const versionsQuery = useQuery({
    queryKey: ["chapterVersions", chapterId],
    queryFn: () => api.listChapterVersions({ chapterId }),
  });
  const [compareId, setCompareId] = useState<number | null>(null);
  const [confirmRestoreId, setConfirmRestoreId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const versions = versionsQuery.data?.versions ?? [];
  const compare = versions.find((v) => v.id === compareId);
  const lineDiff = (oldText: string, newText: string) => {
    const oldLines = oldText.split("\n");
    const newSet = new Set(newText.split("\n"));
    const oldSet = new Set(oldLines);
    return {
      removed: oldLines.filter((l) => l.trim() && !newSet.has(l)).slice(0, 40),
      added: newText.split("\n").filter((l) => l.trim() && !oldSet.has(l)).slice(0, 40),
    };
  };
  return (
    <section aria-label="章节历史版本" className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-serif text-base font-bold">历史版本</h3>
        <span className="text-xs text-[var(--dim)]">AI 改稿前自动存旧版，可对比、可回滚（每章保留最近 30 版）</span>
        <button
          type="button"
          className={`${btnCls} ml-auto`}
          onClick={() => void api.snapshotChapter({ chapterId, source: "手动存版" }).then(() => {
            void versionsQuery.refetch();
            onNotice("已存为历史版本。");
          })}
        >
          手动存一版
        </button>
      </div>
      {versions.length === 0 && (
        <p className="mt-2 text-sm text-[var(--dim)]">还没有历史版本。AI 改稿写入前会自动存，或点「手动存一版」。</p>
      )}
      <ul className="mt-2 space-y-2">
        {versions.map((v) => (
          <li key={v.id} className="rounded-[var(--radius)] border border-[var(--border)] px-3 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">{v.source}</span>
              <span className="text-xs text-[var(--dim)]">
                {new Date(v.createdAt).toLocaleString("zh-CN", { hour12: false })} · {v.wordCount.toLocaleString()} 字
              </span>
              <span className="ml-auto flex flex-wrap gap-1.5">
                <button type="button" className={btnCls} onClick={() => setCompareId(compareId === v.id ? null : v.id)}>
                  {compareId === v.id ? "收起对比" : "与当前对比"}
                </button>
                {confirmRestoreId === v.id ? (
                  <button
                    type="button"
                    className={primaryBtnCls}
                    onClick={() => void api.restoreChapterVersion({ versionId: v.id }).then(() => {
                      setConfirmRestoreId(null);
                      void queryClient.invalidateQueries();
                      onRestored();
                      onNotice("已回滚到该版本（回滚前的当前版也已存档）。");
                    })}
                  >
                    确认回滚
                  </button>
                ) : (
                  <button type="button" className={btnCls} onClick={() => setConfirmRestoreId(v.id)}>回滚</button>
                )}
                {confirmDeleteId === v.id ? (
                  <button
                    type="button"
                    className={btnCls}
                    style={{ color: "var(--vermillion)" }}
                    onClick={() => void api.deleteChapterVersion({ id: v.id }).then(() => {
                      setConfirmDeleteId(null);
                      void versionsQuery.refetch();
                    })}
                  >
                    确认删除
                  </button>
                ) : (
                  <button type="button" aria-label="删除这个历史版本" className={btnCls} onClick={() => setConfirmDeleteId(v.id)}>删除</button>
                )}
              </span>
            </div>
            {compare?.id === v.id && (
              <div className="mt-2 grid gap-2 md:grid-cols-2">
                <div>
                  <p className={labelCls}>旧版独有行（将被删掉的）</p>
                  <div className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-[var(--radius)] border border-[var(--border)] px-3 py-2 text-sm leading-relaxed" style={{ color: "var(--vermillion)" }}>
                    {lineDiff(v.content, currentContent).removed.join("\n") || "（无）"}
                  </div>
                </div>
                <div>
                  <p className={labelCls}>当前版新增行</p>
                  <div className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-[var(--radius)] border border-[var(--border)] px-3 py-2 text-sm leading-relaxed" style={{ color: "var(--accent)" }}>
                    {lineDiff(v.content, currentContent).added.join("\n") || "（无）"}
                  </div>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
