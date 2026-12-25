import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import { AiPanel, ChapterVersionsPanel } from "./AiPanel";
import { TopicsPanel } from "./TopicsPanel";
import { AiSettingsDialog } from "./AiSettings";

const FIELDS = actionFields<typeof Actions>();

type Novel = ApiResponse<typeof api, "listNovels">["novels"][number];
type NovelData = ApiResponse<typeof api, "getNovel">;
type ChapterMeta = NovelData["chapters"][number];
type Character = NovelData["characters"][number];
type WorldEntry = NovelData["worldEntries"][number];
type Foreshadow = NovelData["foreshadows"][number];
type Material = NovelData["materials"][number];
type PlotLine = NovelData["plotLines"][number];
type EmotionArc = NovelData["emotionArcs"][number];
type ContrastGroup = NovelData["contrastGroups"][number];
type ContrastMilestone = NovelData["contrastMilestones"][number];
type EmotionPhase = ChapterMeta["emotionPhase"];

const NOVEL_STATUSES = ["构思中", "连载中", "已完结", "暂停"] as const;
const CHAPTER_STATUSES = ["未写", "草稿", "已完成", "已发布"] as const;
const FORESHADOW_STATUSES = ["已埋设", "推进中", "已回收", "已放弃"] as const;
const MATERIAL_KINDS = ["封面", "人物参考图", "音色", "H3分镜提示词", "其他"] as const;
const PLOT_LINE_KINDS = ["主线", "支线", "隐藏线"] as const;
type PlotLineKind = (typeof PLOT_LINE_KINDS)[number];
const PLOT_LINE_STATUSES = ["未开始", "推进中", "已收束", "已放弃"] as const;
const EMOTION_PHASES = ["抑", "蓄", "扬", "爽", "余波", "平"] as const;
type PlannedEmotionPhase = (typeof EMOTION_PHASES)[number];
const EMOTION_PATTERNS = ["先抑后扬", "先扬后抑", "抑扬交替", "层层递进"] as const;
const EMOTION_ARC_STATUSES = ["未开始", "抑中", "蓄力中", "已扬", "已放弃"] as const;
const EMOTION_DEFAULT_VALUE: Record<PlannedEmotionPhase, number> = {
  抑: -3,
  蓄: -1,
  扬: 3,
  爽: 5,
  余波: 1,
  平: 0,
};
const EMOTION_PHASE_HINTS: Record<PlannedEmotionPhase, string> = {
  抑: "读者憋屈、恨打压者：本章不给爽，或只给一线小希望。",
  蓄: "主角暗中准备、底牌将亮：把读者的期待拉满，卡在爆发前。",
  扬: "反击开始、局势翻转：打压者开始慌，围观者态度松动。",
  爽: "打脸/收获当场落地：围观者反应拉满，主角实际得到东西。",
  余波: "清点收获、立新规矩，并抛出下一轮的钩子。",
  平: "过渡章：别连平，平完下一章必须抑或扬。",
};
function emotionPhaseColor(phase: EmotionPhase): string {
  if (phase === "抑") return "var(--vermillion)";
  if (phase === "蓄") return "var(--gold)";
  if (phase === "扬" || phase === "爽") return "var(--accent)";
  return "var(--dim)";
}
function emotionLabel(phase: EmotionPhase, value: number | null): string {
  if (phase === "未规划") return "情绪未规划";
  return value === null ? phase : `${phase} ${value > 0 ? "+" : ""}${value}`;
}
const CONTRAST_KINDS = ["主角↔反派", "真假对照", "同门/对手", "兄弟姐妹", "师徒", "双主角", "其他"] as const;
type ContrastKind = (typeof CONTRAST_KINDS)[number];
const CONTRAST_STATUSES = ["未开始", "对照推进中", "已分出胜负", "已放弃"] as const;
const CONTRAST_EVENT_KINDS = ["各自成长", "正面交锋", "反派压制", "主角反超", "反派反扑", "镜像事件", "终局对决"] as const;
type ContrastEventKind = (typeof CONTRAST_EVENT_KINDS)[number];
const CONTRAST_EVENT_HINTS: Record<ContrastEventKind, string> = {
  各自成长: "两人分别变强，读者心里记着差距在变",
  正面交锋: "当场验证差距，谁占上风、谁失去什么",
  反派压制: "反派领先并打压主角，憋屈蓄满",
  主角反超: "实力/地位第一次越过反派，爽点落地",
  反派反扑: "反派用新手段夺回优势，主角不能躺赢",
  镜像事件: "同样的考验/处境，两人不同做法对照",
  终局对决: "正面对决分出胜负，主题对照收束",
};
function contrastEventColor(kind: ContrastEventKind): string {
  if (kind === "主角反超" || kind === "终局对决") return "var(--accent)";
  if (kind === "反派压制" || kind === "反派反扑") return "var(--vermillion)";
  if (kind === "正面交锋" || kind === "镜像事件") return "var(--gold)";
  return "var(--dim)";
}
const CONTRAST_KIND_HINTS: Record<ContrastKind, string> = {
  "主角↔反派": "最核心的一组：反派是主角的镜像——同起点、同处境，不同选择；主角成长，他也同步成长。",
  真假对照: "真少爷↔假少爷、真千金↔假千金：身份互换的两个人，一个靠自己、一个靠偷来的位置。",
  "同门/对手": "同门天才、同期对手：同一起跑线，你追我赶，交锋最能验证成长含金量。",
  兄弟姐妹: "同血缘不同命：同样的家庭，一个被偏爱一个被亏待，选择与结局对照。",
  师徒: "师父↔徒弟，或同门师兄弟：传承同一套本事，一个守道一个入魔。",
  双主角: "双线主角互为对照：两条成长线交替推进，终局汇合。",
  其他: "任意两个人：只要镜像点和分叉点立得住，就能对照。",
};
const CONTRAST_TEMPLATES: Record<
  ContrastKind,
  { titleHint: string; leftRole: string; rightRole: string; axis: string; mirror: string; divergence: string; theme: string }
> = {
  "主角↔反派": {
    titleHint: "主角↔反派",
    leftRole: "主角",
    rightRole: "反派",
    axis: "出身：__ vs __\n资源/靠山：__ vs __\n性格：__ vs __\n成长路径：靠__变强 vs 靠__变强\n底线：__ vs __",
    mirror: "两人相同的起点/处境：都出身__、都遭遇过__、都想要__。反派就是「如果主角走了另一条路」的样子。",
    divergence: "面对同样的__，主角选择__（付代价：__），反派选择__（走捷径，代价是__），由此走向相反。",
    theme: "这组对照想说明：__（例如靠自己挣来的 vs 靠掠夺偷来的；守底线的人最终赢无底线的人）",
  },
  真假对照: {
    titleHint: "真少爷↔假少爷",
    leftRole: "真少爷/真千金",
    rightRole: "假少爷/假千金",
    axis: "身份：真血脉流落在外 vs 假身份占尽宠爱\n资源：白手起家 vs 家族托举\n性格：__ vs __\n成长路径：靠自己挣 vs 靠位置和人设维持",
    mirror: "本该是同一个人的人生：同样的年纪、同样的家庭位置，一个被偷走、一个偷来。两人越像，对照越扎心。",
    divergence: "身份曝光/被质疑时：主角选择__（靠实力站稳），假方选择__（靠抹黑、陷害、卖惨保位置）。",
    theme: "偷来的位置坐不稳，靠自己挣来的谁也拿不走；家人偏心假方的每一次，都在给真方攒清算的账。",
  },
  "同门/对手": {
    titleHint: "主角↔同门天才",
    leftRole: "主角",
    rightRole: "同门天才/对手",
    axis: "天赋：__ vs 天生__\n资源：__ vs 宗门/家族倾斜\n性格：__ vs __\n成长路径：苦修+奇遇 vs 资源堆+名师",
    mirror: "同一起跑线：同门、同届、同样的考核与机缘，两人是彼此的标尺。",
    divergence: "面对瓶颈/机缘：主角选择__，对手选择__（例如靠外力/禁术速成，埋下隐患）。",
    theme: "天赋与资源决定起点，选择与坚持决定终点；每一次交锋都是成长含金量的验收。",
  },
  兄弟姐妹: {
    titleHint: "主角↔兄弟姐妹",
    leftRole: "主角",
    rightRole: "兄弟/姐妹",
    axis: "家庭待遇：被亏待 vs 被偏爱\n性格：__ vs __\n成长路径：离开家族自立 vs 依附家族\n底线：__ vs __",
    mirror: "同血缘、同家庭：同样的父母，同样的家，命运却被偏心劈成两半。",
    divergence: "被家族要求牺牲时：主角选择__（断亲/自立），对方选择__（顺从/踩主角保宠爱）。",
    theme: "偏爱养不出真本事，亏待逼出真强者；清算时谁后悔、谁不配原谅，要提前对照铺好。",
  },
  师徒: {
    titleHint: "主角↔师兄/师父",
    leftRole: "主角（徒弟）",
    rightRole: "师兄/师父",
    axis: "传承：同一套本事\n性格：__ vs __\n成长路径：守道精进 vs 走捷径入魔/守旧压制新人\n底线：__ vs __",
    mirror: "同一师门、同一套功法/手艺：对方是主角「可能变成的样子」——要么是天花板，要么是前车之鉴。",
    divergence: "面对传承的诱惑/禁术：主角选择__，对方选择__，同源本事走向相反。",
    theme: "传承的不是招式是选择；青出于蓝靠的不是天赋，是对方放弃的那条路主角走完了。",
  },
  双主角: {
    titleHint: "双主角对照",
    leftRole: "主角A",
    rightRole: "主角B",
    axis: "出身：__ vs __\n性格：__ vs __\n成长路径：__ vs __\n各自的执念：__ vs __",
    mirror: "两人处境镜像：一个有__没__，另一个正好相反；各自缺的正是对方有的。",
    divergence: "面对同一个事件：A 选择__，B 选择__，两条线由此分开推进、终局汇合时互相补全/对撞。",
    theme: "两种活法的对照：__ vs __，终局谁证明了谁，或两人一起证明了第三条路。",
  },
  其他: {
    titleHint: "对照组",
    leftRole: "主角方",
    rightRole: "对照方",
    axis: "出身：__ vs __\n资源：__ vs __\n性格：__ vs __\n成长路径：__ vs __",
    mirror: "两人相同/相似的起点、处境或遭遇：__",
    divergence: "同样的处境，两人做了什么不同的选择：主角方__，对照方__。",
    theme: "这组对照想说明：__",
  },
};
const RIGHT_TABS = ["大纲", "剧情线", "情绪", "对照", "设定", "人物", "世界观", "伏笔", "素材", "AI写作"] as const;
type RightTab = (typeof RIGHT_TABS)[number];
type MobileView = "章节" | "正文" | "资料";

function countWords(text: string): number {
  return text.replace(/\s/g, "").length;
}

const inputCls =
  "w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]";
const labelCls = "mb-1 block text-xs font-medium text-[var(--dim)]";
const btnCls =
  "rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm text-[var(--text)] hover:border-[var(--accent)] disabled:opacity-50";
const primaryBtnCls =
  "rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)] disabled:opacity-50";
const chipCls =
  "inline-block shrink-0 rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-xs text-[var(--dim)]";

const FULL_OUTLINE_TEMPLATE = `【核心卖点 / 一句话钩子】

【主线】主角想要什么 → 阻碍是什么 → 最终如何解决（细化到「剧情线」页的主线）
【支线】可多条：感情线 / 势力线 / 成长线…各自的目标与收束点（细化到「剧情线」页的支线）
【隐藏线】读者暂时不知道的真相 → 前期露什么线索 → 何时揭晓、颠覆什么（细化到「剧情线」页的隐藏线）

【分卷规划】
第一卷（第1-__章）：目标 / 高潮 / 卷末钩子
第二卷（第__-__章）：目标 / 高潮 / 卷末钩子
第三卷（第__-__章）：目标 / 高潮 / 卷末钩子

【情绪规划·先抑后扬】全书按一轮轮「抑→蓄→扬」推进：每轮谁打压主角（读者恨谁）→ 主角暗中准备什么 → 在哪一章打脸/收获（围观者如何反应、实际得到什么）。连抑不超过3章，爽点峰值一轮比一轮高（细化到「情绪」页的情绪弧与逐章情绪）

【对照组】主角↔反派：镜像点（同起点/同处境）__ → 分叉点（不同选择）__ → 双线同步成长、交替领跑 → 终局对决分出胜负（细化到「对照」页的对照组与成长节点）

【人物弧光】主角从__变成__；关键配角各自的转变

【伏笔总表】埋设章节 → 计划回收章节 → 真相

【结局】最终对决 / 情感落点 / 最后一幕画面`;

const CHAPTER_OUTLINE_TEMPLATE = `【本章目标】推进什么、读者得到什么新信息
【开场钩子】第一幕用什么抓住读者
【场景推进】
1.
2.
3.
【冲突升级】本章最大的阻碍 / 反转
【人物变化】谁和谁的关系或状态变了
【剧情线】本章推进：主线__ / 支线__ / 隐藏线只露线索__
【情绪】本章是抑/蓄/扬/爽/余波哪一拍（抑扬值__）：读者憋屈点或爽点是什么、围观者反应、主角实际得到/失去什么
【对照】本章对照节点（若有）：主角成长到哪一步 vs 反派同步成长到哪一步、谁领先、是否交锋验证差距
【伏笔】本章埋设： / 呼应或回收：
【结尾钩子】卡在什么悬念上`;

const PLOT_LINE_TEMPLATES: Record<PlotLineKind, { goal: string; detail: string }> = {
  主线: {
    goal: "主角想要什么：\n最大的阻碍：\n最终如何解决 / 付出什么代价：",
    detail:
      "起点（第__章）：\n第一次升级（第__章）：\n中点转折（第__章）：\n最低谷（第__章）：\n最终对决与收束（第__章）：",
  },
  支线: {
    goal: "这条支线要解决什么：\n和主线在哪里交汇 / 如何反哺主线：",
    detail:
      "开启（第__章）：\n推进节点（第__章）：\n与主线交汇（第__章）：\n收束（第__章）：收束后改变了什么：",
  },
  隐藏线: {
    goal: "真相（读者暂时不知道）：\n揭晓时颠覆读者对什么的认知：",
    detail:
      "前期线索（第__章）：只露表象，不露真相\n误导方向：让读者以为是__\n加深怀疑（第__章）：\n揭晓（第__章）：谁揭晓、用什么证据\n揭晓后如何改写主线局势：",
  },
};

const PLOT_LINE_KIND_HINTS: Record<PlotLineKind, string> = {
  主线: "全书的骨架，通常一条：主角的目标、阻碍与最终解决。",
  支线: "可以有多条：感情、势力、成长、复仇…每条都要有自己的目标和收束点，并与主线交汇。",
  隐藏线: "埋在水面下的真相：前期只露线索，揭晓时颠覆认知。写正文时不要提前说破。",
};

function plotLineKindColor(kind: PlotLineKind): string {
  if (kind === "主线") return "var(--accent)";
  if (kind === "支线") return "var(--gold)";
  return "var(--vermillion)";
}

function statusColor(status: string): string {
  if (status === "已发布" || status === "已回收" || status === "已完结" || status === "已收束") return "var(--accent)";
  if (status === "草稿" || status === "推进中" || status === "连载中") return "var(--gold)";
  if (status === "已放弃" || status === "暂停") return "var(--vermillion)";
  return "var(--dim)";
}

interface ChapterDraft {
  id: number;
  title: string;
  status: ChapterMeta["status"];
  outline: string;
  summary: string;
  content: string;
}

export function App() {
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState("");
  const [selectedNovelId, setSelectedNovelId] = useState<number | null>(null);
  const [selectedChapterId, setSelectedChapterId] = useState<number | null>(null);
  const [rightTab, setRightTab] = useState<RightTab>("大纲");
  const [mobileView, setMobileView] = useState<MobileView>("正文");
  const [showNewNovel, setShowNewNovel] = useState(false);
  const [view, setView] = useState<"workbench" | "topics">("workbench");
  const [showAiSettings, setShowAiSettings] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showVersions, setShowVersions] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [externalAiRequest, setExternalAiRequest] = useState<{
    task: string;
    fragment: string;
    nonce: number;
  } | null>(null);
  const aiSettingsQuery = useQuery({
    queryKey: ["aiSettings"],
    queryFn: () => api.getAiSettings({}),
  });
  const searchResultsQuery = useQuery({
    queryKey: ["searchAll", searchQuery.trim()],
    queryFn: () => api.searchAll({ query: searchQuery.trim() }),
    enabled: searchQuery.trim().length >= 1,
  });
  const openAiTask = (task: string, fragment = "") => {
    setExternalAiRequest({ task, fragment, nonce: Date.now() });
    setRightTab("AI写作");
    setMobileView("资料");
    setView("workbench");
  };
  const [draft, setDraft] = useState<ChapterDraft | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "dirty" | "saving" | "saved" | "error">("idle");
  const draftRef = useRef<ChapterDraft | null>(null);
  draftRef.current = draft;
  const dirtyRef = useRef(false);

  const novelsQuery = useQuery({
    queryKey: ["novels"],
    queryFn: () => api.listNovels({}),
  });
  const novels = novelsQuery.data?.novels ?? [];
  const novel: Novel | undefined =
    novels.find((n) => n.id === selectedNovelId) ?? novels[0];
  const novelId = novel?.id;

  const novelDataQuery = useQuery({
    queryKey: ["novel", novelId],
    queryFn: () => api.getNovel({ id: novelId as number }),
    enabled: novelId !== undefined,
  });
  const data = novelDataQuery.data;
  const chapters = data?.chapters ?? [];
  const chapterMeta: ChapterMeta | undefined =
    chapters.find((c) => c.id === selectedChapterId) ?? chapters[0];
  const chapterId = chapterMeta?.id;

  const chapterQuery = useQuery({
    queryKey: ["chapter", chapterId],
    queryFn: () => api.getChapter({ id: chapterId as number }),
    enabled: chapterId !== undefined,
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["novels"] });
    void queryClient.invalidateQueries({ queryKey: ["novel", novelId] });
  };
  const onError = (e: Error) => setNotice(e.message);

  const saveChapter = useMutation({
    mutationFn: (d: ChapterDraft) =>
      api.updateChapter({
        id: d.id,
        title: d.title.trim() || "未命名章节",
        status: d.status,
        outline: d.outline,
        summary: d.summary,
        content: d.content,
      }),
    onMutate: () => setSaveState("saving"),
    onSuccess: () => {
      dirtyRef.current = false;
      setSaveState("saved");
      invalidate();
    },
    onError: (e) => {
      setSaveState("error");
      setNotice(`保存失败：${e.message}`);
    },
  });
  const saveChapterRef = useRef(saveChapter);
  saveChapterRef.current = saveChapter;

  // Load chapter into the editor draft when switching chapters; never
  // overwrite in-flight typing for the chapter already open.
  useEffect(() => {
    if (!chapterMeta || !chapterQuery.data) return;
    if (chapterQuery.data.id !== chapterMeta.id) return;
    if (draftRef.current?.id === chapterMeta.id) return;
    setDraft({
      id: chapterMeta.id,
      title: chapterMeta.title,
      status: chapterMeta.status,
      outline: chapterMeta.outline,
      summary: chapterMeta.summary,
      content: chapterQuery.data.content,
    });
    dirtyRef.current = false;
    setSaveState("idle");
  }, [chapterMeta, chapterQuery.data]);

  // Autosave after a short pause in typing.
  useEffect(() => {
    if (!draft || !dirtyRef.current) return;
    const timer = setTimeout(() => {
      if (draftRef.current && dirtyRef.current) {
        saveChapterRef.current.mutate(draftRef.current);
      }
    }, 1500);
    return () => clearTimeout(timer);
  }, [draft]);

  const editDraft = (patch: Partial<ChapterDraft>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d));
    dirtyRef.current = true;
    setSaveState("dirty");
  };

  const flushDraft = () => {
    if (draftRef.current && dirtyRef.current) {
      saveChapterRef.current.mutate(draftRef.current);
    }
  };

  const switchNovel = (id: number) => {
    flushDraft();
    setSelectedNovelId(id);
    setSelectedChapterId(null);
    setDraft(null);
    dirtyRef.current = false;
  };

  const switchChapter = (id: number) => {
    flushDraft();
    setSelectedChapterId(id);
    setMobileView("正文");
  };

  const exportMutation = useMutation({
    mutationFn: (format: "txt" | "md") =>
      api.exportNovel({ id: novelId as number, format }),
    onSuccess: ({ filename, text }) => {
      const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      setNotice(`已导出 ${filename}`);
    },
    onError,
  });

  if (novelsQuery.isPending) {
    return (
      <div className="min-h-screen bg-[var(--bg)] px-4 py-16 text-center text-sm text-[var(--dim)]">
        正在打开工作台…
      </div>
    );
  }
  if (novelsQuery.error) {
    return (
      <div className="min-h-screen bg-[var(--bg)] px-4 py-16 text-center">
        <p className="text-sm text-[var(--vermillion)]">
          加载失败：{novelsQuery.error.message}
        </p>
        <button type="button" className={`${btnCls} mt-4`} onClick={() => void novelsQuery.refetch()}>
          重试
        </button>
      </div>
    );
  }

  const openForeshadows = (data?.foreshadows ?? []).filter(
    (f) => f.status === "已埋设" || f.status === "推进中",
  ).length;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />

      <header className="sticky top-0 z-20 border-b border-[var(--border)] bg-[var(--bg)]/95 pt-safe backdrop-blur">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
          {novel ? (
            <>
              <h1 className="font-serif text-xl font-bold leading-tight">
                《{novel.title}》
              </h1>
              <span className={chipCls} style={{ color: statusColor(novel.status) }}>
                {novel.status}
              </span>
              {novel.genre && <span className={chipCls}>{novel.genre}</span>}
              <span className="text-sm text-[var(--dim)]">
                {novel.chapterCount} 章 · {novel.totalWords.toLocaleString()} 字
                {openForeshadows > 0 && (
                  <span style={{ color: "var(--vermillion)" }}>
                    {" "}· {openForeshadows} 条伏笔未回收
                  </span>
                )}
              </span>
              <button
                type="button"
                className="text-sm underline decoration-dotted underline-offset-4"
                style={{
                  color:
                    novel.outlineWordCount > 0 &&
                    novel.detailedOutlineCount >= novel.chapterCount
                      ? "var(--accent)"
                      : "var(--vermillion)",
                }}
                onClick={() => {
                  setRightTab("大纲");
                  setMobileView("资料");
                }}
              >
                完整大纲{novel.outlineWordCount > 0 ? ` ${novel.outlineWordCount.toLocaleString()} 字` : "未填"}
                {" · "}细纲 {novel.detailedOutlineCount}/{novel.chapterCount} 章
              </button>
              <button
                type="button"
                className="text-sm underline decoration-dotted underline-offset-4"
                style={{
                  color: novel.mainLineCount > 0 ? "var(--accent)" : "var(--vermillion)",
                }}
                onClick={() => {
                  setRightTab("剧情线");
                  setMobileView("资料");
                }}
              >
                {novel.mainLineCount > 0
                  ? `剧情线 主${novel.mainLineCount} · 支${novel.sideLineCount} · 隐${novel.hiddenLineCount}`
                  : "剧情线 缺主线"}
              </button>
              <button
                type="button"
                className="text-sm underline decoration-dotted underline-offset-4"
                style={{
                  color:
                    novel.chapterCount > 0 &&
                    novel.emotionPlannedCount >= novel.chapterCount &&
                    novel.maxSuppressStreak < 4
                      ? "var(--accent)"
                      : "var(--vermillion)",
                }}
                onClick={() => {
                  setRightTab("情绪");
                  setMobileView("资料");
                }}
              >
                情绪规划 {novel.emotionPlannedCount}/{novel.chapterCount} 章
                {novel.emotionArcCount > 0 && ` · ${novel.emotionArcCount} 条弧`}
                {novel.maxSuppressStreak >= 4 &&
                  ` · 连抑 ${novel.maxSuppressStreak} 章`}
              </button>
              <button
                type="button"
                className="text-sm underline decoration-dotted underline-offset-4"
                style={{
                  color: novel.contrastGroupCount > 0 ? "var(--accent)" : "var(--vermillion)",
                }}
                onClick={() => {
                  setRightTab("对照");
                  setMobileView("资料");
                }}
              >
                {novel.contrastGroupCount > 0
                  ? `对照组 ${novel.contrastGroupCount} 组 · 成长节点 ${novel.contrastMilestoneCount} 个`
                  : "对照组 缺主角↔反派"}
              </button>
            </>
          ) : (
            <h1 className="font-serif text-xl font-bold">长篇小说工作台</h1>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <div className="relative">
              <input
                {...FIELDS.searchAll.query}
                aria-label="全局搜索"
                className="w-36 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm outline-none focus:border-[var(--accent)] sm:w-48"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索章节/人物/伏笔…"
              />
              {searchQuery.trim() && (
                <div className="absolute right-0 top-full z-30 mt-1 max-h-80 w-80 max-w-[90vw] overflow-y-auto rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-1 shadow-lg">
                  {(searchResultsQuery.data?.results ?? []).map((r, i) => (
                    <button
                      key={i}
                      type="button"
                      className="block w-full rounded px-2 py-1.5 text-left hover:bg-[var(--surface-alt)]"
                      onClick={() => {
                        setSearchQuery("");
                        if (r.kind === "选题") {
                          setView("topics");
                          return;
                        }
                        if (r.novelId) {
                          switchNovel(r.novelId);
                          setView("workbench");
                          if (r.chapterId) {
                            setSelectedChapterId(r.chapterId);
                            setMobileView("正文");
                          } else if (r.kind === "人物") {
                            setRightTab("人物");
                            setMobileView("资料");
                          } else if (r.kind === "伏笔") {
                            setRightTab("伏笔");
                            setMobileView("资料");
                          } else if (r.kind === "素材") {
                            setRightTab("素材");
                            setMobileView("资料");
                          }
                        }
                      }}
                    >
                      <span className="text-xs text-[var(--dim)]">{r.kind} · </span>
                      <span className="text-sm font-medium">{r.title}</span>
                      <span className="block truncate text-xs text-[var(--dim)]">{r.snippet}</span>
                    </button>
                  ))}
                  {searchResultsQuery.data && searchResultsQuery.data.results.length === 0 && (
                    <p className="px-2 py-2 text-sm text-[var(--dim)]">没找到「{searchQuery.trim()}」</p>
                  )}
                  {searchResultsQuery.isPending && (
                    <p className="px-2 py-2 text-sm text-[var(--dim)]">搜索中…</p>
                  )}
                </div>
              )}
            </div>
            <button
              type="button"
              className={view === "topics" ? primaryBtnCls : btnCls}
              onClick={() => setView(view === "topics" ? "workbench" : "topics")}
            >
              {view === "topics" ? "回工作台" : "选题库"}
            </button>
            <button type="button" className={btnCls} onClick={() => setShowAiSettings(true)}>
              AI 设置{aiSettingsQuery.data?.configured ? ` · ${aiSettingsQuery.data.model}` : " · 未配"}
            </button>
            <button type="button" className={btnCls} onClick={() => setShowImport(true)}>
              导入 TXT/MD
            </button>
            <button
              type="button"
              className={primaryBtnCls}
              onClick={() => {
                setView("workbench");
                setShowNewNovel((v) => !v);
              }}
            >
              ＋ 新建小说
            </button>
            {novel && (
              <>
                <button
                  type="button"
                  className={btnCls}
                  disabled={exportMutation.isPending}
                  onClick={() => exportMutation.mutate("txt")}
                >
                  导出 TXT
                </button>
                <button
                  type="button"
                  className={btnCls}
                  disabled={exportMutation.isPending}
                  onClick={() => exportMutation.mutate("md")}
                >
                  导出 Markdown
                </button>
              </>
            )}
          </div>
        </div>
        {notice && (
          <div className="mx-auto max-w-[1600px] px-4 pb-2">
            <p role="status" className="text-sm text-[var(--dim)]">
              {notice}
              <button
                type="button"
                aria-label="关闭提示"
                className="ml-2 px-1 text-[var(--dim)]"
                onClick={() => setNotice("")}
              >
                ✕
              </button>
            </p>
          </div>
        )}
      </header>

      <main className="mx-auto max-w-[1600px] px-4 pb-24 pt-4 lg:pb-8">
        {view === "topics" ? (
          <TopicsPanel
            onNotice={setNotice}
            onOpenSettings={() => setShowAiSettings(true)}
            onAdopted={(id) => {
              setView("workbench");
              switchNovel(id);
              setRightTab("AI写作");
              setMobileView("资料");
            }}
          />
        ) : (
          <>
        {novels.length === 0 && !showNewNovel && (
          <section aria-label="开工引导" className="mb-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
            <h2 className="font-serif text-xl font-bold">先选题，再开书</h2>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[var(--dim)]">
              {aiSettingsQuery.data?.configured
                ? "AI 已配好。去选题库批量生成方案、打分对比，选中一键建书，大纲骨架、主线、对照组、情绪弧自动带入；之后骨架、大纲、细纲、正文、审稿都在工作台里直接做。"
                : "第一步：点「AI 设置」填你的 OpenAI 协议地址、Key 和模型。填好后选题、大纲、细纲、正文、审稿都能在工作台里直接做，不用再复制提示词到外面。"}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {!aiSettingsQuery.data?.configured && (
                <button type="button" className={primaryBtnCls} onClick={() => setShowAiSettings(true)}>
                  填 AI 地址和 Key
                </button>
              )}
              <button type="button" className={aiSettingsQuery.data?.configured ? primaryBtnCls : btnCls} onClick={() => setView("topics")}>
                去选题库
              </button>
              <button type="button" className={btnCls} onClick={() => setShowImport(true)}>
                导入已有 TXT/Markdown
              </button>
            </div>
          </section>
        )}
        {(showNewNovel || novels.length === 0) && (
          <NewNovelForm
            first={novels.length === 0}
            onCreated={(id) => {
              setShowNewNovel(false);
              switchNovel(id);
              setNotice("新小说已建好：先在「大纲」页写完整大纲，在「剧情线」页定主线、支线与隐藏线，在「情绪」页排先抑后扬，在「对照」页定主角↔反派对照组与双线成长，再批量建章、逐章填细纲，最后开写正文。");
            }}
            onCancel={novels.length ? () => setShowNewNovel(false) : undefined}
            onError={onError}
          />
        )}

        {novel && (
          <>
          <section aria-label="仪表盘" className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {[
              {
                label: "总字数",
                value: novel.totalWords.toLocaleString(),
                sub: `${novel.chapterCount} 章`,
                pct: novel.chapterCount ? Math.round((chapters.filter((c) => c.wordCount > 0).length / novel.chapterCount) * 100) : 0,
              },
              {
                label: "细纲覆盖",
                value: `${novel.detailedOutlineCount}/${novel.chapterCount}`,
                sub: novel.outlineWordCount > 0 ? "完整大纲已填" : "缺完整大纲",
                pct: novel.chapterCount ? Math.round((novel.detailedOutlineCount / novel.chapterCount) * 100) : 0,
              },
              {
                label: "情绪覆盖",
                value: `${novel.emotionPlannedCount}/${novel.chapterCount}`,
                sub: `${novel.emotionArcCount} 条情绪弧${novel.maxSuppressStreak >= 4 ? ` · 连抑${novel.maxSuppressStreak}章` : ""}`,
                pct: novel.chapterCount ? Math.round((novel.emotionPlannedCount / novel.chapterCount) * 100) : 0,
              },
              {
                label: "剧情线",
                value: `主${novel.mainLineCount} 支${novel.sideLineCount} 隐${novel.hiddenLineCount}`,
                sub: novel.mainLineCount === 0 ? "缺主线" : "骨架已定",
                pct: novel.mainLineCount > 0 ? 100 : 0,
              },
              {
                label: "对照组",
                value: `${novel.contrastGroupCount} 组`,
                sub: `${novel.contrastMilestoneCount} 个成长节点`,
                pct: novel.contrastGroupCount > 0 ? Math.min(100, novel.contrastMilestoneCount * 10) : 0,
              },
              {
                label: "待审章节",
                value: String(chapters.filter((c) => c.status === "草稿").length),
                sub: `${openForeshadows} 条伏笔未回收`,
                pct: novel.chapterCount ? Math.round((chapters.filter((c) => c.status === "已完成" || c.status === "已发布").length / novel.chapterCount) * 100) : 0,
              },
            ].map((card) => (
              <div key={card.label} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
                <p className="text-xs text-[var(--dim)]">{card.label}</p>
                <p className="font-serif text-lg font-bold leading-tight">{card.value}</p>
                <p className="truncate text-xs text-[var(--dim)]">{card.sub}</p>
                <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-[var(--surface-alt)]">
                  <span className="block h-full rounded-full bg-[var(--accent)]" style={{ width: `${card.pct}%` }} />
                </span>
              </div>
            ))}
          </section>
          <div className="grid items-start gap-4 lg:grid-cols-[270px_minmax(0,1fr)_380px]">
            {/* Left: bookshelf + chapters */}
            <aside
              className={`${mobileView === "章节" ? "block" : "hidden"} space-y-4 lg:block`}
            >
              <section aria-label="我的小说" className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
                <h2 className="mb-2 font-serif text-base font-bold">我的小说</h2>
                <ul className="space-y-1">
                  {novels.map((n) => (
                    <li key={n.id}>
                      <button
                        type="button"
                        onClick={() => switchNovel(n.id)}
                        aria-current={n.id === novel.id ? "true" : undefined}
                        className={`w-full rounded-[var(--radius)] px-3 py-2 text-left ${
                          n.id === novel.id
                            ? "bg-[var(--accent)] text-[var(--on-accent)]"
                            : "hover:bg-[var(--surface-alt)]"
                        }`}
                      >
                        <span className="block truncate font-serif font-medium">
                          《{n.title}》
                        </span>
                        <span
                          className={`block text-xs ${n.id === novel.id ? "opacity-80" : "text-[var(--dim)]"}`}
                        >
                          {n.status} · {n.chapterCount} 章 · {n.totalWords.toLocaleString()} 字
                          {" · "}
                          {n.outlineWordCount > 0 ? "大纲已填" : "缺完整大纲"}
                          {" · "}细纲 {n.detailedOutlineCount}/{n.chapterCount}
                          {" · "}
                          {n.mainLineCount > 0
                            ? `主${n.mainLineCount} 支${n.sideLineCount} 隐${n.hiddenLineCount}`
                            : "缺主线"}
                          {" · "}情绪 {n.emotionPlannedCount}/{n.chapterCount}
                          {" · "}
                          {n.contrastGroupCount > 0
                            ? `对照 ${n.contrastGroupCount} 组`
                            : "缺对照组"}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>

              <ChapterList
                novelId={novel.id}
                chapters={chapters}
                plotLines={data?.plotLines ?? []}
                currentId={chapterId}
                loading={novelDataQuery.isPending}
                onSelect={switchChapter}
                onCreated={(id) => switchChapter(id)}
                invalidate={invalidate}
                onError={onError}
                onNotice={setNotice}
              />
            </aside>

            {/* Center: editor */}
            <section
              aria-label="章节编辑"
              className={`${mobileView === "正文" ? "block" : "hidden"} min-w-0 lg:block`}
            >
              {novelDataQuery.isPending ? (
                <p className="py-16 text-center text-sm text-[var(--dim)]">加载章节中…</p>
              ) : chapters.length === 0 ? (
                <div className="rounded-[var(--radius)] border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-16 text-center">
                  <p className="font-serif text-lg font-bold">《{novel.title}》还没有章节</p>
                  <p className="mx-auto mt-2 max-w-md text-sm text-[var(--dim)]">
                    先在「大纲」页写完整大纲，在「剧情线」页定主线、支线（可多条）与隐藏线，在「情绪」页排先抑后扬，在「对照」页定主角↔反派对照组（镜像、分叉、双线同步成长），再在左侧「章节」里批量建章、逐章填细纲，最后开始正文。人物、世界观和伏笔可以在右侧资料栏随时补。
                  </p>
                  <div className="mt-5 flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      className={primaryBtnCls}
                      onClick={() => {
                        setRightTab("大纲");
                        setMobileView("资料");
                      }}
                    >
                      {novel.outlineWordCount > 0 ? "查看完整大纲" : "去写完整大纲"}
                    </button>
                    <button
                      type="button"
                      className={`${btnCls} lg:hidden`}
                      onClick={() => setMobileView("章节")}
                    >
                      去建章节
                    </button>
                  </div>
                </div>
              ) : draft && chapterMeta && draft.id === chapterMeta.id ? (
                <ChapterEditor
                  draft={draft}
                  chapterIndex={chapters.findIndex((c) => c.id === draft.id)}
                  saveState={saveState}
                  onEdit={editDraft}
                  onSave={() => saveChapter.mutate(draft)}
                  saving={saveChapter.isPending}
                  plotLines={data?.plotLines ?? []}
                  chapterPlotLineIds={chapterMeta.plotLineIds}
                  emotionPhase={chapterMeta.emotionPhase}
                  emotionValue={chapterMeta.emotionValue}
                  emotionNote={chapterMeta.emotionNote}
                  onOpenEmotion={() => {
                    setRightTab("情绪");
                    setMobileView("资料");
                  }}
                  invalidate={invalidate}
                  onError={onError}
                  onOpenPlotLines={() => {
                    setRightTab("剧情线");
                    setMobileView("资料");
                  }}
                  contrastGroups={data?.contrastGroups ?? []}
                  contrastMilestones={data?.contrastMilestones ?? []}
                  onOpenContrast={() => {
                    setRightTab("对照");
                    setMobileView("资料");
                  }}
                />
              ) : null}
              {draft && chapterMeta && draft.id === chapterMeta.id && (
                <div className="mt-3 space-y-3">
                  <div className="flex flex-wrap items-center gap-1.5 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
                    <span className="text-xs font-medium text-[var(--dim)]">本章 AI：</span>
                    {["生成本章", "续写本章", "生成本章细纲", "去AI味", "换结尾钩子", "审本章挑问题"].map((task) => (
                      <button key={task} type="button" className={btnCls} onClick={() => openAiTask(task)}>
                        {task.replace("本章", "")}
                      </button>
                    ))}
                    <button
                      type="button"
                      className={btnCls}
                      onClick={() => {
                        const el = document.getElementById("chapter-content") as HTMLTextAreaElement | null;
                        const selected =
                          el && el.selectionStart !== el.selectionEnd
                            ? draft.content.slice(el.selectionStart, el.selectionEnd)
                            : "";
                        if (!selected.trim()) {
                          setNotice("先在正文里选中要改写的文字，再点「选中改写」。");
                          return;
                        }
                        openAiTask("润色片段", selected);
                      }}
                    >
                      选中改写
                    </button>
                    <button type="button" className={`${btnCls} ml-auto`} aria-expanded={showVersions} onClick={() => setShowVersions((v) => !v)}>
                      {showVersions ? "收起历史版本" : "历史版本"}
                    </button>
                  </div>
                  {showVersions && (
                    <ChapterVersionsPanel
                      chapterId={draft.id}
                      currentContent={draft.content}
                      onNotice={setNotice}
                      onRestored={() => {
                        setDraft(null);
                        dirtyRef.current = false;
                        invalidate();
                        void chapterQuery.refetch();
                      }}
                    />
                  )}
                </div>
              )}
              {!(draft && chapterMeta && draft.id === chapterMeta.id) && chapters.length > 0 && (
                <p className="py-16 text-center text-sm text-[var(--dim)]">加载正文中…</p>
              )}
            </section>

            {/* Right: reference panels */}
            <aside
              className={`${mobileView === "资料" ? "block" : "hidden"} min-w-0 lg:block`}
            >
              <div
                role="tablist"
                aria-label="资料面板"
                className="mb-3 flex flex-wrap gap-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-1"
              >
                {RIGHT_TABS.map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    role="tab"
                    aria-selected={rightTab === tab}
                    onClick={() => setRightTab(tab)}
                    className={`flex-1 whitespace-nowrap rounded-[calc(var(--radius)-4px)] px-2 py-1.5 text-sm ${
                      rightTab === tab
                        ? "bg-[var(--accent)] font-medium text-[var(--on-accent)]"
                        : "text-[var(--dim)] hover:bg-[var(--surface-alt)]"
                    }`}
                  >
                    {tab}
                    {tab === "大纲" &&
                      (novel.outlineWordCount === 0 ||
                        novel.detailedOutlineCount < novel.chapterCount) && (
                        <span style={{ color: rightTab === tab ? undefined : "var(--vermillion)" }}>
                          {" "}●
                        </span>
                      )}
                    {tab === "剧情线" && novel.mainLineCount === 0 && (
                      <span style={{ color: rightTab === tab ? undefined : "var(--vermillion)" }}>
                        {" "}●
                      </span>
                    )}
                    {tab === "情绪" &&
                      novel.chapterCount > 0 &&
                      novel.emotionPlannedCount === 0 && (
                        <span style={{ color: rightTab === tab ? undefined : "var(--vermillion)" }}>
                          {" "}●
                        </span>
                      )}
                    {tab === "对照" && novel.contrastGroupCount === 0 && (
                      <span style={{ color: rightTab === tab ? undefined : "var(--vermillion)" }}>
                        {" "}●
                      </span>
                    )}
                    {tab === "伏笔" && openForeshadows > 0 && (
                      <span style={{ color: rightTab === tab ? undefined : "var(--vermillion)" }}>
                        {" "}({openForeshadows})
                      </span>
                    )}
                  </button>
                ))}
              </div>

              {data ? (
                <>
                  {rightTab === "剧情线" && (
                    <PlotLinesPanel
                      novelId={novel.id}
                      items={data.plotLines}
                      chapters={data.chapters}
                      invalidate={invalidate}
                      onError={onError}
                      onJumpChapter={switchChapter}
                    />
                  )}
                  {rightTab === "情绪" && (
                    <EmotionPanel
                      novelId={novel.id}
                      arcs={data.emotionArcs}
                      chapters={data.chapters}
                      currentChapterId={chapterId}
                      invalidate={invalidate}
                      onError={onError}
                      onNotice={setNotice}
                      onJumpChapter={switchChapter}
                    />
                  )}
                  {rightTab === "对照" && (
                    <ContrastPanel
                      novelId={novel.id}
                      groups={data.contrastGroups}
                      milestones={data.contrastMilestones}
                      chapters={data.chapters}
                      currentChapterNum={
                        chapterId
                          ? data.chapters.findIndex((c) => c.id === chapterId) + 1
                          : 0
                      }
                      invalidate={invalidate}
                      onError={onError}
                      onNotice={setNotice}
                      onJumpChapter={switchChapter}
                    />
                  )}
                  {rightTab === "大纲" && (
                    <OutlinePanel
                      novel={novel}
                      chapters={data.chapters}
                      plotLines={data.plotLines}
                      currentChapterId={chapterId}
                      invalidate={invalidate}
                      onError={onError}
                      onJumpChapter={switchChapter}
                      onOutlineSaved={(id, outline) =>
                        setDraft((d) => (d && d.id === id ? { ...d, outline } : d))
                      }
                    />
                  )}
                  {rightTab === "设定" && (
                    <NovelSettings
                      novel={novel}
                      invalidate={invalidate}
                      onError={onError}
                      onDeleted={() => {
                        setSelectedNovelId(null);
                        setSelectedChapterId(null);
                        setDraft(null);
                        setNotice("小说已删除。");
                      }}
                    />
                  )}
                  {rightTab === "人物" && (
                    <CharactersPanel novelId={novel.id} items={data.characters} invalidate={invalidate} onError={onError} />
                  )}
                  {rightTab === "世界观" && (
                    <WorldPanel novelId={novel.id} items={data.worldEntries} invalidate={invalidate} onError={onError} />
                  )}
                  {rightTab === "伏笔" && (
                    <ForeshadowsPanel novelId={novel.id} items={data.foreshadows} invalidate={invalidate} onError={onError} />
                  )}
                  {rightTab === "素材" && (
                    <MaterialsPanel novelId={novel.id} items={data.materials} invalidate={invalidate} onError={onError} />
                  )}
                  {rightTab === "AI写作" && (
                    <AiPanel
                      novel={novel}
                      data={data}
                      draft={draft && chapterMeta && draft.id === chapterMeta.id ? draft : null}
                      chapterMeta={chapterMeta}
                      onNotice={setNotice}
                      onEditDraft={editDraft}
                      invalidate={invalidate}
                      onOpenSettings={() => setShowAiSettings(true)}
                      onJumpChapter={switchChapter}
                      onOpenTab={(tab) => {
                        if (tab === "选题库") setView("topics");
                        else if ((RIGHT_TABS as readonly string[]).includes(tab)) {
                          setRightTab(tab as RightTab);
                          setMobileView("资料");
                        }
                      }}
                      externalRequest={externalAiRequest}
                    />
                  )}
                </>
              ) : (
                <p className="py-10 text-center text-sm text-[var(--dim)]">加载资料中…</p>
              )}
            </aside>
          </div>
          </>
        )}
          </>
        )}
      </main>
      {showAiSettings && (
        <AiSettingsDialog onClose={() => setShowAiSettings(false)} onNotice={setNotice} />
      )}
      {showImport && (
        <ImportDialog
          onClose={() => setShowImport(false)}
          onNotice={setNotice}
          onImported={(id) => {
            setShowImport(false);
            setView("workbench");
            void queryClient.invalidateQueries({ queryKey: ["novels"] });
            switchNovel(id);
            setMobileView("章节");
          }}
        />
      )}

      {/* Mobile bottom nav */}
      {novel && view === "workbench" && (
        <nav
          aria-label="视图切换"
          className="fixed inset-x-0 bottom-0 z-20 border-t border-[var(--border)] bg-[var(--surface)] pb-safe lg:hidden"
        >
          <div className="grid grid-cols-3">
            {(["章节", "正文", "资料"] as MobileView[]).map((view) => (
              <button
                key={view}
                type="button"
                aria-current={mobileView === view ? "page" : undefined}
                onClick={() => setMobileView(view)}
                className={`py-3 text-sm ${
                  mobileView === view
                    ? "font-bold text-[var(--accent)]"
                    : "text-[var(--dim)]"
                }`}
              >
                {view}
                {view === "资料" && openForeshadows > 0 && (
                  <span style={{ color: "var(--vermillion)" }}> ({openForeshadows})</span>
                )}
              </button>
            ))}
          </div>
        </nav>
      )}
    </div>
  );
}

function NewNovelForm({
  first,
  onCreated,
  onCancel,
  onError,
}: {
  first: boolean;
  onCreated: (id: number) => void;
  onCancel?: () => void;
  onError: (e: Error) => void;
}) {
  const [title, setTitle] = useState("");
  const [genre, setGenre] = useState("");
  const [status, setStatus] = useState<(typeof NOVEL_STATUSES)[number]>("构思中");
  const [synopsis, setSynopsis] = useState("");
  const [outline, setOutline] = useState("");
  const [titleError, setTitleError] = useState("");
  const queryClient = useQueryClient();
  const create = useMutation({
    mutationFn: () => api.createNovel({ title: title.trim(), genre, status, synopsis, outline }),
    onSuccess: ({ id }) => {
      void queryClient.invalidateQueries({ queryKey: ["novels"] });
      onCreated(id);
    },
    onError,
  });

  return (
    <section
      aria-label="新建小说"
      className="mx-auto mb-6 max-w-2xl rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5"
    >
      <h2 className="font-serif text-xl font-bold">
        {first ? "新建你的第一本小说" : "新建小说"}
      </h2>
      {first && (
        <p className="mt-1 text-sm text-[var(--dim)]">
          工作台是空的，由你自己开书：填个书名就能开始。完整大纲可以先写个大概，建好后在「大纲」页继续补全，再逐章填细纲。
        </p>
      )}
      <form
        className="mt-4 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) {
            setTitleError("先给小说起个书名");
            return;
          }
          create.mutate();
        }}
      >
        <div>
          <label htmlFor="new-novel-title" className={labelCls}>书名 *</label>
          <input
            id="new-novel-title"
            {...FIELDS.createNovel.title}
            className={inputCls}
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setTitleError("");
            }}
            placeholder="例如：雾桥夜话"
          />
          {titleError && (
            <p role="alert" className="mt-1 text-sm text-[var(--vermillion)]">{titleError}</p>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="new-novel-genre" className={labelCls}>题材</label>
            <input
              id="new-novel-genre"
              {...FIELDS.createNovel.genre}
              className={inputCls}
              value={genre}
              onChange={(e) => setGenre(e.target.value)}
              placeholder="悬疑 / 言情 / 玄幻…"
            />
          </div>
          <div>
            <label htmlFor="new-novel-status" className={labelCls}>状态</label>
            <select
              id="new-novel-status"
              className={inputCls}
              value={status}
              onChange={(e) => setStatus(e.target.value as (typeof NOVEL_STATUSES)[number])}
            >
              {NOVEL_STATUSES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="new-novel-synopsis" className={labelCls}>简介</label>
          <textarea
            id="new-novel-synopsis" {...FIELDS.createNovel.synopsis}
            className={inputCls}
            rows={3}
            value={synopsis}
            onChange={(e) => setSynopsis(e.target.value)}
            placeholder="一句话钩子 + 主线冲突（可后补）"
          />
        </div>
        <div>
          <label htmlFor="new-novel-outline" className={labelCls}>完整大纲（可先写大概，之后在大纲页补全）</label>
          <textarea
            id="new-novel-outline" {...FIELDS.createNovel.outline}
            className={inputCls}
            rows={5}
            value={outline}
            onChange={(e) => setOutline(e.target.value)}
            placeholder="核心卖点、主线、分卷规划、人物弧光、伏笔回收、结局…"
          />
          {!outline.trim() && (
            <button type="button" className="mt-1 text-xs text-[var(--accent)] underline"
              onClick={() => setOutline(FULL_OUTLINE_TEMPLATE)}>
              插入完整大纲模板
            </button>
          )}
        </div>
        <div className="flex gap-2">
          <button type="submit" className={primaryBtnCls} disabled={create.isPending}>
            {create.isPending ? "创建中…" : "创建小说"}
          </button>
          {onCancel && (
            <button type="button" className={btnCls} onClick={onCancel}>
              取消
            </button>
          )}
        </div>
      </form>
    </section>
  );
}

function ChapterList({
  novelId,
  chapters,
  plotLines,
  currentId,
  loading,
  onSelect,
  onCreated,
  invalidate,
  onError,
  onNotice,
}: {
  novelId: number;
  chapters: ChapterMeta[];
  plotLines: PlotLine[];
  currentId: number | undefined;
  loading: boolean;
  onSelect: (id: number) => void;
  onCreated: (id: number) => void;
  invalidate: () => void;
  onError: (e: Error) => void;
  onNotice: (msg: string) => void;
}) {
  const [newTitle, setNewTitle] = useState("");
  const [titleError, setTitleError] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [batchCount, setBatchCount] = useState("10");
  const [batchError, setBatchError] = useState("");

  const create = useMutation({
    mutationFn: (title: string) => api.createChapter({ novelId, title }),
    onSuccess: ({ id }) => {
      setNewTitle("");
      invalidate();
      onCreated(id);
    },
    onError,
  });
  const move = useMutation({
    mutationFn: (args: { id: number; direction: "up" | "down" }) => api.moveChapter(args),
    onSuccess: invalidate,
    onError,
  });
  const batchCreate = useMutation({
    mutationFn: (count: number) => api.createChaptersBatch({ novelId, count }),
    onSuccess: ({ created }) => {
      setBatchError("");
      invalidate();
      onNotice(`已批量新建 ${created} 章。去「大纲」页逐章填细纲，填完再写正文。`);
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteChapter({ id }),
    onSuccess: () => {
      setConfirmDeleteId(null);
      invalidate();
    },
    onError,
  });

  return (
    <section aria-label="章节" className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
      <h2 className="mb-2 font-serif text-base font-bold">
        章节 <span className="text-sm font-normal text-[var(--dim)]">共 {chapters.length} 章</span>
      </h2>
      {loading ? (
        <p className="text-sm text-[var(--dim)]">加载中…</p>
      ) : chapters.length === 0 ? (
        <p className="text-sm text-[var(--dim)]">还没有章节，在下面新建第一章。</p>
      ) : (
        <ol className="max-h-[50vh] space-y-1 overflow-y-auto pr-1 lg:max-h-[calc(100vh-420px)]">
          {chapters.map((c, i) => (
            <li
              key={c.id}
              className={`rounded-[var(--radius)] px-2 py-1.5 ${
                c.id === currentId ? "bg-[var(--surface-alt)]" : ""
              }`}
            >
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onSelect(c.id)}
                  aria-current={c.id === currentId ? "true" : undefined}
                  className="min-w-0 flex-1 text-left"
                >
                  <span className="block truncate text-sm font-medium">
                    第{i + 1}章 {c.title}
                  </span>
                  <span className="block text-xs text-[var(--dim)]">
                    <span style={{ color: statusColor(c.status) }}>{c.status}</span>
                    {" · "}
                    {c.wordCount.toLocaleString()} 字
                    {" · "}
                    {c.outline.trim() ? (
                      <span style={{ color: "var(--accent)" }}>
                        细纲 {countWords(c.outline).toLocaleString()} 字
                      </span>
                    ) : (
                      <span style={{ color: "var(--vermillion)" }}>缺细纲</span>
                    )}
                    {c.emotionPhase !== "未规划" && (
                      <>
                        {" · "}
                        <span
                          style={{
                            color: emotionPhaseColor(c.emotionPhase),
                            fontWeight: c.emotionPhase === "爽" ? 700 : undefined,
                          }}
                        >
                          {emotionLabel(c.emotionPhase, c.emotionValue)}
                        </span>
                      </>
                    )}
                  </span>
                  {c.plotLineIds.length > 0 && (
                    <span className="mt-0.5 flex flex-wrap gap-1">
                      {plotLines
                        .filter((p) => c.plotLineIds.includes(p.id))
                        .map((p) => (
                          <span
                            key={p.id}
                            className="inline-block max-w-full truncate rounded-full bg-[var(--surface)] px-1.5 py-px text-[11px]"
                            style={{ color: plotLineKindColor(p.kind) }}
                          >
                            {p.kind}·{p.title}
                          </span>
                        ))}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  aria-label={`上移第${i + 1}章 ${c.title}`}
                  className="px-1.5 text-[var(--dim)] disabled:opacity-30"
                  disabled={i === 0 || move.isPending}
                  onClick={() => move.mutate({ id: c.id, direction: "up" })}
                >
                  ↑
                </button>
                <button
                  type="button"
                  aria-label={`下移第${i + 1}章 ${c.title}`}
                  className="px-1.5 text-[var(--dim)] disabled:opacity-30"
                  disabled={i === chapters.length - 1 || move.isPending}
                  onClick={() => move.mutate({ id: c.id, direction: "down" })}
                >
                  ↓
                </button>
                <button
                  type="button"
                  aria-label={`删除第${i + 1}章 ${c.title}`}
                  className="px-1.5 text-[var(--vermillion)]"
                  onClick={() =>
                    setConfirmDeleteId(confirmDeleteId === c.id ? null : c.id)
                  }
                >
                  删
                </button>
              </div>
              {confirmDeleteId === c.id && (
                <div className="mt-1 flex items-center gap-2 text-xs">
                  <span className="text-[var(--vermillion)]">删除本章正文？不可恢复。</span>
                  <button
                    type="button"
                    className="rounded border border-[var(--vermillion)] px-2 py-1 text-[var(--vermillion)]"
                    disabled={remove.isPending}
                    onClick={() => remove.mutate(c.id)}
                  >
                    确认删除
                  </button>
                  <button type="button" className="px-2 py-1" onClick={() => setConfirmDeleteId(null)}>
                    取消
                  </button>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      <form
        className="mt-3 border-t border-[var(--border)] pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          const title =
            newTitle.trim() || `第${chapters.length + 1}章`;
          create.mutate(title);
        }}
      >
        <label htmlFor="new-chapter-title" className={labelCls}>新章标题（留空自动命名）</label>
        <div className="flex gap-2">
          <input
            id="new-chapter-title"
            {...FIELDS.createChapter.title}
            required={false}
            className={inputCls}
            value={newTitle}
            onChange={(e) => {
              setNewTitle(e.target.value);
              setTitleError("");
            }}
            placeholder={`第${chapters.length + 1}章`}
          />
          <button type="submit" className={`${primaryBtnCls} shrink-0`} disabled={create.isPending}>
            ＋ 新章
          </button>
        </div>
        {titleError && <p role="alert" className="mt-1 text-sm text-[var(--vermillion)]">{titleError}</p>}
      </form>
      <form
        className="mt-3 border-t border-[var(--border)] pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          const count = Number(batchCount);
          if (!Number.isInteger(count) || count < 1 || count > 100) {
            setBatchError("填 1–100 之间的整数");
            return;
          }
          batchCreate.mutate(count);
        }}
      >
        <label htmlFor="batch-chapter-count" className={labelCls}>
          批量建章（先建章填细纲，再写正文）
        </label>
        <div className="flex gap-2">
          <input
            id="batch-chapter-count"
            {...FIELDS.createChaptersBatch.count}
            className={inputCls}
            inputMode="numeric"
            value={batchCount}
            onChange={(e) => {
              setBatchCount(e.target.value.replace(/[^\d]/g, ""));
              setBatchError("");
            }}
            placeholder="10"
          />
          <button type="submit" className={`${btnCls} shrink-0`} disabled={batchCreate.isPending}>
            {batchCreate.isPending ? "建章中…" : "批量建章"}
          </button>
        </div>
        {batchError && <p role="alert" className="mt-1 text-sm text-[var(--vermillion)]">{batchError}</p>}
      </form>
    </section>
  );
}

function ChapterEditor({
  draft,
  chapterIndex,
  saveState,
  onEdit,
  onSave,
  saving,
  plotLines,
  chapterPlotLineIds,
  emotionPhase,
  emotionValue,
  emotionNote,
  invalidate,
  onError,
  onOpenPlotLines,
  onOpenEmotion,
  contrastGroups,
  contrastMilestones,
  onOpenContrast,
}: {
  draft: ChapterDraft;
  chapterIndex: number;
  saveState: "idle" | "dirty" | "saving" | "saved" | "error";
  onEdit: (patch: Partial<ChapterDraft>) => void;
  onSave: () => void;
  saving: boolean;
  plotLines: PlotLine[];
  chapterPlotLineIds: number[];
  emotionPhase: EmotionPhase;
  emotionValue: number | null;
  emotionNote: string;
  invalidate: () => void;
  onError: (e: Error) => void;
  onOpenPlotLines: () => void;
  onOpenEmotion: () => void;
  contrastGroups: ContrastGroup[];
  contrastMilestones: ContrastMilestone[];
  onOpenContrast: () => void;
}) {
  const [showOutline, setShowOutline] = useState(true);
  const setLines = useMutation({
    mutationFn: (plotLineIds: number[]) =>
      api.setChapterPlotLines({ chapterId: draft.id, plotLineIds }),
    onSuccess: invalidate,
    onError,
  });
  const toggleLine = (id: number) => {
    const next = chapterPlotLineIds.includes(id)
      ? chapterPlotLineIds.filter((x) => x !== id)
      : [...chapterPlotLineIds, id];
    setLines.mutate(next);
  };
  const [localEmotionValue, setLocalEmotionValue] = useState<number>(
    emotionValue ?? 0,
  );
  const [localEmotionNote, setLocalEmotionNote] = useState(emotionNote);
  const [emotionChapterId, setEmotionChapterId] = useState(draft.id);
  if (emotionChapterId !== draft.id) {
    setEmotionChapterId(draft.id);
    setLocalEmotionValue(emotionValue ?? 0);
    setLocalEmotionNote(emotionNote);
  }
  const saveEmotion = useMutation({
    mutationFn: (args: { phase: EmotionPhase; value: number | null; note: string }) =>
      api.setChapterEmotion({ chapterId: draft.id, ...args }),
    onSuccess: invalidate,
    onError,
  });
  const words = countWords(draft.content);
  const saveLabel =
    saveState === "saving"
      ? "保存中…"
      : saveState === "dirty"
        ? "未保存（停笔后自动保存）"
        : saveState === "saved"
          ? "已保存"
          : saveState === "error"
            ? "保存失败，请点保存重试"
            : "";

  return (
    <article className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-serif text-sm text-[var(--dim)]">第{chapterIndex + 1}章</span>
        <input
          aria-label="章名" {...FIELDS.updateChapter.title}
          className="min-w-0 flex-1 border-b border-transparent bg-transparent font-serif text-2xl font-bold outline-none focus:border-[var(--accent)]"
          value={draft.title}
          onChange={(e) => onEdit({ title: e.target.value })}
          placeholder="章名"
        />
        <select
          aria-label="章节状态"
          className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm"
          value={draft.status}
          onChange={(e) =>
            onEdit({ status: e.target.value as ChapterMeta["status"] })
          }
        >
          {CHAPTER_STATUSES.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--dim)]">
        <span>本章 {words.toLocaleString()} 字</span>
        {saveLabel && (
          <span role="status" style={saveState === "error" ? { color: "var(--vermillion)" } : undefined}>
            {saveLabel}
          </span>
        )}
        <span className="ml-auto flex gap-2">
          <button
            type="button"
            className={btnCls}
            aria-expanded={showOutline}
            onClick={() => setShowOutline((v) => !v)}
          >
            {showOutline ? "收起细纲" : "展开细纲"}
          </button>
          <button type="button" className={primaryBtnCls} disabled={saving} onClick={onSave}>
            保存
          </button>
        </span>
      </div>

      {showOutline && (
        <div className="mt-4 space-y-3">
          <div>
            <div className="flex flex-wrap items-baseline gap-x-3">
              <label htmlFor="chapter-outline" className={labelCls}>
                本章细纲（先填细纲再写正文，会拼进 AI 提示词）
              </label>
              {draft.outline.trim() ? (
                <span className="text-xs text-[var(--dim)]">
                  细纲 {countWords(draft.outline).toLocaleString()} 字
                </span>
              ) : (
                <span className="text-xs font-medium" style={{ color: "var(--vermillion)" }}>
                  本章缺细纲
                </span>
              )}
              <button
                type="button"
                className="ml-auto text-xs text-[var(--accent)] underline"
                onClick={() =>
                  onEdit({
                    outline: draft.outline.trim()
                      ? `${draft.outline.trim()}\n\n${CHAPTER_OUTLINE_TEMPLATE}`
                      : CHAPTER_OUTLINE_TEMPLATE,
                  })
                }
              >
                插入细纲模板
              </button>
            </div>
            <textarea
              id="chapter-outline" {...FIELDS.updateChapter.outline}
              className={inputCls}
              rows={8}
              value={draft.outline}
              onChange={(e) => onEdit({ outline: e.target.value })}
              placeholder="本章目标、开场钩子、场景推进、冲突升级、人物变化、伏笔埋设/回收、结尾钩子…"
            />
          </div>
          <div>
            <label htmlFor="chapter-summary" className={labelCls}>
              本章摘要（写完后补，供后续章节的「前文摘要」）
            </label>
            <textarea
              id="chapter-summary" {...FIELDS.updateChapter.summary}
              className={inputCls}
              rows={3}
              value={draft.summary}
              onChange={(e) => onEdit({ summary: e.target.value })}
              placeholder="三五句话记清本章发生了什么、埋了什么…"
            />
          </div>
        </div>
      )}

      <div className="mt-4">
        <p className={labelCls}>本章推进的剧情线（点选，会拼进 AI 提示词）</p>
        {plotLines.length === 0 ? (
          <p className="text-sm text-[var(--dim)]">
            还没有剧情线。
            <button type="button" className="text-[var(--accent)] underline" onClick={onOpenPlotLines}>
              去定主线 / 支线 / 隐藏线
            </button>
            ，再回来标注本章推进哪几条。
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {PLOT_LINE_KINDS.flatMap((kind) =>
              plotLines
                .filter((p) => p.kind === kind)
                .map((p) => {
                  const active = chapterPlotLineIds.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      aria-pressed={active}
                      aria-label={`本章${active ? "不再推进" : "推进"}${p.kind} ${p.title}`}
                      disabled={setLines.isPending}
                      onClick={() => toggleLine(p.id)}
                      className="rounded-full border px-2.5 py-1 text-xs disabled:opacity-50"
                      style={
                        active
                          ? {
                              borderColor: plotLineKindColor(p.kind),
                              color: plotLineKindColor(p.kind),
                              background: "var(--surface-alt)",
                              fontWeight: 600,
                            }
                          : {
                              borderColor: "var(--border)",
                              color: "var(--dim)",
                            }
                      }
                    >
                      {active ? "✓ " : ""}
                      {p.kind}·{p.title}
                    </button>
                  );
                }),
            )}
          </div>
        )}
      </div>

      <div className="mt-4 rounded-[var(--radius)] bg-[var(--surface-alt)] px-3 py-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <p className="text-sm font-medium">
            本章情绪 · 先抑后扬
            <span
              className="ml-2 font-bold"
              style={{ color: emotionPhaseColor(emotionPhase) }}
            >
              {emotionLabel(emotionPhase, emotionValue)}
            </span>
          </p>
          <button
            type="button"
            className="ml-auto text-xs text-[var(--accent)] underline"
            onClick={onOpenEmotion}
          >
            看全书情绪曲线
          </button>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="本章情绪阶段">
          {EMOTION_PHASES.map((phase) => {
            const active = emotionPhase === phase;
            return (
              <button
                key={phase}
                type="button"
                aria-pressed={active}
                aria-label={`本章情绪设为${phase}`}
                disabled={saveEmotion.isPending}
                onClick={() => {
                  const value = EMOTION_DEFAULT_VALUE[phase];
                  setLocalEmotionValue(value);
                  saveEmotion.mutate({ phase, value, note: localEmotionNote });
                }}
                className="rounded-full border px-3 py-1 text-sm disabled:opacity-50"
                style={
                  active
                    ? {
                        borderColor: emotionPhaseColor(phase),
                        color: emotionPhaseColor(phase),
                        background: "var(--surface)",
                        fontWeight: 700,
                      }
                    : { borderColor: "var(--border)", color: "var(--dim)" }
                }
              >
                {phase}
              </button>
            );
          })}
          {emotionPhase !== "未规划" && (
            <button
              type="button"
              aria-label="清除本章情绪规划"
              disabled={saveEmotion.isPending}
              onClick={() =>
                saveEmotion.mutate({ phase: "未规划", value: null, note: localEmotionNote })
              }
              className="rounded-full border border-[var(--border)] px-3 py-1 text-sm text-[var(--dim)] disabled:opacity-50"
            >
              未规划
            </button>
          )}
        </div>
        {emotionPhase !== "未规划" && (
          <>
            <p className="mt-2 text-xs text-[var(--dim)]">
              {EMOTION_PHASE_HINTS[emotionPhase as PlannedEmotionPhase]}
            </p>
            <div className="mt-2 flex items-center gap-3">
              <span className="shrink-0 text-xs" style={{ color: "var(--vermillion)" }}>
                抑 -5
              </span>
              <input
                aria-label="本章抑扬值"
                type="range"
                min={-5}
                max={5}
                step={1}
                className="min-w-0 flex-1 accent-[var(--accent)]"
                value={localEmotionValue}
                onChange={(e) => setLocalEmotionValue(Number(e.target.value))}
              />
              <span className="shrink-0 text-xs" style={{ color: "var(--accent)" }}>
                爽 +5
              </span>
              <span className="w-10 shrink-0 text-right font-serif text-base font-bold">
                {localEmotionValue > 0 ? "+" : ""}
                {localEmotionValue}
              </span>
            </div>
            <div className="mt-2 flex gap-2">
              <input
                aria-label="本章情绪备注"
                {...FIELDS.setChapterEmotion.note}
                className={inputCls}
                value={localEmotionNote}
                onChange={(e) => setLocalEmotionNote(e.target.value)}
                placeholder={
                  emotionPhase === "抑" || emotionPhase === "蓄"
                    ? "憋屈点：谁打压、读者恨什么、只给什么小希望…"
                    : "爽点：如何打脸/收获、围观者反应、实际得到什么…"
                }
              />
              <button
                type="button"
                className={`${btnCls} shrink-0`}
                disabled={saveEmotion.isPending}
                onClick={() =>
                  saveEmotion.mutate({
                    phase: emotionPhase,
                    value: localEmotionValue,
                    note: localEmotionNote,
                  })
                }
              >
                {saveEmotion.isPending ? "保存中…" : "保存情绪"}
              </button>
            </div>
          </>
        )}
      </div>

      <div className="mt-4 rounded-[var(--radius)] border border-[var(--border)] px-3 py-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <p className="text-sm font-medium">本章对照 · 主角↔反派双线成长</p>
          <button
            type="button"
            className="ml-auto text-xs text-[var(--accent)] underline"
            onClick={onOpenContrast}
          >
            看双线成长曲线
          </button>
        </div>
        {contrastGroups.length === 0 ? (
          <p className="mt-1 text-sm text-[var(--dim)]">
            还没有对照组。主角的成长需要反派的成长对照——
            <button type="button" className="text-[var(--accent)] underline" onClick={onOpenContrast}>
              去定主角↔反派对照组
            </button>
            （镜像点、分叉点、双线同步成长）。
          </p>
        ) : (() => {
          const here = contrastMilestones.filter(
            (m) => m.chapterNum === chapterIndex + 1,
          );
          const next = contrastMilestones
            .filter((m) => m.chapterNum > chapterIndex + 1)
            .sort((a, b) => a.chapterNum - b.chapterNum)[0];
          if (here.length === 0)
            return (
              <p className="mt-1 text-sm text-[var(--dim)]">
                本章没有对照节点
                {next
                  ? `，下一个节点在第${next.chapterNum}章《${next.title}》[${next.eventKind}]。写本章时记得给反派留同步成长/暗中布局的笔墨，别让他掉线。`
                  : "，后面也没有排节点。去「对照」页铺双线成长阶段，别让反派掉线。"}
              </p>
            );
          return (
            <ul className="mt-2 space-y-2">
              {here.map((m) => {
                const g = contrastGroups.find((x) => x.id === m.groupId);
                if (!g) return null;
                return (
                  <li key={m.id} className="rounded-[var(--radius)] bg-[var(--surface-alt)] px-3 py-2 text-sm">
                    <p className="font-bold">
                      {g.title}《{m.title}》
                      <span className="ml-2" style={{ color: contrastEventColor(m.eventKind) }}>
                        {m.eventKind}
                      </span>
                      <span className="ml-2 text-xs font-normal text-[var(--dim)]">
                        {contrastGapLabel(g, m)}
                        {m.leftPower !== null && m.rightPower !== null &&
                          `（${m.leftPower} : ${m.rightPower}）`}
                      </span>
                    </p>
                    <p className="mt-1">
                      <span className="font-medium" style={{ color: "var(--accent)" }}>
                        {g.leftName || "主角方"}：
                      </span>
                      {m.leftGrowth || "（成长未填）"}
                    </p>
                    <p className="mt-0.5">
                      <span className="font-medium" style={{ color: "var(--vermillion)" }}>
                        {g.rightName || "反派方"}：
                      </span>
                      {m.rightGrowth || "（成长未填）"}
                    </p>
                    {m.note && <p className="mt-0.5 text-xs text-[var(--dim)]">{m.note}</p>}
                  </li>
                );
              })}
            </ul>
          );
        })()}
      </div>

      <label htmlFor="chapter-content" className="sr-only">章节正文</label>
      <textarea
        id="chapter-content" {...FIELDS.updateChapter.content}
        className="mt-4 min-h-[55vh] w-full resize-y rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-4 py-4 font-serif text-[17px] leading-[1.9] text-[var(--text)] outline-none focus:border-[var(--accent)] lg:min-h-[calc(100vh-380px)]"
        value={draft.content}
        onChange={(e) => onEdit({ content: e.target.value })}
        placeholder="从这里开始写正文…（停笔约 1.5 秒后自动保存）"
      />
    </article>
  );
}

function OutlinePanel({
  novel,
  chapters,
  plotLines,
  currentChapterId,
  invalidate,
  onError,
  onJumpChapter,
  onOutlineSaved,
}: {
  novel: Novel;
  chapters: ChapterMeta[];
  plotLines: PlotLine[];
  currentChapterId: number | undefined;
  invalidate: () => void;
  onError: (e: Error) => void;
  onJumpChapter: (id: number) => void;
  onOutlineSaved: (id: number, outline: string) => void;
}) {
  const [outline, setOutline] = useState(novel.outline);
  const [volumeOutline, setVolumeOutline] = useState(novel.volumeOutline);
  const [loadedId, setLoadedId] = useState(novel.id);
  const [saved, setSaved] = useState(false);
  const [editingChapterId, setEditingChapterId] = useState<number | null>(null);
  const [chapterOutlineDraft, setChapterOutlineDraft] = useState("");
  const [savedChapterId, setSavedChapterId] = useState<number | null>(null);
  if (loadedId !== novel.id) {
    setLoadedId(novel.id);
    setOutline(novel.outline);
    setVolumeOutline(novel.volumeOutline);
    setSaved(false);
    setEditingChapterId(null);
    setSavedChapterId(null);
  }

  const saveOutline = useMutation({
    // 书名等设定在「设定」页编辑，这里原样带上当前值，避免覆盖。
    mutationFn: () =>
      api.updateNovel({
        id: novel.id,
        title: novel.title,
        genre: novel.genre,
        status: novel.status,
        synopsis: novel.synopsis,
        outline,
        volumeOutline,
        styleNotes: novel.styleNotes,
      }),
    onSuccess: () => {
      setSaved(true);
      invalidate();
    },
    onError,
  });
  const saveChapterOutline = useMutation({
    mutationFn: (args: { id: number; outline: string }) =>
      api.updateChapterOutline(args),
    onSuccess: (_data, args) => {
      setSavedChapterId(args.id);
      setEditingChapterId(null);
      onOutlineSaved(args.id, args.outline);
      invalidate();
    },
    onError,
  });

  const withOutline = chapters.filter((c) => c.outline.trim()).length;
  const missing = chapters.filter((c) => !c.outline.trim());
  const coverage = chapters.length
    ? Math.round((withOutline / chapters.length) * 100)
    : 0;

  return (
    <section
      aria-label="完整大纲与每章细纲"
      className="space-y-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
    >
      <div>
        <h2 className="font-serif text-base font-bold">完整大纲</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          {outline.trim()
            ? `已填 ${countWords(outline).toLocaleString()} 字。`
            : "还没填。先把全书主线、分卷、人物弧光、伏笔回收和结局定下来，再逐章填细纲。"}
        </p>
        <label htmlFor="full-outline" className="sr-only">完整大纲</label>
        <textarea
          id="full-outline" {...FIELDS.updateNovel.outline}
          className={`${inputCls} mt-2`}
          rows={14}
          value={outline}
          onChange={(e) => {
            setOutline(e.target.value);
            setSaved(false);
          }}
          placeholder="核心卖点、主线、分卷规划、人物弧光、伏笔总表、结局…"
        />
        {!outline.trim() && (
          <button
            type="button"
            className="mt-1 text-xs text-[var(--accent)] underline"
            onClick={() => {
              setOutline(FULL_OUTLINE_TEMPLATE);
              setSaved(false);
            }}
          >
            插入完整大纲模板
          </button>
        )}
      </div>
      <div>
        <label htmlFor="volume-outline" className={labelCls}>
          卷纲（每一卷的目标、高潮与卷末钩子）
        </label>
        <textarea
          id="volume-outline" {...FIELDS.updateNovel.volumeOutline}
          className={inputCls}
          rows={7}
          value={volumeOutline}
          onChange={(e) => {
            setVolumeOutline(e.target.value);
            setSaved(false);
          }}
          placeholder="第一卷（第1-30章）：…&#10;第二卷（第31-60章）：…"
        />
      </div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          className={primaryBtnCls}
          disabled={saveOutline.isPending}
          onClick={() => saveOutline.mutate()}
        >
          {saveOutline.isPending ? "保存中…" : "保存大纲"}
        </button>
        {saved && (
          <span role="status" className="text-sm text-[var(--dim)]">已保存</span>
        )}
      </div>

      <div className="border-t border-[var(--border)] pt-4">
        <h2 className="font-serif text-base font-bold">每章细纲</h2>
        {chapters.length === 0 ? (
          <p className="mt-1 text-sm text-[var(--dim)]">
            还没有章节。在左侧「章节」里批量建章（例如先建 10 章），再回到这里逐章填细纲。
          </p>
        ) : (
          <>
            <p className="mt-1 text-sm text-[var(--dim)]">
              已填细纲 {withOutline}/{chapters.length} 章（{coverage}%）
              {missing.length > 0 && (
                <span style={{ color: "var(--vermillion)" }}>
                  {" "}· {missing.length} 章缺细纲
                </span>
              )}
            </p>
            <div
              className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--surface-alt)]"
              role="progressbar"
              aria-label="细纲覆盖率"
              aria-valuenow={coverage}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className="h-full rounded-full"
                style={{
                  width: `${coverage}%`,
                  background:
                    coverage === 100 ? "var(--accent)" : "var(--gold)",
                }}
              />
            </div>
            <ol className="mt-3 space-y-2">
              {chapters.map((c, i) => {
                const editing = editingChapterId === c.id;
                return (
                  <li
                    key={c.id}
                    className={`rounded-[var(--radius)] border px-3 py-2 ${
                      c.id === currentChapterId
                        ? "border-[var(--accent)]"
                        : "border-[var(--border)]"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <button
                        type="button"
                        className="min-w-0 flex-1 truncate text-left text-sm font-medium"
                        onClick={() => onJumpChapter(c.id)}
                      >
                        第{i + 1}章 {c.title}
                      </button>
                      {c.outline.trim() ? (
                        <span className="text-xs" style={{ color: "var(--accent)" }}>
                          细纲 {countWords(c.outline).toLocaleString()} 字
                        </span>
                      ) : (
                        <span className="text-xs font-medium" style={{ color: "var(--vermillion)" }}>
                          缺细纲
                        </span>
                      )}
                      <button
                        type="button"
                        aria-label={`${editing ? "收起" : "编辑"}第${i + 1}章细纲`}
                        aria-expanded={editing}
                        className={`${btnCls} px-2 py-1 text-xs`}
                        onClick={() => {
                          if (editing) {
                            setEditingChapterId(null);
                          } else {
                            setEditingChapterId(c.id);
                            setChapterOutlineDraft(c.outline);
                            setSavedChapterId(null);
                          }
                        }}
                      >
                        {editing ? "收起" : c.outline.trim() ? "编辑细纲" : "填细纲"}
                      </button>
                    </div>
                    {c.plotLineIds.length > 0 && (
                      <p className="mt-1 flex flex-wrap gap-1">
                        {plotLines
                          .filter((p) => c.plotLineIds.includes(p.id))
                          .map((p) => (
                            <span
                              key={p.id}
                              className="inline-block max-w-full truncate rounded-full bg-[var(--surface-alt)] px-1.5 py-px text-[11px]"
                              style={{ color: plotLineKindColor(p.kind) }}
                            >
                              {p.kind}·{p.title}
                            </span>
                          ))}
                      </p>
                    )}
                    {!editing && c.outline.trim() && (
                      <p className="mt-1 line-clamp-2 whitespace-pre-wrap text-xs text-[var(--dim)]">
                        {c.outline.trim()}
                      </p>
                    )}
                    {!editing && savedChapterId === c.id && (
                      <p role="status" className="mt-1 text-xs text-[var(--dim)]">
                        细纲已保存
                      </p>
                    )}
                    {editing && (
                      <div className="mt-2">
                        <label htmlFor={`chapter-outline-${c.id}`} className="sr-only">
                          第{i + 1}章细纲
                        </label>
                        <textarea
                          id={`chapter-outline-${c.id}`}
                          {...FIELDS.updateChapterOutline.outline}
                          className={inputCls}
                          rows={8}
                          value={chapterOutlineDraft}
                          onChange={(e) => setChapterOutlineDraft(e.target.value)}
                          placeholder="本章目标、开场钩子、场景推进、冲突升级、人物变化、伏笔、结尾钩子…"
                        />
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            className={primaryBtnCls}
                            disabled={saveChapterOutline.isPending}
                            onClick={() =>
                              saveChapterOutline.mutate({
                                id: c.id,
                                outline: chapterOutlineDraft,
                              })
                            }
                          >
                            {saveChapterOutline.isPending ? "保存中…" : "保存本章细纲"}
                          </button>
                          <button
                            type="button"
                            className="text-xs text-[var(--accent)] underline"
                            onClick={() =>
                              setChapterOutlineDraft((d) =>
                                d.trim()
                                  ? `${d.trim()}\n\n${CHAPTER_OUTLINE_TEMPLATE}`
                                  : CHAPTER_OUTLINE_TEMPLATE,
                              )
                            }
                          >
                            插入细纲模板
                          </button>
                          <button
                            type="button"
                            className={btnCls}
                            onClick={() => setEditingChapterId(null)}
                          >
                            取消
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          </>
        )}
      </div>
    </section>
  );
}

function PlotLinesPanel({
  novelId,
  items,
  chapters,
  invalidate,
  onError,
  onJumpChapter,
}: {
  novelId: number;
  items: PlotLine[];
  chapters: ChapterMeta[];
  invalidate: () => void;
  onError: (e: Error) => void;
  onJumpChapter: (id: number) => void;
}) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [kind, setKind] = useState<PlotLineKind>("主线");
  const [title, setTitle] = useState("");
  const [goal, setGoal] = useState("");
  const [detail, setDetail] = useState("");
  const [status, setStatus] = useState<(typeof PLOT_LINE_STATUSES)[number]>("未开始");
  const [startChapter, setStartChapter] = useState("");
  const [payoffChapter, setPayoffChapter] = useState("");
  const [lineCharacters, setLineCharacters] = useState("");
  const [titleError, setTitleError] = useState("");
  const formRef = useRef<HTMLFormElement>(null);

  const resetForm = (nextKind: PlotLineKind) => {
    setEditingId(null);
    setKind(nextKind);
    setTitle("");
    setGoal("");
    setDetail("");
    setStatus("未开始");
    setStartChapter("");
    setPayoffChapter("");
    setLineCharacters("");
    setTitleError("");
  };
  const scrollToForm = () => {
    requestAnimationFrame(() =>
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  };

  const save = useMutation({
    mutationFn: () =>
      api.savePlotLine({
        id: editingId,
        novelId,
        kind,
        title: title.trim(),
        goal,
        detail,
        status,
        startChapter,
        payoffChapter,
        characters: lineCharacters,
      }),
    onSuccess: () => {
      resetForm(kind);
      invalidate();
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deletePlotLine({ id }),
    onSuccess: invalidate,
    onError,
  });
  const move = useMutation({
    mutationFn: (args: { id: number; direction: "up" | "down" }) =>
      api.movePlotLine(args),
    onSuccess: invalidate,
    onError,
  });
  const quickStatus = useMutation({
    mutationFn: (p: PlotLine) =>
      api.savePlotLine({
        id: p.id,
        novelId,
        kind: p.kind,
        title: p.title,
        goal: p.goal,
        detail: p.detail,
        status: p.status === "已收束" ? "推进中" : "已收束",
        startChapter: p.startChapter,
        payoffChapter: p.payoffChapter,
        characters: p.characters,
      }),
    onSuccess: invalidate,
    onError,
  });

  const chapterIndexOf = (id: number) => chapters.findIndex((c) => c.id === id);
  const mainCount = items.filter((p) => p.kind === "主线").length;
  const activeCount = items.filter((p) => p.status === "推进中").length;

  const goalLabel =
    kind === "隐藏线"
      ? "真相（读者暂时不知道什么）"
      : kind === "主线"
        ? "核心目标（主角想要什么、阻碍是什么、最终如何解决）"
        : "支线目标（解决什么、和主线在哪里交汇）";
  const detailLabel =
    kind === "隐藏线"
      ? "埋设与揭晓节奏（前期露什么线索、如何误导、何时揭晓）"
      : "走向与关键节点（开启 → 推进 → 交汇 → 收束）";
  const payoffLabel = kind === "隐藏线" ? "计划揭晓" : "计划收束";

  return (
    <section
      aria-label="剧情线"
      className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
    >
      <p className="text-sm text-[var(--dim)]">
        主线是骨架，支线可以有多条，隐藏线埋真相。
        {items.length === 0
          ? "先定一条主线，再按需要加支线和隐藏线；在章节编辑器里标注每章推进哪几条，AI 组装时会自动带上。"
          : `共 ${items.length} 条${activeCount > 0 ? `，${activeCount} 条推进中` : ""}。在章节编辑器里标注每章推进哪几条，AI 组装时会自动带上。`}
      </p>
      {items.length > 0 && mainCount === 0 && (
        <p
          className="mt-2 rounded-[var(--radius)] bg-[var(--surface-alt)] px-3 py-2 text-sm"
          style={{ color: "var(--vermillion)" }}
        >
          还没有主线。先把主角的目标、阻碍与最终解决定下来，支线和隐藏线才有地方挂。
        </p>
      )}

      {PLOT_LINE_KINDS.map((groupKind) => {
        const group = items.filter((p) => p.kind === groupKind);
        return (
          <div key={groupKind} className="mt-4 border-t border-[var(--border)] pt-3">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h2
                className="font-serif text-base font-bold"
                style={{ color: plotLineKindColor(groupKind) }}
              >
                {groupKind}
                <span className="ml-1 text-sm font-normal text-[var(--dim)]">
                  {group.length} 条
                </span>
              </h2>
              <button
                type="button"
                className={`${btnCls} ml-auto px-2 py-1 text-xs`}
                onClick={() => {
                  resetForm(groupKind);
                  scrollToForm();
                }}
              >
                ＋ 新增{groupKind}
              </button>
            </div>
            <p className="mt-0.5 text-xs text-[var(--dim)]">
              {PLOT_LINE_KIND_HINTS[groupKind]}
            </p>
            {group.length === 0 ? (
              <p className="mt-2 text-sm text-[var(--dim)]">
                还没有{groupKind}，点「新增{groupKind}」添加。
              </p>
            ) : (
              <ul className="mt-2 space-y-3">
                {group.map((p, i) => {
                  const advancing = p.chapterIds
                    .map((id) => ({ id, index: chapterIndexOf(id) }))
                    .filter((x) => x.index >= 0)
                    .sort((a, b) => a.index - b.index);
                  return (
                    <li
                      key={p.id}
                      className={`border-b border-[var(--border)] pb-3 last:border-0 ${
                        p.status === "已放弃" ? "opacity-60" : ""
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="min-w-0 font-serif font-bold">
                          <span
                            className="mr-1.5 inline-block h-2 w-2 rounded-full align-middle"
                            style={{ background: plotLineKindColor(p.kind) }}
                            aria-hidden="true"
                          />
                          {p.title}
                          <span
                            className={`${chipCls} ml-2 font-sans font-normal`}
                            style={{ color: statusColor(p.status) }}
                          >
                            {p.kind === "隐藏线" && p.status === "已收束"
                              ? "已揭晓"
                              : p.status}
                          </span>
                        </p>
                        <span className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            aria-label={`上移${p.kind} ${p.title}`}
                            className="px-1 text-[var(--dim)] disabled:opacity-30"
                            disabled={i === 0 || move.isPending}
                            onClick={() => move.mutate({ id: p.id, direction: "up" })}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            aria-label={`下移${p.kind} ${p.title}`}
                            className="px-1 text-[var(--dim)] disabled:opacity-30"
                            disabled={i === group.length - 1 || move.isPending}
                            onClick={() => move.mutate({ id: p.id, direction: "down" })}
                          >
                            ↓
                          </button>
                          <ItemActions
                            label={`${p.kind} ${p.title}`}
                            deleting={remove.isPending}
                            onEdit={() => {
                              setEditingId(p.id);
                              setKind(p.kind);
                              setTitle(p.title);
                              setGoal(p.goal);
                              setDetail(p.detail);
                              setStatus(p.status);
                              setStartChapter(p.startChapter);
                              setPayoffChapter(p.payoffChapter);
                              setLineCharacters(p.characters);
                              setTitleError("");
                              scrollToForm();
                            }}
                            onDelete={() => remove.mutate(p.id)}
                          />
                        </span>
                      </div>
                      {(p.startChapter || p.payoffChapter || p.characters) && (
                        <p className="mt-1 text-xs text-[var(--dim)]">
                          {p.startChapter && <>起始：{p.startChapter}</>}
                          {p.startChapter && p.payoffChapter && " · "}
                          {p.payoffChapter && (
                            <>
                              {p.kind === "隐藏线" ? "计划揭晓" : "计划收束"}：
                              {p.payoffChapter}
                            </>
                          )}
                          {(p.startChapter || p.payoffChapter) && p.characters && " · "}
                          {p.characters && <>涉及人物：{p.characters}</>}
                        </p>
                      )}
                      {p.goal && (
                        <p className="mt-1 whitespace-pre-wrap text-sm">
                          <span className="text-[var(--dim)]">
                            {p.kind === "隐藏线" ? "真相：" : "目标："}
                          </span>
                          {p.goal}
                        </p>
                      )}
                      {p.detail && (
                        <p className="mt-1 whitespace-pre-wrap text-sm text-[var(--dim)]">
                          {p.detail}
                        </p>
                      )}
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {advancing.length > 0 ? (
                          <>
                            <span className="text-xs text-[var(--dim)]">推进章节：</span>
                            {advancing.map((x) => (
                              <button
                                key={x.id}
                                type="button"
                                aria-label={`跳到第${x.index + 1}章`}
                                className="rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-xs text-[var(--accent)] underline decoration-dotted underline-offset-2"
                                onClick={() => onJumpChapter(x.id)}
                              >
                                第{x.index + 1}章
                              </button>
                            ))}
                          </>
                        ) : (
                          p.status !== "已收束" &&
                          p.status !== "已放弃" && (
                            <span className="text-xs text-[var(--dim)]">
                              还没有章节标注推进这条线（在章节编辑器里点选）
                            </span>
                          )
                        )}
                        <button
                          type="button"
                          className="ml-auto text-xs text-[var(--accent)] underline"
                          disabled={quickStatus.isPending}
                          onClick={() => quickStatus.mutate(p)}
                        >
                          {p.status === "已收束"
                            ? p.kind === "隐藏线"
                              ? "改回未揭晓"
                              : "改回推进中"
                            : p.kind === "隐藏线"
                              ? "标记已揭晓"
                              : "标记已收束"}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}

      <form
        ref={formRef}
        className="mt-4 space-y-2 border-t border-[var(--border)] pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) {
            setTitleError("剧情线名不能为空");
            return;
          }
          save.mutate();
        }}
      >
        <p className="text-sm font-medium">
          {editingId ? `编辑${kind}` : `新增${kind}`}
        </p>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="line-kind" className={labelCls}>类型</label>
            <select
              id="line-kind"
              className={inputCls}
              value={kind}
              onChange={(e) => setKind(e.target.value as PlotLineKind)}
            >
              {PLOT_LINE_KINDS.map((k) => (
                <option key={k} value={k}>{k}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="line-status" className={labelCls}>状态</label>
            <select
              id="line-status"
              className={inputCls}
              value={status}
              onChange={(e) =>
                setStatus(e.target.value as (typeof PLOT_LINE_STATUSES)[number])
              }
            >
              {PLOT_LINE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {kind === "隐藏线" && s === "已收束" ? "已揭晓" : s}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="line-title" className={labelCls}>线名 *</label>
          <input
            id="line-title"
            {...FIELDS.savePlotLine.title}
            required={false}
            className={inputCls}
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setTitleError("");
            }}
            placeholder={
              kind === "主线"
                ? "例如：夺回被抢走的人生"
                : kind === "支线"
                  ? "例如：与师姐的感情线 / 宗门内斗线"
                  : "例如：师父其实是当年灭门的人"
            }
          />
        </div>
        {titleError && (
          <p role="alert" className="text-sm text-[var(--vermillion)]">{titleError}</p>
        )}
        <div>
          <label htmlFor="line-goal" className={labelCls}>{goalLabel}</label>
          <textarea
            id="line-goal"
            {...FIELDS.savePlotLine.goal}
            className={inputCls}
            rows={3}
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="line-detail" className={labelCls}>{detailLabel}</label>
          <textarea
            id="line-detail"
            {...FIELDS.savePlotLine.detail}
            className={inputCls}
            rows={5}
            value={detail}
            onChange={(e) => setDetail(e.target.value)}
          />
          <button
            type="button"
            className="mt-1 text-xs text-[var(--accent)] underline"
            onClick={() => {
              const t = PLOT_LINE_TEMPLATES[kind];
              setGoal((g) => (g.trim() ? `${g.trim()}\n\n${t.goal}` : t.goal));
              setDetail((d) => (d.trim() ? `${d.trim()}\n\n${t.detail}` : t.detail));
            }}
          >
            插入{kind}模板
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="line-start" className={labelCls}>起始章节</label>
            <input
              id="line-start"
              {...FIELDS.savePlotLine.startChapter}
              className={inputCls}
              value={startChapter}
              onChange={(e) => setStartChapter(e.target.value)}
              placeholder="第1章"
            />
          </div>
          <div>
            <label htmlFor="line-payoff" className={labelCls}>{payoffLabel}</label>
            <input
              id="line-payoff"
              {...FIELDS.savePlotLine.payoffChapter}
              className={inputCls}
              value={payoffChapter}
              onChange={(e) => setPayoffChapter(e.target.value)}
              placeholder={kind === "隐藏线" ? "第二卷末揭晓" : "第三卷末 / 第80章左右"}
            />
          </div>
        </div>
        <div>
          <label htmlFor="line-characters" className={labelCls}>涉及人物</label>
          <input
            id="line-characters"
            {...FIELDS.savePlotLine.characters}
            className={inputCls}
            value={lineCharacters}
            onChange={(e) => setLineCharacters(e.target.value)}
            placeholder="主角、师姐、反派…"
          />
        </div>
        <div className="flex gap-2">
          <button type="submit" className={primaryBtnCls} disabled={save.isPending}>
            {editingId ? `保存${kind}` : `添加${kind}`}
          </button>
          {editingId && (
            <button type="button" className={btnCls} onClick={() => resetForm(kind)}>
              取消编辑
            </button>
          )}
        </div>
      </form>
    </section>
  );
}

type EmotionIntensity = "轻抑快扬" | "标准" | "强抑强扬";

// 一轮先抑后扬的节拍：抑（逐章加深）→ 蓄 → 扬 → 爽（峰值）→ 余波。
function emotionCyclePattern(
  length: number,
  intensity: EmotionIntensity,
): { phase: PlannedEmotionPhase; value: number }[] {
  const start = intensity === "轻抑快扬" ? -1 : intensity === "强抑强扬" ? -3 : -2;
  const valley = intensity === "轻抑快扬" ? -3 : intensity === "强抑强扬" ? -5 : -4;
  const peak = intensity === "轻抑快扬" ? 4 : 5;
  const suppressCount = length <= 3 ? 1 : Math.round(length * 0.4);
  const aftermathCount = length >= 6 ? 1 : 0;
  const yangCount = length >= 9 ? 2 : 1;
  const chargeCount = Math.max(
    0,
    length - suppressCount - yangCount - 1 - aftermathCount,
  );
  const pattern: { phase: PlannedEmotionPhase; value: number }[] = [];
  for (let i = 0; i < suppressCount; i++) {
    const value =
      suppressCount === 1
        ? valley
        : Math.round(start + ((valley - start) * i) / (suppressCount - 1));
    pattern.push({ phase: "抑", value });
  }
  for (let i = 0; i < chargeCount; i++) {
    pattern.push({ phase: "蓄", value: -Math.min(2, chargeCount - 1 - i) });
  }
  for (let i = 0; i < yangCount; i++) {
    pattern.push({ phase: "扬", value: peak - 2 - (yangCount - 1 - i) });
  }
  pattern.push({ phase: "爽", value: peak });
  if (aftermathCount) pattern.push({ phase: "余波", value: 1 });
  return pattern;
}

function EmotionPanel({
  novelId,
  arcs,
  chapters,
  currentChapterId,
  invalidate,
  onError,
  onNotice,
  onJumpChapter,
}: {
  novelId: number;
  arcs: EmotionArc[];
  chapters: ChapterMeta[];
  currentChapterId: number | undefined;
  invalidate: () => void;
  onError: (e: Error) => void;
  onNotice: (msg: string) => void;
  onJumpChapter: (id: number) => void;
}) {
  // 一键套用周期
  const [startChapterId, setStartChapterId] = useState<number | null>(null);
  const [cycleLength, setCycleLength] = useState(5);
  const [cycles, setCycles] = useState("2");
  const [intensity, setIntensity] = useState<EmotionIntensity>("标准");
  const [cycleError, setCycleError] = useState("");

  // 情绪弧表单
  const [editingId, setEditingId] = useState<number | null>(null);
  const [pattern, setPattern] = useState<(typeof EMOTION_PATTERNS)[number]>("先抑后扬");
  const [title, setTitle] = useState("");
  const [suppress, setSuppress] = useState("");
  const [turning, setTurning] = useState("");
  const [payoff, setPayoff] = useState("");
  const [arcStatus, setArcStatus] =
    useState<(typeof EMOTION_ARC_STATUSES)[number]>("未开始");
  const [startChapter, setStartChapter] = useState("");
  const [payoffChapter, setPayoffChapter] = useState("");
  const [arcCharacters, setArcCharacters] = useState("");
  const [titleError, setTitleError] = useState("");
  const formRef = useRef<HTMLFormElement>(null);

  const resetForm = () => {
    setEditingId(null);
    setPattern("先抑后扬");
    setTitle("");
    setSuppress("");
    setTurning("");
    setPayoff("");
    setArcStatus("未开始");
    setStartChapter("");
    setPayoffChapter("");
    setArcCharacters("");
    setTitleError("");
  };
  const scrollToForm = () => {
    requestAnimationFrame(() =>
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  };

  const applyCycle = useMutation({
    mutationFn: (assignments: { chapterId: number; phase: PlannedEmotionPhase; value: number }[]) =>
      api.setChapterEmotionsBatch({ novelId, assignments }),
    onSuccess: ({ updated }) => {
      invalidate();
      onNotice(
        `已套用先抑后扬周期，共规划 ${updated} 章。去下面逐章表微调数值，在章节编辑器里给每章补憋屈点/爽点备注。`,
      );
    },
    onError,
  });
  const setOne = useMutation({
    mutationFn: (args: { chapterId: number; phase: EmotionPhase; value: number | null; note: string }) =>
      api.setChapterEmotion(args),
    onSuccess: invalidate,
    onError,
  });
  const saveArc = useMutation({
    mutationFn: () =>
      api.saveEmotionArc({
        id: editingId,
        novelId,
        pattern,
        title: title.trim(),
        suppress,
        turning,
        payoff,
        status: arcStatus,
        startChapter,
        payoffChapter,
        characters: arcCharacters,
      }),
    onSuccess: () => {
      resetForm();
      invalidate();
    },
    onError,
  });
  const removeArc = useMutation({
    mutationFn: (id: number) => api.deleteEmotionArc({ id }),
    onSuccess: invalidate,
    onError,
  });
  const moveArc = useMutation({
    mutationFn: (args: { id: number; direction: "up" | "down" }) =>
      api.moveEmotionArc(args),
    onSuccess: invalidate,
    onError,
  });
  const advanceArc = useMutation({
    mutationFn: (a: EmotionArc) => {
      const order = ["未开始", "抑中", "蓄力中", "已扬"] as const;
      const idx = order.indexOf(a.status as (typeof order)[number]);
      const next =
        a.status === "已放弃"
          ? "未开始"
          : idx >= 0 && idx < order.length - 1
            ? (order[idx + 1] as (typeof EMOTION_ARC_STATUSES)[number])
            : "抑中";
      return api.saveEmotionArc({
        id: a.id,
        novelId,
        pattern: a.pattern,
        title: a.title,
        suppress: a.suppress,
        turning: a.turning,
        payoff: a.payoff,
        status: next,
        startChapter: a.startChapter,
        payoffChapter: a.payoffChapter,
        characters: a.characters,
      });
    },
    onSuccess: invalidate,
    onError,
  });

  // 诊断
  const planned = chapters.filter((c) => c.emotionPhase !== "未规划");
  const suppressCount = chapters.filter((c) => c.emotionPhase === "抑").length;
  const payoffCount = chapters.filter(
    (c) => c.emotionPhase === "扬" || c.emotionPhase === "爽",
  ).length;
  const streakOf = (phase: EmotionPhase) => {
    let best = 0;
    let bestStart = -1;
    let run = 0;
    let runStart = 0;
    chapters.forEach((c, i) => {
      if (c.emotionPhase === phase) {
        if (run === 0) runStart = i;
        run += 1;
        if (run > best) {
          best = run;
          bestStart = runStart;
        }
      } else {
        run = 0;
      }
    });
    return { length: best, start: bestStart };
  };
  const suppressStreak = streakOf("抑");
  const flatStreak = streakOf("平");
  const firstPlanned = chapters.findIndex((c) => c.emotionPhase !== "未规划");
  const lastPlanned =
    chapters.length -
    1 -
    [...chapters].reverse().findIndex((c) => c.emotionPhase !== "未规划");
  let maxNoPayoff = 0;
  if (firstPlanned >= 0) {
    let run = 0;
    for (let i = firstPlanned; i <= lastPlanned; i++) {
      const phase = chapters[i]?.emotionPhase;
      run = phase === "扬" || phase === "爽" ? 0 : run + 1;
      maxNoPayoff = Math.max(maxNoPayoff, run);
    }
  }
  const warnings: string[] = [];
  if (chapters.length === 0) {
    warnings.push("还没有章节。先批量建章，再回来套用先抑后扬周期排情绪。");
  } else if (planned.length === 0) {
    warnings.push("逐章情绪还没规划。用下面「一键套用先抑后扬周期」先排一版，再逐章微调。");
  } else {
    if (planned.length < chapters.length)
      warnings.push(
        `还有 ${chapters.length - planned.length} 章情绪未规划，曲线上有断点。`,
      );
    if (suppressStreak.length >= 4)
      warnings.push(
        `连抑 ${suppressStreak.length} 章（第${suppressStreak.start + 1}–${suppressStreak.start + suppressStreak.length}章）：抑太久读者会弃。中间塞一章小扬/小希望，或把爽点提前。`,
      );
    if (payoffCount === 0 && planned.length >= 3)
      warnings.push("只有抑、没有扬：先抑后扬的「扬」还没落地，读者等不到爽点。");
    if (suppressCount > 0 && payoffCount > 0 && suppressCount > payoffCount * 3)
      warnings.push(
        `抑扬比 ${suppressCount}:${payoffCount}，抑得太多、扬得太少。加扬/爽章，或缩短抑的章节。`,
      );
    if (maxNoPayoff >= 8)
      warnings.push(`最长 ${maxNoPayoff} 章没有扬/爽，爽点间隔太长，中间加一轮小先抑后扬。`);
    if (flatStreak.length >= 3)
      warnings.push(
        `连平 ${flatStreak.length} 章（第${flatStreak.start + 1}–${flatStreak.start + flatStreak.length}章）：过渡章连排会掉追读，合并或改成抑/蓄。`,
      );
  }
  if (chapters.length > 0 && arcs.length === 0)
    warnings.push("还没有情绪弧。逐章数值是节拍，情绪弧是每一轮「谁打压→如何打脸」的具体内容，两样都要有。");

  // 曲线几何
  const W = 640;
  const H = 190;
  const padL = 34;
  const padR = 14;
  const padT = 16;
  const padB = 26;
  const xOf = (i: number) =>
    chapters.length <= 1
      ? padL + (W - padL - padR) / 2
      : padL + (i * (W - padL - padR)) / (chapters.length - 1);
  const yOf = (v: number) => padT + ((5 - v) / 10) * (H - padT - padB);

  // 套用周期预览
  const foundStart = chapters.findIndex((c) => c.id === startChapterId);
  const startIndex = foundStart >= 0 ? foundStart : 0;
  const cycleCount = Math.min(20, Math.max(1, Number(cycles) || 1));
  const cyclePattern = emotionCyclePattern(cycleLength, intensity);
  const affected = chapters.slice(startIndex, startIndex + cycleLength * cycleCount);
  const overwriteCount = affected.filter((c) => c.emotionPhase !== "未规划").length;

  return (
    <section
      aria-label="情绪规划"
      className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
    >
      <p className="text-sm text-[var(--dim)]">
        先抑后扬：先让读者憋屈、恨打压者（抑），蓄满期待（蓄），再当场打脸/收获（扬、爽），
        最后清点收获抛新钩子（余波）。抑扬值 -5 最憋屈，+5 最爽。
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
        <span className={chipCls}>
          已规划 {planned.length}/{chapters.length} 章
        </span>
        <span className={chipCls} style={{ color: "var(--vermillion)" }}>
          抑 {suppressCount} 章
        </span>
        <span className={chipCls} style={{ color: "var(--accent)" }}>
          扬/爽 {payoffCount} 章
        </span>
        <span className={chipCls}>情绪弧 {arcs.length} 条</span>
        {suppressStreak.length > 0 && (
          <span
            className={chipCls}
            style={suppressStreak.length >= 4 ? { color: "var(--vermillion)" } : undefined}
          >
            最长连抑 {suppressStreak.length} 章
          </span>
        )}
      </div>

      {warnings.length > 0 ? (
        <ul className="mt-3 space-y-1.5">
          {warnings.map((w) => (
            <li
              key={w}
              className="rounded-[var(--radius)] bg-[var(--surface-alt)] px-3 py-2 text-sm"
              style={{ color: "var(--vermillion)" }}
            >
              {w}
            </li>
          ))}
        </ul>
      ) : (
        <p
          className="mt-3 rounded-[var(--radius)] bg-[var(--surface-alt)] px-3 py-2 text-sm"
          style={{ color: "var(--accent)" }}
        >
          情绪节奏健康：每章都有节拍，没有连抑太久或爽点间隔太长。
        </p>
      )}

      {chapters.length > 0 && (
        <div className="mt-4">
          <h2 className="font-serif text-base font-bold">全书情绪曲线</h2>
          {planned.length === 0 ? (
            <p className="mt-1 text-sm text-[var(--dim)]">
              还没有数据点。套用下面的周期或在逐章表里逐章选阶段，曲线会出现在这里。
            </p>
          ) : (
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="mt-1 w-full"
              role="img"
              aria-label={`情绪曲线：已规划 ${planned.length} 章，抑 ${suppressCount} 章，扬或爽 ${payoffCount} 章`}
            >
              {[5, 0, -5].map((v) => (
                <g key={v}>
                  <line
                    x1={padL}
                    x2={W - padR}
                    y1={yOf(v)}
                    y2={yOf(v)}
                    stroke="var(--border)"
                    strokeDasharray={v === 0 ? undefined : "3 4"}
                  />
                  <text x={padL - 6} y={yOf(v) + 4} textAnchor="end" fontSize="11" fill="var(--dim)">
                    {v === 5 ? "爽+5" : v === 0 ? "0" : "抑-5"}
                  </text>
                </g>
              ))}
              {chapters.map((c, i) => {
                const next = chapters[i + 1];
                if (
                  c.emotionPhase === "未规划" ||
                  !next ||
                  next.emotionPhase === "未规划" ||
                  c.emotionValue === null ||
                  next.emotionValue === null
                )
                  return null;
                return (
                  <line
                    key={`seg-${c.id}`}
                    x1={xOf(i)}
                    y1={yOf(c.emotionValue)}
                    x2={xOf(i + 1)}
                    y2={yOf(next.emotionValue)}
                    stroke="var(--accent)"
                    strokeWidth="2"
                  />
                );
              })}
              {chapters.map((c, i) =>
                c.emotionPhase === "未规划" || c.emotionValue === null ? null : (
                  <circle
                    key={c.id}
                    cx={xOf(i)}
                    cy={yOf(c.emotionValue)}
                    r={c.id === currentChapterId ? 7 : 4.5}
                    fill={emotionPhaseColor(c.emotionPhase)}
                    stroke="var(--surface)"
                    strokeWidth="1.5"
                    style={{ cursor: "pointer" }}
                    role="button"
                    aria-label={`第${i + 1}章 ${c.title} ${emotionLabel(c.emotionPhase, c.emotionValue)}，跳到本章`}
                    onClick={() => onJumpChapter(c.id)}
                  >
                    <title>
                      第{i + 1}章《{c.title}》{emotionLabel(c.emotionPhase, c.emotionValue)}
                      {c.emotionNote ? `：${c.emotionNote}` : ""}
                    </title>
                  </circle>
                ),
              )}
              <text x={padL} y={H - 6} fontSize="11" fill="var(--dim)">
                第1章
              </text>
              {chapters.length > 2 && (
                <text x={W / 2} y={H - 6} textAnchor="middle" fontSize="11" fill="var(--dim)">
                  第{Math.ceil(chapters.length / 2)}章
                </text>
              )}
              {chapters.length > 1 && (
                <text x={W - padR} y={H - 6} textAnchor="end" fontSize="11" fill="var(--dim)">
                  第{chapters.length}章
                </text>
              )}
            </svg>
          )}
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--dim)]">
            {EMOTION_PHASES.map((phase) => (
              <span key={phase}>
                <span
                  className="mr-1 inline-block h-2 w-2 rounded-full align-middle"
                  style={{ background: emotionPhaseColor(phase) }}
                  aria-hidden="true"
                />
                {phase}
              </span>
            ))}
            <span>点曲线上的点跳到该章</span>
          </div>
        </div>
      )}

      {chapters.length > 0 && (
        <form
          className="mt-4 border-t border-[var(--border)] pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            const n = Number(cycles);
            if (!Number.isInteger(n) || n < 1 || n > 20) {
              setCycleError("轮数填 1–20 之间的整数");
              return;
            }
            setCycleError("");
            applyCycle.mutate(
              affected.map((c, i) => {
                const beat = cyclePattern[i % cycleLength] ?? { phase: "平" as PlannedEmotionPhase, value: 0 };
                return { chapterId: c.id, phase: beat.phase, value: beat.value };
              }),
            );
          }}
        >
          <h2 className="font-serif text-base font-bold">一键套用先抑后扬周期</h2>
          <p className="mt-1 text-sm text-[var(--dim)]">
            每轮 {cycleLength} 章：{cyclePattern.map((b) => `${b.phase}${b.value > 0 ? "+" : ""}${b.value}`).join(" → ")}
            。从第{startIndex + 1}章起套 {cycleCount} 轮，共 {affected.length} 章
            {affected.length < cycleLength * cycleCount &&
              `（章节不够，只套到第${startIndex + affected.length}章）`}
            {overwriteCount > 0 && `，其中 ${overwriteCount} 章已有情绪规划会被覆盖（备注保留）`}。
          </p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="emotion-start" className={labelCls}>起始章</label>
              <select
                id="emotion-start"
                className={inputCls}
                value={chapters[startIndex]?.id ?? ""}
                onChange={(e) => setStartChapterId(Number(e.target.value))}
              >
                {chapters.map((c, i) => (
                  <option key={c.id} value={c.id}>
                    第{i + 1}章 {c.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="emotion-cycle-length" className={labelCls}>每轮章数</label>
              <select
                id="emotion-cycle-length"
                className={inputCls}
                value={cycleLength}
                onChange={(e) => setCycleLength(Number(e.target.value))}
              >
                {[3, 4, 5, 6, 7, 10].map((n) => (
                  <option key={n} value={n}>
                    {n} 章一轮{n === 5 ? "（常用）" : n === 3 ? "（快爽）" : n === 10 ? "（大弧）" : ""}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="emotion-cycles" className={labelCls}>轮数</label>
              <input
                id="emotion-cycles"
                className={inputCls}
                inputMode="numeric"
                value={cycles}
                onChange={(e) => {
                  setCycles(e.target.value.replace(/[^\d]/g, ""));
                  setCycleError("");
                }}
                placeholder="2"
              />
            </div>
            <div>
              <label htmlFor="emotion-intensity" className={labelCls}>强度</label>
              <select
                id="emotion-intensity"
                className={inputCls}
                value={intensity}
                onChange={(e) => setIntensity(e.target.value as EmotionIntensity)}
              >
                {(["轻抑快扬", "标准", "强抑强扬"] as EmotionIntensity[]).map((v) => (
                  <option key={v} value={v}>{v}</option>
                ))}
              </select>
            </div>
          </div>
          {cycleError && (
            <p role="alert" className="mt-1 text-sm text-[var(--vermillion)]">{cycleError}</p>
          )}
          <button
            type="submit"
            className={`${primaryBtnCls} mt-2`}
            disabled={applyCycle.isPending || affected.length === 0}
          >
            {applyCycle.isPending ? "套用中…" : `套用到第${startIndex + 1}–${startIndex + affected.length}章`}
          </button>
        </form>
      )}

      <div className="mt-4 border-t border-[var(--border)] pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-serif text-base font-bold">
            情绪弧 <span className="text-sm font-normal text-[var(--dim)]">{arcs.length} 条</span>
          </h2>
          <button
            type="button"
            className={`${btnCls} ml-auto px-2 py-1 text-xs`}
            onClick={() => {
              resetForm();
              scrollToForm();
            }}
          >
            ＋ 新增情绪弧
          </button>
        </div>
        <p className="mt-0.5 text-xs text-[var(--dim)]">
          一条弧 = 一轮完整的先抑后扬：谁打压、读者恨什么 → 主角暗中准备 → 在哪章打脸、实际得到什么。
        </p>
        {arcs.length === 0 ? (
          <p className="mt-2 text-sm text-[var(--dim)]">
            还没有情绪弧。点「新增情绪弧」，先把第一轮的打压者和爽点定下来。
          </p>
        ) : (
          <ul className="mt-2 space-y-3">
            {arcs.map((a, i) => (
              <li
                key={a.id}
                className={`border-b border-[var(--border)] pb-3 last:border-0 ${
                  a.status === "已放弃" ? "opacity-60" : ""
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 font-serif font-bold">
                    {a.title}
                    <span className={`${chipCls} ml-2 font-sans font-normal`}>{a.pattern}</span>
                    <span
                      className={`${chipCls} ml-1 font-sans font-normal`}
                      style={{
                        color:
                          a.status === "已扬"
                            ? "var(--accent)"
                            : a.status === "抑中"
                              ? "var(--vermillion)"
                              : a.status === "蓄力中"
                                ? "var(--gold)"
                                : "var(--dim)",
                      }}
                    >
                      {a.status}
                    </span>
                  </p>
                  <span className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      aria-label={`上移情绪弧 ${a.title}`}
                      className="px-1 text-[var(--dim)] disabled:opacity-30"
                      disabled={i === 0 || moveArc.isPending}
                      onClick={() => moveArc.mutate({ id: a.id, direction: "up" })}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      aria-label={`下移情绪弧 ${a.title}`}
                      className="px-1 text-[var(--dim)] disabled:opacity-30"
                      disabled={i === arcs.length - 1 || moveArc.isPending}
                      onClick={() => moveArc.mutate({ id: a.id, direction: "down" })}
                    >
                      ↓
                    </button>
                    <ItemActions
                      label={`情绪弧 ${a.title}`}
                      deleting={removeArc.isPending}
                      onEdit={() => {
                        setEditingId(a.id);
                        setPattern(a.pattern);
                        setTitle(a.title);
                        setSuppress(a.suppress);
                        setTurning(a.turning);
                        setPayoff(a.payoff);
                        setArcStatus(a.status);
                        setStartChapter(a.startChapter);
                        setPayoffChapter(a.payoffChapter);
                        setArcCharacters(a.characters);
                        setTitleError("");
                        scrollToForm();
                      }}
                      onDelete={() => removeArc.mutate(a.id)}
                    />
                  </span>
                </div>
                {(a.startChapter || a.payoffChapter || a.characters) && (
                  <p className="mt-1 text-xs text-[var(--dim)]">
                    {a.startChapter && <>起始：{a.startChapter}</>}
                    {a.startChapter && a.payoffChapter && " · "}
                    {a.payoffChapter && <>扬点：{a.payoffChapter}</>}
                    {(a.startChapter || a.payoffChapter) && a.characters && " · "}
                    {a.characters && <>打压者/围观者：{a.characters}</>}
                  </p>
                )}
                {a.suppress && (
                  <p className="mt-1 whitespace-pre-wrap text-sm">
                    <span style={{ color: "var(--vermillion)" }}>抑：</span>
                    {a.suppress}
                  </p>
                )}
                {a.turning && (
                  <p className="mt-1 whitespace-pre-wrap text-sm">
                    <span style={{ color: "var(--gold)" }}>蓄/转折：</span>
                    {a.turning}
                  </p>
                )}
                {a.payoff && (
                  <p className="mt-1 whitespace-pre-wrap text-sm">
                    <span style={{ color: "var(--accent)" }}>扬：</span>
                    {a.payoff}
                  </p>
                )}
                <button
                  type="button"
                  className="mt-1.5 text-xs text-[var(--accent)] underline disabled:opacity-50"
                  disabled={advanceArc.isPending}
                  onClick={() => advanceArc.mutate(a)}
                >
                  {a.status === "未开始"
                    ? "开始抑（标记抑中）"
                    : a.status === "抑中"
                      ? "进入蓄力（标记蓄力中）"
                      : a.status === "蓄力中"
                        ? "扬了（标记已扬）"
                        : a.status === "已扬"
                          ? "改回抑中"
                          : "恢复未开始"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {chapters.length > 0 && (
        <div className="mt-4 border-t border-[var(--border)] pt-3">
          <h2 className="font-serif text-base font-bold">逐章情绪表</h2>
          <p className="mt-0.5 text-xs text-[var(--dim)]">
            逐章选阶段和抑扬值，改完立即保存；点章名跳到该章补备注。
          </p>
          <ol className="mt-2 max-h-[420px] space-y-1 overflow-y-auto pr-1">
            {chapters.map((c, i) => (
              <li
                key={c.id}
                className={`flex items-center gap-2 rounded-[var(--radius)] px-2 py-1 ${
                  c.id === currentChapterId ? "bg-[var(--surface-alt)]" : ""
                }`}
              >
                <button
                  type="button"
                  aria-label={`跳到第${i + 1}章 ${c.title}`}
                  className="min-w-0 flex-1 text-left"
                  onClick={() => onJumpChapter(c.id)}
                >
                  <span className="block truncate text-sm">
                    第{i + 1}章 {c.title}
                  </span>
                  {c.emotionNote && (
                    <span className="block truncate text-xs text-[var(--dim)]">
                      {c.emotionNote}
                    </span>
                  )}
                </button>
                <select
                  aria-label={`第${i + 1}章情绪阶段`}
                  className="shrink-0 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-1.5 py-1 text-sm"
                  style={{ color: emotionPhaseColor(c.emotionPhase) }}
                  value={c.emotionPhase}
                  disabled={setOne.isPending}
                  onChange={(e) => {
                    const phase = e.target.value as EmotionPhase;
                    setOne.mutate({
                      chapterId: c.id,
                      phase,
                      value:
                        phase === "未规划"
                          ? null
                          : EMOTION_DEFAULT_VALUE[phase as PlannedEmotionPhase],
                      note: c.emotionNote,
                    });
                  }}
                >
                  <option value="未规划">未规划</option>
                  {EMOTION_PHASES.map((phase) => (
                    <option key={phase} value={phase}>{phase}</option>
                  ))}
                </select>
                <select
                  aria-label={`第${i + 1}章抑扬值`}
                  className="shrink-0 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-1.5 py-1 text-sm disabled:opacity-40"
                  value={c.emotionValue ?? 0}
                  disabled={c.emotionPhase === "未规划" || setOne.isPending}
                  onChange={(e) =>
                    setOne.mutate({
                      chapterId: c.id,
                      phase: c.emotionPhase,
                      value: Number(e.target.value),
                      note: c.emotionNote,
                    })
                  }
                >
                  {[-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5].map((v) => (
                    <option key={v} value={v}>
                      {v > 0 ? `+${v}` : v}
                    </option>
                  ))}
                </select>
              </li>
            ))}
          </ol>
        </div>
      )}

      <form
        ref={formRef}
        className="mt-4 space-y-2 border-t border-[var(--border)] pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) {
            setTitleError("情绪弧名不能为空");
            return;
          }
          saveArc.mutate();
        }}
      >
        <p className="text-sm font-medium">{editingId ? "编辑情绪弧" : "新增情绪弧"}</p>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="emotion-pattern" className={labelCls}>模式</label>
            <select
              id="emotion-pattern"
              className={inputCls}
              value={pattern}
              onChange={(e) => setPattern(e.target.value as (typeof EMOTION_PATTERNS)[number])}
            >
              {EMOTION_PATTERNS.map((v) => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="emotion-arc-status" className={labelCls}>状态</label>
            <select
              id="emotion-arc-status"
              className={inputCls}
              value={arcStatus}
              onChange={(e) =>
                setArcStatus(e.target.value as (typeof EMOTION_ARC_STATUSES)[number])
              }
            >
              {EMOTION_ARC_STATUSES.map((v) => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="emotion-arc-title" className={labelCls}>弧名 *</label>
          <input
            id="emotion-arc-title"
            {...FIELDS.saveEmotionArc.title}
            required={false}
            className={inputCls}
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setTitleError("");
            }}
            placeholder="例如：宴会上被当众羞辱 → 亮出底牌全场闭嘴"
          />
        </div>
        {titleError && (
          <p role="alert" className="text-sm text-[var(--vermillion)]">{titleError}</p>
        )}
        <div>
          <label htmlFor="emotion-suppress" className={labelCls}>
            抑 · 憋屈点（谁打压、读者恨什么、主角忍什么）
          </label>
          <textarea
            id="emotion-suppress"
            {...FIELDS.saveEmotionArc.suppress}
            className={inputCls}
            rows={3}
            value={suppress}
            onChange={(e) => setSuppress(e.target.value)}
            placeholder="打压者当众做了什么、围观者如何附和、主角为什么暂时不能还手、只给读者什么小希望…"
          />
        </div>
        <div>
          <label htmlFor="emotion-turning" className={labelCls}>
            蓄 / 转折（暗中准备、期待如何拉满）
          </label>
          <textarea
            id="emotion-turning"
            {...FIELDS.saveEmotionArc.turning}
            className={inputCls}
            rows={3}
            value={turning}
            onChange={(e) => setTurning(e.target.value)}
            placeholder="主角暗中准备了什么、读者知道而打压者不知道什么、卡在哪个爆发点…"
          />
        </div>
        <div>
          <label htmlFor="emotion-payoff" className={labelCls}>
            扬 · 爽点（如何打脸/收获、围观者反应、实际得到什么）
          </label>
          <textarea
            id="emotion-payoff"
            {...FIELDS.saveEmotionArc.payoff}
            className={inputCls}
            rows={3}
            value={payoff}
            onChange={(e) => setPayoff(e.target.value)}
            placeholder="当场如何翻盘、打压者如何失态、围观者如何改口、主角实际拿到钱/地位/证据中的什么…"
          />
          <button
            type="button"
            className="mt-1 text-xs text-[var(--accent)] underline"
            onClick={() => {
              setSuppress((v) =>
                v.trim()
                  ? v
                  : "打压者：\n当众羞辱/夺走什么：\n围观者如何附和冷笑：\n主角为什么暂时忍（不能还手的理由）：\n只给读者的小希望（底牌一角）：",
              );
              setTurning((v) =>
                v.trim()
                  ? v
                  : "主角暗中准备：\n读者知道、打压者不知道：\n期待拉满的卡点（爆发前一刻）：",
              );
              setPayoff((v) =>
                v.trim()
                  ? v
                  : "当场翻盘方式：\n打压者失态/付出代价：\n围观者改口反应：\n主角实际得到（钱/地位/证据/人情）：\n余波与下一轮钩子：",
              );
            }}
          >
            插入先抑后扬模板
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="emotion-arc-start" className={labelCls}>起始章节</label>
            <input
              id="emotion-arc-start"
              {...FIELDS.saveEmotionArc.startChapter}
              className={inputCls}
              value={startChapter}
              onChange={(e) => setStartChapter(e.target.value)}
              placeholder="第1章"
            />
          </div>
          <div>
            <label htmlFor="emotion-arc-payoff" className={labelCls}>扬点章节</label>
            <input
              id="emotion-arc-payoff"
              {...FIELDS.saveEmotionArc.payoffChapter}
              className={inputCls}
              value={payoffChapter}
              onChange={(e) => setPayoffChapter(e.target.value)}
              placeholder="第5章打脸"
            />
          </div>
        </div>
        <div>
          <label htmlFor="emotion-arc-characters" className={labelCls}>打压者 / 围观者</label>
          <input
            id="emotion-arc-characters"
            {...FIELDS.saveEmotionArc.characters}
            className={inputCls}
            value={arcCharacters}
            onChange={(e) => setArcCharacters(e.target.value)}
            placeholder="打压者、附和的围观者、见证爽点的人…"
          />
        </div>
        <div className="flex gap-2">
          <button type="submit" className={primaryBtnCls} disabled={saveArc.isPending}>
            {editingId ? "保存情绪弧" : "添加情绪弧"}
          </button>
          {editingId && (
            <button type="button" className={btnCls} onClick={resetForm}>
              取消编辑
            </button>
          )}
        </div>
      </form>
    </section>
  );
}

type ContrastStagePattern = "反派压制→主角反超" | "你追我赶交替领跑" | "镜像同步成长";

// 一键铺双线成长阶段：两条实力曲线（0-100）如何交错。
function contrastStagePattern(
  pattern: ContrastStagePattern,
  stages: number,
): { eventKind: ContrastEventKind; leftPower: number; rightPower: number }[] {
  const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(v)));
  const out: { eventKind: ContrastEventKind; leftPower: number; rightPower: number }[] = [];
  for (let i = 0; i < stages; i++) {
    const t = stages <= 1 ? 1 : i / (stages - 1);
    let left = 0;
    let right = 0;
    let eventKind: ContrastEventKind = "各自成长";
    if (pattern === "反派压制→主角反超") {
      left = 10 + 85 * Math.pow(t, 1.35);
      right = 55 + 30 * t;
      eventKind =
        i === 0
          ? "镜像事件"
          : i === stages - 1
            ? "终局对决"
            : i === stages - 2
              ? "主角反超"
              : (["反派压制", "正面交锋", "反派反扑", "各自成长"] as const)[i % 4] ??
                "各自成长";
    } else if (pattern === "你追我赶交替领跑") {
      const base = 15 + 72 * t;
      const swing = i === stages - 1 ? 8 : i % 2 === 0 ? -8 : 8;
      left = base + swing;
      right = base - swing;
      eventKind =
        i === 0
          ? "镜像事件"
          : i === stages - 1
            ? "终局对决"
            : i === stages - 2
              ? "主角反超"
              : i % 2 === 1
                ? "正面交锋"
                : "各自成长";
    } else {
      const base = 12 + 76 * t;
      left = base + (t > 0.65 ? (t - 0.65) * 40 : 0);
      right = base + 6 - (t > 0.8 ? (t - 0.8) * 30 : 0);
      eventKind =
        i === 0
          ? "镜像事件"
          : i === stages - 1
            ? "终局对决"
            : i === stages - 2
              ? "主角反超"
              : i % 2 === 1
                ? "镜像事件"
                : "各自成长";
    }
    out.push({ eventKind, leftPower: clamp(left), rightPower: clamp(right) });
  }
  return out;
}

function contrastGapLabel(group: ContrastGroup, m: ContrastMilestone): string {
  if (m.leftPower === null || m.rightPower === null) return "实力未填";
  const diff = m.leftPower - m.rightPower;
  if (diff === 0) return "势均力敌";
  return diff > 0
    ? `${group.leftName || "主角方"}领先 ${diff}`
    : `${group.rightName || "反派方"}领先 ${-diff}`;
}

function ContrastCurve({
  group,
  nodes,
  chapters,
  currentChapterNum,
  onJumpChapter,
}: {
  group: ContrastGroup;
  nodes: ContrastMilestone[];
  chapters: ChapterMeta[];
  currentChapterNum: number;
  onJumpChapter: (id: number) => void;
}) {
  const scored = nodes.filter((m) => m.leftPower !== null && m.rightPower !== null);
  if (scored.length === 0)
    return (
      <p className="mt-1 text-sm text-[var(--dim)]">
        还没有带实力值的节点。给节点填上双方实力/势头值（0-100），双线成长曲线会出现在这里。
      </p>
    );
  const W = 640;
  const H = 200;
  const padL = 30;
  const padR = 16;
  const padT = 18;
  const padB = 30;
  const xOf = (i: number) =>
    scored.length <= 1
      ? padL + (W - padL - padR) / 2
      : padL + (i * (W - padL - padR)) / (scored.length - 1);
  const yOf = (v: number) => padT + ((100 - v) / 100) * (H - padT - padB);
  const line = (pick: (m: ContrastMilestone) => number | null) =>
    scored
      .map((m, i) => `${xOf(i)},${yOf(pick(m) ?? 0)}`)
      .join(" ");
  const last = scored[scored.length - 1];
  return (
    <div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="mt-1 w-full"
        role="img"
        aria-label={`${group.title}双线成长曲线：${group.leftName || "主角方"}与${group.rightName || "反派方"}，${last ? contrastGapLabel(group, last) : ""}`}
      >
        {[100, 50, 0].map((v) => (
          <g key={v}>
            <line
              x1={padL}
              x2={W - padR}
              y1={yOf(v)}
              y2={yOf(v)}
              stroke="var(--border)"
              strokeDasharray={v === 50 ? undefined : "3 4"}
            />
            <text x={padL - 5} y={yOf(v) + 4} textAnchor="end" fontSize="11" fill="var(--dim)">
              {v}
            </text>
          </g>
        ))}
        <polyline points={line((m) => m.rightPower)} fill="none" stroke="var(--vermillion)" strokeWidth="2.5" />
        <polyline points={line((m) => m.leftPower)} fill="none" stroke="var(--accent)" strokeWidth="2.5" />
        {scored.map((m, i) => {
          const chapter = m.chapterNum > 0 ? chapters[m.chapterNum - 1] : undefined;
          const isCurrent = m.chapterNum > 0 && m.chapterNum === currentChapterNum;
          return (
            <g key={m.id}>
              <line
                x1={xOf(i)}
                x2={xOf(i)}
                y1={yOf(m.leftPower ?? 0)}
                y2={yOf(m.rightPower ?? 0)}
                stroke="var(--gold)"
                strokeDasharray="2 3"
              />
              <circle
                cx={xOf(i)}
                cy={yOf(m.leftPower ?? 0)}
                r={isCurrent ? 7 : 4.5}
                fill="var(--accent)"
                stroke="var(--surface)"
                strokeWidth="1.5"
                style={chapter ? { cursor: "pointer" } : undefined}
                role={chapter ? "button" : undefined}
                aria-label={chapter ? `第${m.chapterNum}章对照节点《${m.title}》，跳到本章` : undefined}
                onClick={chapter ? () => onJumpChapter(chapter.id) : undefined}
              >
                <title>
                  {m.chapterNum > 0 ? `第${m.chapterNum}章 ` : ""}《{m.title}》[{m.eventKind}]{" "}
                  {group.leftName || "主角方"} {m.leftPower} : {m.rightPower}{" "}
                  {group.rightName || "反派方"}（{contrastGapLabel(group, m)}）
                </title>
              </circle>
              <circle
                cx={xOf(i)}
                cy={yOf(m.rightPower ?? 0)}
                r={isCurrent ? 7 : 4.5}
                fill="var(--vermillion)"
                stroke="var(--surface)"
                strokeWidth="1.5"
              />
              <text x={xOf(i)} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--dim)">
                {m.chapterNum > 0 ? `第${m.chapterNum}章` : `节点${i + 1}`}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--dim)]">
        <span>
          <span className="mr-1 inline-block h-2 w-2 rounded-full align-middle" style={{ background: "var(--accent)" }} aria-hidden="true" />
          {group.leftName || "主角方"}（{group.leftRole}）
        </span>
        <span>
          <span className="mr-1 inline-block h-2 w-2 rounded-full align-middle" style={{ background: "var(--vermillion)" }} aria-hidden="true" />
          {group.rightName || "反派方"}（{group.rightRole}）
        </span>
        {last && <span>最新节点：{contrastGapLabel(group, last)}</span>}
        <span>点主角线上的点跳到该章</span>
      </div>
    </div>
  );
}

function ContrastPanel({
  novelId,
  groups,
  milestones,
  chapters,
  currentChapterNum,
  invalidate,
  onError,
  onNotice,
  onJumpChapter,
}: {
  novelId: number;
  groups: ContrastGroup[];
  milestones: ContrastMilestone[];
  chapters: ChapterMeta[];
  currentChapterNum: number;
  invalidate: () => void;
  onError: (e: Error) => void;
  onNotice: (msg: string) => void;
  onJumpChapter: (id: number) => void;
}) {
  const [selectedGroupId, setSelectedGroupId] = useState<number | null>(null);
  const activeGroup =
    groups.find((g) => g.id === selectedGroupId) ?? groups[0];
  const nodesOf = (groupId: number) =>
    milestones.filter((m) => m.groupId === groupId);

  // 对照组表单
  const [editingGroupId, setEditingGroupId] = useState<number | null>(null);
  const [kind, setKind] = useState<ContrastKind>("主角↔反派");
  const [title, setTitle] = useState("");
  const [leftName, setLeftName] = useState("");
  const [leftRole, setLeftRole] = useState("主角");
  const [rightName, setRightName] = useState("");
  const [rightRole, setRightRole] = useState("反派");
  const [axis, setAxis] = useState("");
  const [mirror, setMirror] = useState("");
  const [divergence, setDivergence] = useState("");
  const [theme, setTheme] = useState("");
  const [groupStatus, setGroupStatus] =
    useState<(typeof CONTRAST_STATUSES)[number]>("未开始");
  const [titleError, setTitleError] = useState("");
  const groupFormRef = useRef<HTMLFormElement>(null);

  const resetGroupForm = () => {
    setEditingGroupId(null);
    setKind("主角↔反派");
    setTitle("");
    setLeftName("");
    setLeftRole("主角");
    setRightName("");
    setRightRole("反派");
    setAxis("");
    setMirror("");
    setDivergence("");
    setTheme("");
    setGroupStatus("未开始");
    setTitleError("");
  };
  const applyTemplate = (nextKind: ContrastKind) => {
    const t = CONTRAST_TEMPLATES[nextKind];
    setKind(nextKind);
    setLeftRole(t.leftRole);
    setRightRole(t.rightRole);
    setAxis(t.axis);
    setMirror(t.mirror);
    setDivergence(t.divergence);
    setTheme(t.theme);
    if (!title.trim()) setTitle(t.titleHint);
  };
  const scrollToGroupForm = () => {
    requestAnimationFrame(() =>
      groupFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  };

  // 成长节点表单
  const [editingMilestoneId, setEditingMilestoneId] = useState<number | null>(null);
  const [mChapterNum, setMChapterNum] = useState("");
  const [mTitle, setMTitle] = useState("");
  const [mEventKind, setMEventKind] = useState<ContrastEventKind>("各自成长");
  const [mLeftGrowth, setMLeftGrowth] = useState("");
  const [mRightGrowth, setMRightGrowth] = useState("");
  const [mLeftPower, setMLeftPower] = useState(30);
  const [mRightPower, setMRightPower] = useState(50);
  const [mNote, setMNote] = useState("");
  const [mTitleError, setMTitleError] = useState("");
  const milestoneFormRef = useRef<HTMLFormElement>(null);

  const resetMilestoneForm = () => {
    setEditingMilestoneId(null);
    setMChapterNum("");
    setMTitle("");
    setMEventKind("各自成长");
    setMLeftGrowth("");
    setMRightGrowth("");
    setMLeftPower(30);
    setMRightPower(50);
    setMNote("");
    setMTitleError("");
  };

  // 一键铺阶段
  const [stagePattern, setStagePattern] =
    useState<ContrastStagePattern>("反派压制→主角反超");
  const [stageCount, setStageCount] = useState(6);
  const [stageStart, setStageStart] = useState("1");
  const [stageInterval, setStageInterval] = useState("10");
  const [stageReplace, setStageReplace] = useState(true);
  const [stageError, setStageError] = useState("");

  const saveGroup = useMutation({
    mutationFn: () =>
      api.saveContrastGroup({
        id: editingGroupId,
        novelId,
        kind,
        title: title.trim(),
        leftName,
        leftRole,
        rightName,
        rightRole,
        axis,
        mirror,
        divergence,
        theme,
        status: groupStatus,
      }),
    onSuccess: ({ id }) => {
      setSelectedGroupId(id);
      resetGroupForm();
      invalidate();
    },
    onError,
  });
  const removeGroup = useMutation({
    mutationFn: (id: number) => api.deleteContrastGroup({ id }),
    onSuccess: invalidate,
    onError,
  });
  const moveGroup = useMutation({
    mutationFn: (args: { id: number; direction: "up" | "down" }) =>
      api.moveContrastGroup(args),
    onSuccess: invalidate,
    onError,
  });
  const advanceGroup = useMutation({
    mutationFn: (g: ContrastGroup) => {
      const next =
        g.status === "未开始"
          ? "对照推进中"
          : g.status === "对照推进中"
            ? "已分出胜负"
            : "对照推进中";
      return api.saveContrastGroup({
        id: g.id,
        novelId,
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
        status: next as (typeof CONTRAST_STATUSES)[number],
      });
    },
    onSuccess: invalidate,
    onError,
  });
  const saveMilestone = useMutation({
    mutationFn: () => {
      if (!activeGroup) throw new Error("先建一组对照组");
      return api.saveContrastMilestone({
        id: editingMilestoneId,
        novelId,
        groupId: activeGroup.id,
        chapterNum: Number(mChapterNum) || 0,
        title: mTitle.trim(),
        eventKind: mEventKind,
        leftGrowth: mLeftGrowth,
        rightGrowth: mRightGrowth,
        leftPower: mLeftPower,
        rightPower: mRightPower,
        note: mNote,
      });
    },
    onSuccess: () => {
      resetMilestoneForm();
      invalidate();
    },
    onError,
  });
  const removeMilestone = useMutation({
    mutationFn: (id: number) => api.deleteContrastMilestone({ id }),
    onSuccess: invalidate,
    onError,
  });
  const moveMilestone = useMutation({
    mutationFn: (args: { id: number; direction: "up" | "down" }) =>
      api.moveContrastMilestone(args),
    onSuccess: invalidate,
    onError,
  });
  const applyStages = useMutation({
    mutationFn: (args: {
      groupId: number;
      replace: boolean;
      milestones: {
        chapterNum: number;
        title: string;
        eventKind: ContrastEventKind;
        leftGrowth: string;
        rightGrowth: string;
        leftPower: number;
        rightPower: number;
        note: string;
      }[];
    }) => api.setContrastMilestonesBatch({ novelId, ...args }),
    onSuccess: ({ created }) => {
      invalidate();
      onNotice(
        `已铺 ${created} 个双线成长节点。逐个点「编辑」把双方成长填具体：主角靠什么变强、反派靠什么手段同步变强，交锋节点要当场验证差距。`,
      );
    },
    onError,
  });

  // 诊断
  const warnings: string[] = [];
  const activeGroups = groups.filter((g) => g.status !== "已放弃");
  if (activeGroups.length === 0) {
    warnings.push(
      "主角还没有对照组。先建一组「主角↔反派」：两人同起点/同处境（镜像点），做不同的选择（分叉点），然后同步成长、交替领跑——主角的成长才有参照，反派也不会沦为等着被打脸的工具人。",
    );
  }
  for (const g of activeGroups) {
    const nodes = nodesOf(g.id);
    const left = g.leftName || "主角方";
    const right = g.rightName || "反派方";
    if (!g.leftName.trim() || !g.rightName.trim())
      warnings.push(`《${g.title}》双方名字还没填全，对照要落到具体两个人身上。`);
    if (!g.mirror.trim())
      warnings.push(
        `《${g.title}》没写镜像点：${left}和${right}相同的起点/处境是什么？没有镜像，对照就只是两个人在打架。`,
      );
    if (!g.divergence.trim())
      warnings.push(
        `《${g.title}》没写分叉点：同样的处境，两人做了什么不同的选择？分叉点决定两人为什么走向相反。`,
      );
    if (nodes.length === 0) {
      warnings.push(
        `《${g.title}》还没有成长对照节点。用下面「一键铺双线成长阶段」先排一版，再逐节点填双方成长。`,
      );
      continue;
    }
    if (nodes.length < 3)
      warnings.push(`《${g.title}》只有 ${nodes.length} 个节点：至少要有起点、交锋、反超/终局三段，对照才成立。`);
    const scored = nodes.filter((m) => m.leftPower !== null && m.rightPower !== null);
    if (scored.length < nodes.length)
      warnings.push(`《${g.title}》有 ${nodes.length - scored.length} 个节点没填双方实力值，曲线上有断点。`);
    if (!nodes.some((m) => m.eventKind === "正面交锋" || m.eventKind === "终局对决"))
      warnings.push(`《${g.title}》没有正面交锋节点：两人光各自成长不碰面，读者验证不了差距，成长就没有爽感。`);
    if (scored.length >= 2) {
      const first = scored[0];
      const last = scored[scored.length - 1];
      if (
        first &&
        last &&
        (last.rightPower ?? 0) <= (first.rightPower ?? 0) &&
        g.status !== "已分出胜负"
      )
        warnings.push(
          `《${g.title}》${right}的实力从头到尾没涨（${first.rightPower}→${last.rightPower}）：反派不成长，主角的成长就没有含金量。给${right}也安排变强的手段和代价。`,
        );
      const overtakeIndex = scored.findIndex(
        (m) => (m.leftPower ?? 0) > (m.rightPower ?? 0),
      );
      if (overtakeIndex === 0 && scored.length >= 3)
        warnings.push(
          `《${g.title}》${left}一开局就领先${right}：没有被压制、没有追赶，反超的爽点无从谈起。起点让${right}先领先。`,
        );
      else if (overtakeIndex > 0 && overtakeIndex <= Math.floor(scored.length / 4) && scored.length >= 5)
        warnings.push(
          `《${g.title}》${left}在第 ${overtakeIndex + 1} 个节点就反超了，反超太早：后面${right}再无威胁，安排反扑或新的对照组接棒。`,
        );
      const blowout = scored
        .slice(0, -1)
        .find((m) => Math.abs((m.leftPower ?? 0) - (m.rightPower ?? 0)) >= 40);
      if (blowout)
        warnings.push(
          `《${g.title}》节点《${blowout.title}》双方差距 ${Math.abs((blowout.leftPower ?? 0) - (blowout.rightPower ?? 0))}，差距过大没悬念：要么给弱势方补成长，要么把这段压缩、提前交锋。`,
        );
    }
    const chaptered = nodes.filter((m) => m.chapterNum > 0);
    for (let i = 1; i < chaptered.length; i++) {
      const prev = chaptered[i - 1];
      const cur = chaptered[i];
      if (prev && cur && cur.chapterNum - prev.chapterNum > 30) {
        warnings.push(
          `《${g.title}》第${prev.chapterNum}章到第${cur.chapterNum}章之间 ${cur.chapterNum - prev.chapterNum} 章没有对照节点：${right}掉线太久，读者会忘了他。中间插一个他同步成长/暗中布局的节点。`,
        );
        break;
      }
    }
    if (g.status === "已分出胜负" && !nodes.some((m) => m.eventKind === "终局对决"))
      warnings.push(`《${g.title}》已标「已分出胜负」却没有终局对决节点：胜负要在一场正面对决里当场分出来。`);
  }

  const stagePreview = contrastStagePattern(stagePattern, stageCount);

  return (
    <section
      aria-label="对照组"
      className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
    >
      <p className="text-sm text-[var(--dim)]">
        主角需要反派对照，主角的成长需要反派的成长对照：两人同起点、同处境（镜像），
        做不同的选择（分叉），然后同步变强、交替领跑、正面交锋验证差距。
        实力/势头值 0-100，双线一起画，谁领先、领先多少一目了然。
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
        <span className={chipCls}>对照组 {activeGroups.length} 组</span>
        <span className={chipCls}>成长节点 {milestones.length} 个</span>
        {activeGroups.map((g) => {
          const nodes = nodesOf(g.id).filter(
            (m) => m.leftPower !== null && m.rightPower !== null,
          );
          const last = nodes[nodes.length - 1];
          return last ? (
            <span key={g.id} className={chipCls}>
              {g.title}：{contrastGapLabel(g, last)}
            </span>
          ) : null;
        })}
      </div>

      {warnings.length > 0 ? (
        <ul className="mt-3 space-y-1.5">
          {warnings.map((w) => (
            <li
              key={w}
              className="rounded-[var(--radius)] bg-[var(--surface-alt)] px-3 py-2 text-sm"
              style={{ color: "var(--vermillion)" }}
            >
              {w}
            </li>
          ))}
        </ul>
      ) : (
        <p
          className="mt-3 rounded-[var(--radius)] bg-[var(--surface-alt)] px-3 py-2 text-sm"
          style={{ color: "var(--accent)" }}
        >
          对照健康：镜像与分叉都立住了，双方都在成长，有交锋验证差距，反派没有掉线。
        </p>
      )}

      {groups.map((g) => {
        const nodes = nodesOf(g.id);
        const isActive = activeGroup?.id === g.id;
        return (
          <article
            key={g.id}
            className="mt-4 rounded-[var(--radius)] border p-3"
            style={{
              borderColor: isActive ? "var(--accent)" : "var(--border)",
              opacity: g.status === "已放弃" ? 0.55 : undefined,
            }}
          >
            <div className="flex flex-col gap-2">
              <div className="min-w-0">
                <h2 className="font-serif text-base font-bold">
                  {g.title}
                  <span className={`${chipCls} ml-2`}>{g.kind}</span>
                  <span
                    className={`${chipCls} ml-1`}
                    style={{ color: statusColor(g.status) }}
                  >
                    {g.status}
                  </span>
                </h2>
                <p className="mt-1 text-sm">
                  <span className="font-bold" style={{ color: "var(--accent)" }}>
                    {g.leftName || "（未命名）"}
                  </span>
                  <span className="text-[var(--dim)]">（{g.leftRole}）</span>
                  <span className="mx-1 font-serif font-bold" style={{ color: "var(--gold)" }}>
                    VS
                  </span>
                  <span className="font-bold" style={{ color: "var(--vermillion)" }}>
                    {g.rightName || "（未命名）"}
                  </span>
                  <span className="text-[var(--dim)]">（{g.rightRole}）</span>
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-1">
                <button
                  type="button"
                  className={`${btnCls} px-2 py-1 text-xs`}
                  aria-label={`上移对照组 ${g.title}`}
                  disabled={moveGroup.isPending}
                  onClick={() => moveGroup.mutate({ id: g.id, direction: "up" })}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className={`${btnCls} px-2 py-1 text-xs`}
                  aria-label={`下移对照组 ${g.title}`}
                  disabled={moveGroup.isPending}
                  onClick={() => moveGroup.mutate({ id: g.id, direction: "down" })}
                >
                  ↓
                </button>
                <button
                  type="button"
                  className={`${btnCls} px-2 py-1 text-xs`}
                  aria-label={`推进对照组 ${g.title} 状态`}
                  disabled={advanceGroup.isPending}
                  onClick={() => advanceGroup.mutate(g)}
                >
                  {g.status === "未开始"
                    ? "开始对照"
                    : g.status === "对照推进中"
                      ? "分出胜负"
                      : "继续对照"}
                </button>
                <ItemActions
                  label={`对照组 ${g.title}`}
                  deleting={removeGroup.isPending}
                  onDelete={() => removeGroup.mutate(g.id)}
                  onEdit={() => {
                    setEditingGroupId(g.id);
                    setKind(g.kind);
                    setTitle(g.title);
                    setLeftName(g.leftName);
                    setLeftRole(g.leftRole);
                    setRightName(g.rightName);
                    setRightRole(g.rightRole);
                    setAxis(g.axis);
                    setMirror(g.mirror);
                    setDivergence(g.divergence);
                    setTheme(g.theme);
                    setGroupStatus(g.status);
                    setTitleError("");
                    scrollToGroupForm();
                  }}
                />
              </div>
            </div>
            {(g.axis || g.mirror || g.divergence || g.theme) && (
              <dl className="mt-2 space-y-1 text-sm">
                {g.axis && (
                  <div>
                    <dt className="inline font-medium text-[var(--dim)]">对照维度：</dt>
                    <dd className="inline whitespace-pre-wrap">{g.axis}</dd>
                  </div>
                )}
                {g.mirror && (
                  <div>
                    <dt className="inline font-medium text-[var(--dim)]">镜像点：</dt>
                    <dd className="inline whitespace-pre-wrap">{g.mirror}</dd>
                  </div>
                )}
                {g.divergence && (
                  <div>
                    <dt className="inline font-medium text-[var(--dim)]">分叉点：</dt>
                    <dd className="inline whitespace-pre-wrap">{g.divergence}</dd>
                  </div>
                )}
                {g.theme && (
                  <div>
                    <dt className="inline font-medium text-[var(--dim)]">主题对照：</dt>
                    <dd className="inline whitespace-pre-wrap">{g.theme}</dd>
                  </div>
                )}
              </dl>
            )}

            <h3 className="mt-3 font-serif text-sm font-bold">双线成长曲线</h3>
            <ContrastCurve
              group={g}
              nodes={nodes}
              chapters={chapters}
              currentChapterNum={currentChapterNum}
              onJumpChapter={onJumpChapter}
            />

            {nodes.length > 0 && (
              <ol className="mt-3 space-y-2" aria-label={`${g.title}成长对照节点`}>
                {nodes.map((m) => {
                  const chapter =
                    m.chapterNum > 0 ? chapters[m.chapterNum - 1] : undefined;
                  const isCurrent =
                    m.chapterNum > 0 && m.chapterNum === currentChapterNum;
                  return (
                    <li
                      key={m.id}
                      className="rounded-[var(--radius)] bg-[var(--surface-alt)] px-3 py-2"
                      style={
                        isCurrent
                          ? { outline: "2px solid var(--gold)", outlineOffset: "-2px" }
                          : undefined
                      }
                    >
                      <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-2">
                        <div className="min-w-0 text-right">
                          <p className="text-xs font-bold" style={{ color: "var(--accent)" }}>
                            {g.leftName || "主角方"}
                            {m.leftPower !== null && ` · ${m.leftPower}`}
                          </p>
                          <p className="mt-0.5 whitespace-pre-wrap text-xs leading-relaxed">
                            {m.leftGrowth || "（成长未填）"}
                          </p>
                        </div>
                        <div className="w-[92px] shrink-0 text-center">
                          {chapter ? (
                            <button
                              type="button"
                              className="text-xs font-bold text-[var(--accent)] underline decoration-dotted underline-offset-2"
                              aria-label={`跳到第${m.chapterNum}章`}
                              onClick={() => onJumpChapter(chapter.id)}
                            >
                              第{m.chapterNum}章
                            </button>
                          ) : (
                            <p className="text-xs text-[var(--dim)]">
                              {m.chapterNum > 0 ? `第${m.chapterNum}章` : "未定章"}
                            </p>
                          )}
                          <p
                            className="mt-0.5 text-xs font-bold"
                            style={{ color: contrastEventColor(m.eventKind) }}
                          >
                            {m.eventKind}
                          </p>
                          <p className="mt-0.5 text-[11px] leading-tight text-[var(--dim)]">
                            {contrastGapLabel(g, m)}
                          </p>
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold" style={{ color: "var(--vermillion)" }}>
                            {g.rightName || "反派方"}
                            {m.rightPower !== null && ` · ${m.rightPower}`}
                          </p>
                          <p className="mt-0.5 whitespace-pre-wrap text-xs leading-relaxed">
                            {m.rightGrowth || "（成长未填）"}
                          </p>
                        </div>
                      </div>
                      <p className="mt-1.5 text-center font-serif text-sm font-bold">
                        《{m.title}》
                        {isCurrent && (
                          <span className="ml-1 text-xs" style={{ color: "var(--gold)" }}>
                            本章节点
                          </span>
                        )}
                      </p>
                      {m.note && (
                        <p className="mt-0.5 whitespace-pre-wrap text-center text-xs text-[var(--dim)]">
                          {m.note}
                        </p>
                      )}
                      <div className="mt-1.5 flex flex-wrap items-center justify-center gap-1">
                        <button
                          type="button"
                          className={`${btnCls} px-2 py-0.5 text-xs`}
                          aria-label={`上移节点 ${m.title}`}
                          disabled={moveMilestone.isPending}
                          onClick={() => moveMilestone.mutate({ id: m.id, direction: "up" })}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className={`${btnCls} px-2 py-0.5 text-xs`}
                          aria-label={`下移节点 ${m.title}`}
                          disabled={moveMilestone.isPending}
                          onClick={() => moveMilestone.mutate({ id: m.id, direction: "down" })}
                        >
                          ↓
                        </button>
                        <ItemActions
                          label={`成长节点 ${m.title}`}
                          deleting={removeMilestone.isPending}
                          onDelete={() => removeMilestone.mutate(m.id)}
                          onEdit={() => {
                            setSelectedGroupId(g.id);
                            setEditingMilestoneId(m.id);
                            setMChapterNum(m.chapterNum > 0 ? String(m.chapterNum) : "");
                            setMTitle(m.title);
                            setMEventKind(m.eventKind);
                            setMLeftGrowth(m.leftGrowth);
                            setMRightGrowth(m.rightGrowth);
                            setMLeftPower(m.leftPower ?? 30);
                            setMRightPower(m.rightPower ?? 50);
                            setMNote(m.note);
                            setMTitleError("");
                            requestAnimationFrame(() =>
                              milestoneFormRef.current?.scrollIntoView({
                                behavior: "smooth",
                                block: "start",
                              }),
                            );
                          }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
            {!isActive && (
              <button
                type="button"
                className="mt-2 text-xs text-[var(--accent)] underline"
                onClick={() => setSelectedGroupId(g.id)}
              >
                选中这组，在下面给它加成长节点 / 铺阶段
              </button>
            )}
          </article>
        );
      })}

      {activeGroup && (
        <form
          className="mt-4 border-t border-[var(--border)] pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            const start = Number(stageStart);
            const interval = Number(stageInterval);
            if (!Number.isInteger(start) || start < 1 || start > 100000) {
              setStageError("起始章号填 1 以上的整数");
              return;
            }
            if (!Number.isInteger(interval) || interval < 1 || interval > 1000) {
              setStageError("每阶段间隔填 1–1000 之间的整数（章）");
              return;
            }
            setStageError("");
            const left = activeGroup.leftName || "主角";
            const right = activeGroup.rightName || "反派";
            const stageNames = [
              "起点对照：同处境，不同选择",
              "第一次拉开差距",
              "正面交锋，验证差距",
              "弱势方反扑",
              "镜像事件：同样的考验",
              "差距再拉开",
              "决战前夜",
              "主角反超",
              "终局对决：分出胜负",
              "胜负之后",
            ];
            applyStages.mutate({
              groupId: activeGroup.id,
              replace: stageReplace,
              milestones: stagePreview.map((s, i) => ({
                chapterNum: start + i * interval,
                title:
                  i === stagePreview.length - 1
                    ? "终局对决：分出胜负"
                    : i === stagePreview.length - 2
                      ? "主角反超"
                      : (stageNames[i] ?? `成长阶段 ${i + 1}`),
                eventKind: s.eventKind,
                leftGrowth: `${left}：这一阶段实力/地位/资源/心智到了哪一步，靠什么成长、付了什么代价（待填）`,
                rightGrowth: `${right}：这一阶段同步变强到哪一步，靠什么手段、付了什么代价（待填）`,
                leftPower: s.leftPower,
                rightPower: s.rightPower,
                note:
                  s.eventKind === "正面交锋" || s.eventKind === "终局对决"
                    ? "交锋当场验证差距：谁占上风、围观者如何判断、输的一方失去什么（待填）"
                    : "",
              })),
            });
          }}
        >
          <h2 className="font-serif text-base font-bold">
            一键铺双线成长阶段（{activeGroup.title}）
          </h2>
          <p className="mt-1 text-sm text-[var(--dim)]">
            {stagePattern}，共 {stageCount} 个阶段：
            {stagePreview
              .map((s) => `${s.eventKind} ${s.leftPower}:${s.rightPower}`)
              .join(" → ")}
            （{activeGroup.leftName || "主角方"} : {activeGroup.rightName || "反派方"}）。
            {stageReplace && nodesOf(activeGroup.id).length > 0 &&
              `会替换这组现有的 ${nodesOf(activeGroup.id).length} 个节点。`}
          </p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="contrast-stage-pattern" className={labelCls}>成长模式</label>
              <select
                id="contrast-stage-pattern"
                className={inputCls}
                value={stagePattern}
                onChange={(e) => setStagePattern(e.target.value as ContrastStagePattern)}
              >
                <option value="反派压制→主角反超">反派压制→主角反超（常用）</option>
                <option value="你追我赶交替领跑">你追我赶交替领跑</option>
                <option value="镜像同步成长">镜像同步成长</option>
              </select>
            </div>
            <div>
              <label htmlFor="contrast-stage-count" className={labelCls}>阶段数</label>
              <select
                id="contrast-stage-count"
                className={inputCls}
                value={stageCount}
                onChange={(e) => setStageCount(Number(e.target.value))}
              >
                {[3, 4, 5, 6, 7, 8, 10].map((n) => (
                  <option key={n} value={n}>
                    {n} 个阶段{n === 6 ? "（常用）" : ""}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="contrast-stage-start" className={labelCls}>起始章号</label>
              <input
                id="contrast-stage-start"
                className={inputCls}
                inputMode="numeric"
                value={stageStart}
                onChange={(e) => {
                  setStageStart(e.target.value.replace(/[^\d]/g, ""));
                  setStageError("");
                }}
                placeholder="1"
              />
            </div>
            <div>
              <label htmlFor="contrast-stage-interval" className={labelCls}>每阶段间隔（章）</label>
              <input
                id="contrast-stage-interval"
                className={inputCls}
                inputMode="numeric"
                value={stageInterval}
                onChange={(e) => {
                  setStageInterval(e.target.value.replace(/[^\d]/g, ""));
                  setStageError("");
                }}
                placeholder="10"
              />
            </div>
          </div>
          <label className="mt-2 flex cursor-pointer items-center gap-1.5 text-sm">
            <input
              type="checkbox"
              aria-label="铺阶段时替换该组原有节点"
              className="h-4 w-4 accent-[var(--accent)]"
              checked={stageReplace}
              onChange={(e) => setStageReplace(e.target.checked)}
            />
            替换这组原有节点（不勾则追加在后面）
          </label>
          {stageError && (
            <p role="alert" className="mt-1 text-sm" style={{ color: "var(--vermillion)" }}>
              {stageError}
            </p>
          )}
          <button
            type="submit"
            className={`${primaryBtnCls} mt-2 w-full`}
            disabled={applyStages.isPending}
          >
            {applyStages.isPending ? "铺设中…" : `铺 ${stageCount} 个双线成长阶段`}
          </button>
        </form>
      )}

      {activeGroup && (
        <form
          ref={milestoneFormRef}
          className="mt-4 border-t border-[var(--border)] pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!mTitle.trim()) {
              setMTitleError("节点名不能为空，例如「第一次交锋，主角落败」");
              return;
            }
            setMTitleError("");
            saveMilestone.mutate();
          }}
        >
          <h2 className="font-serif text-base font-bold">
            {editingMilestoneId ? "编辑成长对照节点" : "加成长对照节点"}
            <span className="ml-2 text-sm font-normal text-[var(--dim)]">
              {activeGroup.title}：{activeGroup.leftName || "主角方"} ↔{" "}
              {activeGroup.rightName || "反派方"}
            </span>
          </h2>
          {groups.length > 1 && (
            <div className="mt-2">
              <label htmlFor="contrast-milestone-group" className={labelCls}>所属对照组</label>
              <select
                id="contrast-milestone-group"
                className={inputCls}
                value={activeGroup.id}
                onChange={(e) => setSelectedGroupId(Number(e.target.value))}
              >
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.title}（{g.leftName || "主角方"} ↔ {g.rightName || "反派方"}）
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="mt-2 grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="contrast-milestone-title" className={labelCls}>节点名</label>
              <input
                id="contrast-milestone-title"
                {...FIELDS.saveContrastMilestone.title}
                className={inputCls}
                value={mTitle}
                onChange={(e) => {
                  setMTitle(e.target.value);
                  setMTitleError("");
                }}
                placeholder="例如：第一次交锋，主角落败"
              />
            </div>
            <div>
              <label htmlFor="contrast-milestone-chapter" className={labelCls}>计划章号（空=未定）</label>
              <input
                id="contrast-milestone-chapter"
                {...FIELDS.saveContrastMilestone.chapterNum}
                className={inputCls}
                inputMode="numeric"
                value={mChapterNum}
                onChange={(e) => setMChapterNum(e.target.value.replace(/[^\d]/g, ""))}
                placeholder={currentChapterNum > 0 ? `当前第${currentChapterNum}章` : "例如 30"}
              />
            </div>
            <div className="col-span-2">
              <label htmlFor="contrast-milestone-event" className={labelCls}>事件类型</label>
              <select
                id="contrast-milestone-event"
                className={inputCls}
                value={mEventKind}
                onChange={(e) => setMEventKind(e.target.value as ContrastEventKind)}
              >
                {CONTRAST_EVENT_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k} — {CONTRAST_EVENT_HINTS[k]}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {mTitleError && (
            <p role="alert" className="mt-1 text-sm" style={{ color: "var(--vermillion)" }}>
              {mTitleError}
            </p>
          )}
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <div>
              <label htmlFor="contrast-milestone-left" className={labelCls}>
                {activeGroup.leftName || "主角方"}这一阶段的成长
              </label>
              <textarea
                id="contrast-milestone-left"
                {...FIELDS.saveContrastMilestone.leftGrowth}
                className={inputCls}
                rows={3}
                value={mLeftGrowth}
                onChange={(e) => setMLeftGrowth(e.target.value)}
                placeholder="实力/地位/资源/心智到了哪一步，靠什么成长，付了什么代价…"
              />
              <div className="mt-1 flex items-center gap-2">
                <span className="shrink-0 text-xs" style={{ color: "var(--accent)" }}>
                  实力
                </span>
                <input
                  aria-label={`${activeGroup.leftName || "主角方"}实力值`}
                  {...FIELDS.saveContrastMilestone.leftPower}
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  className="min-w-0 flex-1 accent-[var(--accent)]"
                  value={mLeftPower}
                  onChange={(e) => setMLeftPower(Number(e.target.value))}
                />
                <span className="w-8 shrink-0 text-right font-serif font-bold">{mLeftPower}</span>
              </div>
            </div>
            <div>
              <label htmlFor="contrast-milestone-right" className={labelCls}>
                {activeGroup.rightName || "反派方"}这一阶段的成长（反派也要变强）
              </label>
              <textarea
                id="contrast-milestone-right"
                {...FIELDS.saveContrastMilestone.rightGrowth}
                className={inputCls}
                rows={3}
                value={mRightGrowth}
                onChange={(e) => setMRightGrowth(e.target.value)}
                placeholder="他同步变强到哪一步，靠什么手段，付了什么代价…"
              />
              <div className="mt-1 flex items-center gap-2">
                <span className="shrink-0 text-xs" style={{ color: "var(--vermillion)" }}>
                  实力
                </span>
                <input
                  aria-label={`${activeGroup.rightName || "反派方"}实力值`}
                  {...FIELDS.saveContrastMilestone.rightPower}
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  className="min-w-0 flex-1 accent-[var(--vermillion)]"
                  value={mRightPower}
                  onChange={(e) => setMRightPower(Number(e.target.value))}
                />
                <span className="w-8 shrink-0 text-right font-serif font-bold">{mRightPower}</span>
              </div>
            </div>
          </div>
          <p className="mt-1 text-xs text-[var(--dim)]">
            {mLeftPower === mRightPower
              ? "势均力敌"
              : mLeftPower > mRightPower
                ? `${activeGroup.leftName || "主角方"}领先 ${mLeftPower - mRightPower}`
                : `${activeGroup.rightName || "反派方"}领先 ${mRightPower - mLeftPower}`}
            {Math.abs(mLeftPower - mRightPower) >= 40 && "，差距过大，交锋会没悬念"}
          </p>
          <div className="mt-2">
            <label htmlFor="contrast-milestone-note" className={labelCls}>备注（交锋结果 / 围观者判断 / 谁失去什么）</label>
            <input
              id="contrast-milestone-note"
              {...FIELDS.saveContrastMilestone.note}
              className={inputCls}
              value={mNote}
              onChange={(e) => setMNote(e.target.value)}
              placeholder="例如：当众落败，围观者都觉得主角完了，反派夺走秘境名额"
            />
          </div>
          <div className="mt-3 flex gap-2">
            <button type="submit" className={`${primaryBtnCls} flex-1`} disabled={saveMilestone.isPending}>
              {saveMilestone.isPending
                ? "保存中…"
                : editingMilestoneId
                  ? "保存节点修改"
                  : "添加成长节点"}
            </button>
            {editingMilestoneId && (
              <button type="button" className={btnCls} onClick={resetMilestoneForm}>
                取消编辑
              </button>
            )}
          </div>
        </form>
      )}

      <form
        ref={groupFormRef}
        className="mt-4 border-t border-[var(--border)] pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) {
            setTitleError("对照组名不能为空，例如「主角↔反派」");
            return;
          }
          setTitleError("");
          saveGroup.mutate();
        }}
      >
        <h2 className="font-serif text-base font-bold">
          {editingGroupId ? "编辑对照组" : "新建对照组"}
        </h2>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="contrast-group-kind" className={labelCls}>对照类型</label>
            <select
              id="contrast-group-kind"
              className={inputCls}
              value={kind}
              onChange={(e) => setKind(e.target.value as ContrastKind)}
            >
              {CONTRAST_KINDS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="contrast-group-status" className={labelCls}>状态</label>
            <select
              id="contrast-group-status"
              className={inputCls}
              value={groupStatus}
              onChange={(e) =>
                setGroupStatus(e.target.value as (typeof CONTRAST_STATUSES)[number])
              }
            >
              {CONTRAST_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>
        <p className="mt-1 text-xs text-[var(--dim)]">{CONTRAST_KIND_HINTS[kind]}</p>
        {!editingGroupId && (
          <button
            type="button"
            className="mt-1 text-xs text-[var(--accent)] underline"
            onClick={() => applyTemplate(kind)}
          >
            套用「{kind}」模板（填对照维度/镜像点/分叉点/主题对照）
          </button>
        )}
        <div className="mt-2">
          <label htmlFor="contrast-group-title" className={labelCls}>对照组名</label>
          <input
            id="contrast-group-title"
            {...FIELDS.saveContrastGroup.title}
            className={inputCls}
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setTitleError("");
            }}
            placeholder="例如：主角↔反派"
          />
          {titleError && (
            <p role="alert" className="mt-1 text-sm" style={{ color: "var(--vermillion)" }}>
              {titleError}
            </p>
          )}
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="contrast-left-name" className={labelCls}>主角方 · 名字</label>
            <input
              id="contrast-left-name"
              {...FIELDS.saveContrastGroup.leftName}
              className={inputCls}
              value={leftName}
              onChange={(e) => setLeftName(e.target.value)}
              placeholder="主角名字"
            />
          </div>
          <div>
            <label htmlFor="contrast-left-role" className={labelCls}>主角方 · 身份</label>
            <input
              id="contrast-left-role"
              {...FIELDS.saveContrastGroup.leftRole}
              className={inputCls}
              value={leftRole}
              onChange={(e) => setLeftRole(e.target.value)}
              placeholder="主角"
            />
          </div>
          <div>
            <label htmlFor="contrast-right-name" className={labelCls}>反派方 · 名字</label>
            <input
              id="contrast-right-name"
              {...FIELDS.saveContrastGroup.rightName}
              className={inputCls}
              value={rightName}
              onChange={(e) => setRightName(e.target.value)}
              placeholder="反派/对照者名字"
            />
          </div>
          <div>
            <label htmlFor="contrast-right-role" className={labelCls}>反派方 · 身份</label>
            <input
              id="contrast-right-role"
              {...FIELDS.saveContrastGroup.rightRole}
              className={inputCls}
              value={rightRole}
              onChange={(e) => setRightRole(e.target.value)}
              placeholder="反派"
            />
          </div>
        </div>
        <div className="mt-2 space-y-2">
          <div>
            <label htmlFor="contrast-axis" className={labelCls}>对照维度（在哪几条轴上对照）</label>
            <textarea
              id="contrast-axis"
              {...FIELDS.saveContrastGroup.axis}
              className={inputCls}
              rows={2}
              value={axis}
              onChange={(e) => setAxis(e.target.value)}
              placeholder="出身：__ vs __；资源：__ vs __；性格：__ vs __；成长路径：__ vs __"
            />
          </div>
          <div>
            <label htmlFor="contrast-mirror" className={labelCls}>镜像点（同起点 / 同处境 / 同遭遇）</label>
            <textarea
              id="contrast-mirror"
              {...FIELDS.saveContrastGroup.mirror}
              className={inputCls}
              rows={2}
              value={mirror}
              onChange={(e) => setMirror(e.target.value)}
              placeholder="两人相同或相似的地方：都出身__、都遭遇__、都想要__…"
            />
          </div>
          <div>
            <label htmlFor="contrast-divergence" className={labelCls}>分叉点（同样处境，不同选择）</label>
            <textarea
              id="contrast-divergence"
              {...FIELDS.saveContrastGroup.divergence}
              className={inputCls}
              rows={2}
              value={divergence}
              onChange={(e) => setDivergence(e.target.value)}
              placeholder="面对同样的__，主角选择__，反派选择__，由此走向相反…"
            />
          </div>
          <div>
            <label htmlFor="contrast-theme" className={labelCls}>主题对照（这组对照想说明什么）</label>
            <textarea
              id="contrast-theme"
              {...FIELDS.saveContrastGroup.theme}
              className={inputCls}
              rows={2}
              value={theme}
              onChange={(e) => setTheme(e.target.value)}
              placeholder="例如：靠自己挣来的 vs 靠掠夺偷来的；守底线的人最终赢无底线的人"
            />
          </div>
        </div>
        <div className="mt-3 flex gap-2">
          <button type="submit" className={`${primaryBtnCls} flex-1`} disabled={saveGroup.isPending}>
            {saveGroup.isPending
              ? "保存中…"
              : editingGroupId
                ? "保存对照组修改"
                : "添加对照组"}
          </button>
          {editingGroupId && (
            <button type="button" className={btnCls} onClick={resetGroupForm}>
              取消编辑
            </button>
          )}
        </div>
      </form>
    </section>
  );
}

function NovelSettings({
  novel,
  invalidate,
  onError,
  onDeleted,
}: {
  novel: Novel;
  invalidate: () => void;
  onError: (e: Error) => void;
  onDeleted: () => void;
}) {
  const [form, setForm] = useState({
    title: novel.title,
    genre: novel.genre,
    status: novel.status,
    synopsis: novel.synopsis,
    styleNotes: novel.styleNotes,
  });
  const [loadedId, setLoadedId] = useState(novel.id);
  const [saved, setSaved] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  if (loadedId !== novel.id) {
    setLoadedId(novel.id);
    setForm({
      title: novel.title,
      genre: novel.genre,
      status: novel.status,
      synopsis: novel.synopsis,
      styleNotes: novel.styleNotes,
    });
    setSaved(false);
    setConfirmDelete(false);
  }

  const save = useMutation({
    // 完整大纲/卷纲在「大纲」页编辑，这里原样带上当前值，避免覆盖。
    mutationFn: () =>
      api.updateNovel({
        id: novel.id,
        ...form,
        title: form.title.trim(),
        outline: novel.outline,
        volumeOutline: novel.volumeOutline,
      }),
    onSuccess: () => {
      setSaved(true);
      invalidate();
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: () => api.deleteNovel({ id: novel.id }),
    onSuccess: () => {
      invalidate();
      onDeleted();
    },
    onError,
  });

  const set = (patch: Partial<typeof form>) => {
    setForm((f) => ({ ...f, ...patch }));
    setSaved(false);
  };

  return (
    <section aria-label="小说设定" className="space-y-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <div>
        <label htmlFor="novel-title" className={labelCls}>书名</label>
        <input id="novel-title" {...FIELDS.updateNovel.title} className={inputCls} value={form.title}
          onChange={(e) => set({ title: e.target.value })} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="novel-genre" className={labelCls}>题材</label>
          <input id="novel-genre" {...FIELDS.updateNovel.genre} className={inputCls} value={form.genre}
            onChange={(e) => set({ genre: e.target.value })} placeholder="悬疑 / 言情 / 玄幻…" />
        </div>
        <div>
          <label htmlFor="novel-status" className={labelCls}>状态</label>
          <select id="novel-status" className={inputCls} value={form.status}
            onChange={(e) => set({ status: e.target.value as Novel["status"] })}>
            {NOVEL_STATUSES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label htmlFor="novel-synopsis" className={labelCls}>简介</label>
        <textarea id="novel-synopsis" {...FIELDS.updateNovel.synopsis} className={inputCls} rows={3} value={form.synopsis}
          onChange={(e) => set({ synopsis: e.target.value })} />
      </div>
      <p className="rounded-[var(--radius)] bg-[var(--surface-alt)] px-3 py-2 text-sm text-[var(--dim)]">
        完整大纲与卷纲在「大纲」页编辑
        {novel.outlineWordCount > 0
          ? `（完整大纲 ${novel.outlineWordCount.toLocaleString()} 字，细纲 ${novel.detailedOutlineCount}/${novel.chapterCount} 章）`
          : "（完整大纲还没填）"}
        。
      </p>
      <div>
        <label htmlFor="novel-style" className={labelCls}>文风要求（会拼进 AI 提示词）</label>
        <textarea id="novel-style" {...FIELDS.updateNovel.styleNotes} className={inputCls} rows={3} value={form.styleNotes}
          onChange={(e) => set({ styleNotes: e.target.value })}
          placeholder="视角、句式、禁忌词、对话比例…" />
      </div>
      <div className="flex items-center gap-3">
        <button type="button" className={primaryBtnCls} disabled={save.isPending || !form.title.trim()}
          onClick={() => save.mutate()}>
          {save.isPending ? "保存中…" : "保存设定"}
        </button>
        {saved && <span role="status" className="text-sm text-[var(--dim)]">已保存</span>}
      </div>
      <div className="border-t border-[var(--border)] pt-3">
        {confirmDelete ? (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-[var(--vermillion)]">
              删除《{novel.title}》及全部章节资料？不可恢复。
            </span>
            <button type="button" disabled={remove.isPending}
              className="rounded-[var(--radius)] border border-[var(--vermillion)] px-3 py-1.5 text-[var(--vermillion)]"
              onClick={() => remove.mutate()}>
              确认删除整本
            </button>
            <button type="button" className={btnCls} onClick={() => setConfirmDelete(false)}>
              取消
            </button>
          </div>
        ) : (
          <button type="button" className="text-sm text-[var(--vermillion)]"
            onClick={() => setConfirmDelete(true)}>
            删除这本小说…
          </button>
        )}
      </div>
    </section>
  );
}

function PanelShell({
  title,
  emptyText,
  children,
}: {
  title: string;
  emptyText?: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={title} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      {emptyText && <p className="mb-3 text-sm text-[var(--dim)]">{emptyText}</p>}
      {children}
    </section>
  );
}

function ItemActions({
  label,
  onEdit,
  onDelete,
  deleting,
}: {
  label: string;
  onEdit: () => void;
  onDelete: () => void;
  deleting: boolean;
}) {
  const [confirm, setConfirm] = useState(false);
  if (confirm) {
    return (
      <span className="flex shrink-0 items-center gap-1 text-xs">
        <button type="button" aria-label={`确认删除${label}`} disabled={deleting}
          className="rounded border border-[var(--vermillion)] px-2 py-1 text-[var(--vermillion)]"
          onClick={onDelete}>
          确认删除
        </button>
        <button type="button" className="px-2 py-1" onClick={() => setConfirm(false)}>
          取消
        </button>
      </span>
    );
  }
  return (
    <span className="flex shrink-0 gap-1">
      <button type="button" aria-label={`编辑${label}`} className={`${btnCls} px-2 py-1 text-xs`} onClick={onEdit}>
        编辑
      </button>
      <button type="button" aria-label={`删除${label}`} className="px-2 py-1 text-xs text-[var(--vermillion)]"
        onClick={() => setConfirm(true)}>
        删除
      </button>
    </span>
  );
}

function CharactersPanel({
  novelId,
  items,
  invalidate,
  onError,
}: {
  novelId: number;
  items: Character[];
  invalidate: () => void;
  onError: (e: Error) => void;
}) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [profile, setProfile] = useState("");
  const [nameError, setNameError] = useState("");

  const save = useMutation({
    mutationFn: () =>
      api.saveCharacter({ id: editingId, novelId, name: name.trim(), role, profile }),
    onSuccess: () => {
      setEditingId(null);
      setName("");
      setRole("");
      setProfile("");
      invalidate();
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteCharacter({ id }),
    onSuccess: invalidate,
    onError,
  });

  return (
    <PanelShell
      title="人物"
      emptyText={items.length === 0 ? "还没有人物卡。先建主角：名字、定位、性格与秘密，AI 组装时会带上。" : undefined}
    >
      <ul className="space-y-3">
        {items.map((c) => (
          <li key={c.id} className="border-b border-[var(--border)] pb-3 last:border-0">
            <div className="flex items-start justify-between gap-2">
              <p className="font-serif font-bold">
                {c.name}
                {c.role && <span className={`${chipCls} ml-2 font-sans font-normal`}>{c.role}</span>}
              </p>
              <ItemActions
                label={`人物 ${c.name}`}
                deleting={remove.isPending}
                onEdit={() => {
                  setEditingId(c.id);
                  setName(c.name);
                  setRole(c.role);
                  setProfile(c.profile);
                }}
                onDelete={() => remove.mutate(c.id)}
              />
            </div>
            {c.profile && <p className="mt-1 whitespace-pre-wrap text-sm text-[var(--dim)]">{c.profile}</p>}
          </li>
        ))}
      </ul>
      <form
        className="mt-4 space-y-2 border-t border-[var(--border)] pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) {
            setNameError("人物名不能为空");
            return;
          }
          save.mutate();
        }}
      >
        <p className="text-sm font-medium">{editingId ? "编辑人物" : "新增人物"}</p>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="char-name" className={labelCls}>姓名 *</label>
            <input id="char-name" {...FIELDS.saveCharacter.name} required={false} className={inputCls} value={name}
              onChange={(e) => { setName(e.target.value); setNameError(""); }} />
          </div>
          <div>
            <label htmlFor="char-role" className={labelCls}>定位</label>
            <input id="char-role" {...FIELDS.saveCharacter.role} className={inputCls} value={role}
              onChange={(e) => setRole(e.target.value)} placeholder="主角 / 反派 / 配角…" />
          </div>
        </div>
        {nameError && <p role="alert" className="text-sm text-[var(--vermillion)]">{nameError}</p>}
        <div>
          <label htmlFor="char-profile" className={labelCls}>设定（性格、背景、关系、秘密、说话方式）</label>
          <textarea id="char-profile" {...FIELDS.saveCharacter.profile} className={inputCls} rows={4} value={profile}
            onChange={(e) => setProfile(e.target.value)} />
        </div>
        <div className="flex gap-2">
          <button type="submit" className={primaryBtnCls} disabled={save.isPending}>
            {editingId ? "保存人物" : "添加人物"}
          </button>
          {editingId && (
            <button type="button" className={btnCls}
              onClick={() => { setEditingId(null); setName(""); setRole(""); setProfile(""); }}>
              取消编辑
            </button>
          )}
        </div>
      </form>
    </PanelShell>
  );
}

function WorldPanel({
  novelId,
  items,
  invalidate,
  onError,
}: {
  novelId: number;
  items: WorldEntry[];
  invalidate: () => void;
  onError: (e: Error) => void;
}) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [category, setCategory] = useState("");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [titleError, setTitleError] = useState("");

  const save = useMutation({
    mutationFn: () =>
      api.saveWorldEntry({ id: editingId, novelId, category, title: title.trim(), content }),
    onSuccess: () => {
      setEditingId(null);
      setCategory("");
      setTitle("");
      setContent("");
      invalidate();
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteWorldEntry({ id }),
    onSuccess: invalidate,
    onError,
  });

  return (
    <PanelShell
      title="世界观与规则"
      emptyText={items.length === 0 ? "还没有世界观条目。把硬规则写下来（力量体系、禁忌、地理、势力），AI 组装时会带上，避免写崩设定。" : undefined}
    >
      <ul className="space-y-3">
        {items.map((w) => (
          <li key={w.id} className="border-b border-[var(--border)] pb-3 last:border-0">
            <div className="flex items-start justify-between gap-2">
              <p className="font-serif font-bold">
                {w.category && <span className={`${chipCls} mr-2 font-sans font-normal`}>{w.category}</span>}
                {w.title}
              </p>
              <ItemActions
                label={`条目 ${w.title}`}
                deleting={remove.isPending}
                onEdit={() => {
                  setEditingId(w.id);
                  setCategory(w.category);
                  setTitle(w.title);
                  setContent(w.content);
                }}
                onDelete={() => remove.mutate(w.id)}
              />
            </div>
            {w.content && <p className="mt-1 whitespace-pre-wrap text-sm text-[var(--dim)]">{w.content}</p>}
          </li>
        ))}
      </ul>
      <form
        className="mt-4 space-y-2 border-t border-[var(--border)] pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) {
            setTitleError("条目标题不能为空");
            return;
          }
          save.mutate();
        }}
      >
        <p className="text-sm font-medium">{editingId ? "编辑条目" : "新增条目"}</p>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="world-category" className={labelCls}>分类</label>
            <input id="world-category" {...FIELDS.saveWorldEntry.category} className={inputCls} value={category}
              onChange={(e) => setCategory(e.target.value)} placeholder="规则 / 地理 / 势力…" />
          </div>
          <div>
            <label htmlFor="world-title" className={labelCls}>标题 *</label>
            <input id="world-title" {...FIELDS.saveWorldEntry.title} required={false} className={inputCls} value={title}
              onChange={(e) => { setTitle(e.target.value); setTitleError(""); }} />
          </div>
        </div>
        {titleError && <p role="alert" className="text-sm text-[var(--vermillion)]">{titleError}</p>}
        <div>
          <label htmlFor="world-content" className={labelCls}>内容</label>
          <textarea id="world-content" {...FIELDS.saveWorldEntry.content} className={inputCls} rows={4} value={content}
            onChange={(e) => setContent(e.target.value)} />
        </div>
        <div className="flex gap-2">
          <button type="submit" className={primaryBtnCls} disabled={save.isPending}>
            {editingId ? "保存条目" : "添加条目"}
          </button>
          {editingId && (
            <button type="button" className={btnCls}
              onClick={() => { setEditingId(null); setCategory(""); setTitle(""); setContent(""); }}>
              取消编辑
            </button>
          )}
        </div>
      </form>
    </PanelShell>
  );
}

function ForeshadowsPanel({
  novelId,
  items,
  invalidate,
  onError,
}: {
  novelId: number;
  items: Foreshadow[];
  invalidate: () => void;
  onError: (e: Error) => void;
}) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [detail, setDetail] = useState("");
  const [planted, setPlanted] = useState("");
  const [payoff, setPayoff] = useState("");
  const [status, setStatus] = useState<(typeof FORESHADOW_STATUSES)[number]>("已埋设");
  const [titleError, setTitleError] = useState("");
  const [filter, setFilter] = useState<"全部" | "未回收">("全部");

  const save = useMutation({
    mutationFn: () =>
      api.saveForeshadow({
        id: editingId,
        novelId,
        title: title.trim(),
        detail,
        plantedChapter: planted,
        plannedPayoff: payoff,
        status,
      }),
    onSuccess: () => {
      setEditingId(null);
      setTitle("");
      setDetail("");
      setPlanted("");
      setPayoff("");
      setStatus("已埋设");
      invalidate();
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteForeshadow({ id }),
    onSuccess: invalidate,
    onError,
  });
  const quickStatus = useMutation({
    mutationFn: (f: Foreshadow) =>
      api.saveForeshadow({
        id: f.id,
        novelId,
        title: f.title,
        detail: f.detail,
        plantedChapter: f.plantedChapter,
        plannedPayoff: f.plannedPayoff,
        status: f.status === "已回收" ? "已埋设" : "已回收",
      }),
    onSuccess: invalidate,
    onError,
  });

  const shown = items.filter(
    (f) => filter === "全部" || f.status === "已埋设" || f.status === "推进中",
  );

  return (
    <PanelShell
      title="伏笔追踪"
      emptyText={items.length === 0 ? "还没有伏笔。埋了什么、计划在哪回收，记在这里，未回收的会自动拼进 AI 提示词提醒回收。" : undefined}
    >
      {items.length > 0 && (
        <div className="mb-3 flex gap-2">
          {(["全部", "未回收"] as const).map((f) => (
            <button key={f} type="button" aria-pressed={filter === f}
              className={filter === f ? primaryBtnCls : btnCls}
              onClick={() => setFilter(f)}>
              {f}
            </button>
          ))}
        </div>
      )}
      <ul className="space-y-3">
        {shown.map((f) => (
          <li key={f.id} className="border-b border-[var(--border)] pb-3 last:border-0">
            <div className="flex items-start justify-between gap-2">
              <p className="font-serif font-bold">
                {f.title}
                <span className={`${chipCls} ml-2 font-sans font-normal`} style={{ color: statusColor(f.status) }}>
                  {f.status}
                </span>
              </p>
              <ItemActions
                label={`伏笔 ${f.title}`}
                deleting={remove.isPending}
                onEdit={() => {
                  setEditingId(f.id);
                  setTitle(f.title);
                  setDetail(f.detail);
                  setPlanted(f.plantedChapter);
                  setPayoff(f.plannedPayoff);
                  setStatus(f.status);
                }}
                onDelete={() => remove.mutate(f.id)}
              />
            </div>
            {(f.plantedChapter || f.plannedPayoff) && (
              <p className="mt-1 text-xs text-[var(--dim)]">
                {f.plantedChapter && <>埋设：{f.plantedChapter}</>}
                {f.plantedChapter && f.plannedPayoff && " · "}
                {f.plannedPayoff && <>计划回收：{f.plannedPayoff}</>}
              </p>
            )}
            {f.detail && <p className="mt-1 whitespace-pre-wrap text-sm text-[var(--dim)]">{f.detail}</p>}
            <button type="button" className="mt-1 text-xs text-[var(--accent)] underline"
              disabled={quickStatus.isPending}
              onClick={() => quickStatus.mutate(f)}>
              {f.status === "已回收" ? "改回未回收" : "标记已回收"}
            </button>
          </li>
        ))}
        {items.length > 0 && shown.length === 0 && (
          <li className="text-sm text-[var(--dim)]">没有未回收的伏笔，坑都填上了。</li>
        )}
      </ul>
      <form
        className="mt-4 space-y-2 border-t border-[var(--border)] pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) {
            setTitleError("伏笔名不能为空");
            return;
          }
          save.mutate();
        }}
      >
        <p className="text-sm font-medium">{editingId ? "编辑伏笔" : "新增伏笔"}</p>
        <div>
          <label htmlFor="fore-title" className={labelCls}>伏笔 *</label>
          <input id="fore-title" {...FIELDS.saveForeshadow.title} required={false} className={inputCls} value={title}
            onChange={(e) => { setTitle(e.target.value); setTitleError(""); }}
            placeholder="例如：主角左手腕的旧疤" />
        </div>
        {titleError && <p role="alert" className="text-sm text-[var(--vermillion)]">{titleError}</p>}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="fore-planted" className={labelCls}>埋设章节</label>
            <input id="fore-planted" {...FIELDS.saveForeshadow.plantedChapter} className={inputCls} value={planted}
              onChange={(e) => setPlanted(e.target.value)} placeholder="第3章" />
          </div>
          <div>
            <label htmlFor="fore-payoff" className={labelCls}>计划回收</label>
            <input id="fore-payoff" {...FIELDS.saveForeshadow.plannedPayoff} className={inputCls} value={payoff}
              onChange={(e) => setPayoff(e.target.value)} placeholder="第二卷末 / 第40章左右" />
          </div>
        </div>
        <div>
          <label htmlFor="fore-status" className={labelCls}>状态</label>
          <select id="fore-status" className={inputCls} value={status}
            onChange={(e) => setStatus(e.target.value as (typeof FORESHADOW_STATUSES)[number])}>
            {FORESHADOW_STATUSES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="fore-detail" className={labelCls}>细节 / 真相</label>
          <textarea id="fore-detail" {...FIELDS.saveForeshadow.detail} className={inputCls} rows={3} value={detail}
            onChange={(e) => setDetail(e.target.value)}
            placeholder="表面是什么、真相是什么、回收时要揭晓什么…" />
        </div>
        <div className="flex gap-2">
          <button type="submit" className={primaryBtnCls} disabled={save.isPending}>
            {editingId ? "保存伏笔" : "添加伏笔"}
          </button>
          {editingId && (
            <button type="button" className={btnCls}
              onClick={() => {
                setEditingId(null); setTitle(""); setDetail("");
                setPlanted(""); setPayoff(""); setStatus("已埋设");
              }}>
              取消编辑
            </button>
          )}
        </div>
      </form>
    </PanelShell>
  );
}

function MaterialsPanel({
  novelId,
  items,
  invalidate,
  onError,
}: {
  novelId: number;
  items: Material[];
  invalidate: () => void;
  onError: (e: Error) => void;
}) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [kind, setKind] = useState<(typeof MATERIAL_KINDS)[number]>("封面");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [titleError, setTitleError] = useState("");
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const save = useMutation({
    mutationFn: () =>
      api.saveMaterial({ id: editingId, novelId, kind, title: title.trim(), content }),
    onSuccess: () => {
      setEditingId(null);
      setTitle("");
      setContent("");
      invalidate();
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteMaterial({ id }),
    onSuccess: invalidate,
    onError,
  });

  const copyContent = async (m: Material) => {
    try {
      await navigator.clipboard.writeText(m.content);
      setCopiedId(m.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      onError(new Error("复制失败，请长按文本手动复制"));
    }
  };

  return (
    <PanelShell
      title="素材"
      emptyText={items.length === 0 ? "还没有素材。封面提示词、人物参考图链接、音色描述、H3 分镜提示词都可以记在这里，随用随复制。" : undefined}
    >
      <ul className="space-y-3">
        {items.map((m) => (
          <li key={m.id} className="border-b border-[var(--border)] pb-3 last:border-0">
            <div className="flex items-start justify-between gap-2">
              <p className="font-serif font-bold">
                <span className={`${chipCls} mr-2 font-sans font-normal`}>{m.kind}</span>
                {m.title}
              </p>
              <ItemActions
                label={`素材 ${m.title}`}
                deleting={remove.isPending}
                onEdit={() => {
                  setEditingId(m.id);
                  setKind(m.kind);
                  setTitle(m.title);
                  setContent(m.content);
                }}
                onDelete={() => remove.mutate(m.id)}
              />
            </div>
            {m.content &&
              (/^https?:\/\/\S+$/.test(m.content.trim()) ? (
                <a href={m.content.trim()} target="_blank" rel="noreferrer"
                  className="mt-1 block break-all text-sm text-[var(--accent)] underline">
                  {m.content.trim()}
                </a>
              ) : (
                <p className="mt-1 whitespace-pre-wrap break-words text-sm text-[var(--dim)]">{m.content}</p>
              ))}
            {m.content && (
              <button type="button" className="mt-1 text-xs text-[var(--accent)] underline"
                onClick={() => void copyContent(m)}>
                {copiedId === m.id ? "已复制" : "复制内容"}
              </button>
            )}
          </li>
        ))}
      </ul>
      <form
        className="mt-4 space-y-2 border-t border-[var(--border)] pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) {
            setTitleError("素材名不能为空");
            return;
          }
          save.mutate();
        }}
      >
        <p className="text-sm font-medium">{editingId ? "编辑素材" : "新增素材"}</p>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="mat-kind" className={labelCls}>类型</label>
            <select id="mat-kind" className={inputCls} value={kind}
              onChange={(e) => setKind(e.target.value as (typeof MATERIAL_KINDS)[number])}>
              {MATERIAL_KINDS.map((k) => (
                <option key={k} value={k}>{k}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="mat-title" className={labelCls}>名称 *</label>
            <input id="mat-title" {...FIELDS.saveMaterial.title} required={false} className={inputCls} value={title}
              onChange={(e) => { setTitle(e.target.value); setTitleError(""); }}
              placeholder="例如：封面定稿提示词" />
          </div>
        </div>
        {titleError && <p role="alert" className="text-sm text-[var(--vermillion)]">{titleError}</p>}
        <div>
          <label htmlFor="mat-content" className={labelCls}>内容（提示词 / 链接 / 描述）</label>
          <textarea id="mat-content" {...FIELDS.saveMaterial.content} className={inputCls} rows={4} value={content}
            onChange={(e) => setContent(e.target.value)} />
        </div>
        <div className="flex gap-2">
          <button type="submit" className={primaryBtnCls} disabled={save.isPending}>
            {editingId ? "保存素材" : "添加素材"}
          </button>
          {editingId && (
            <button type="button" className={btnCls}
              onClick={() => { setEditingId(null); setTitle(""); setContent(""); }}>
              取消编辑
            </button>
          )}
        </div>
      </form>
    </PanelShell>
  );
}

function parseImportedChapters(text: string): Array<{ title: string; content: string }> {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const headingRe =
    /^(?:#{1,3}\s*)?(第[0-9一二三四五六七八九十百千零两]+章[^\n]{0,60}|Chapter\s+\d+[^\n]{0,60})$/;
  const chapters: Array<{ title: string; content: string }> = [];
  let current: { title: string; lines: string[] } | null = null;
  for (const line of lines) {
    const m = line.trim().match(headingRe);
    if (m) {
      if (current) chapters.push({ title: current.title, content: current.lines.join("\n").trim() });
      current = { title: (m[1] ?? line.trim()).slice(0, 100), lines: [] };
    } else if (current) {
      current.lines.push(line);
    } else if (line.trim()) {
      current = { title: "序章", lines: [line] };
    }
  }
  if (current) chapters.push({ title: current.title, content: current.lines.join("\n").trim() });
  return chapters.filter((c) => c.title || c.content);
}

function ImportDialog({
  onClose,
  onNotice,
  onImported,
}: {
  onClose: () => void;
  onNotice: (msg: string) => void;
  onImported: (novelId: number) => void;
}) {
  const [title, setTitle] = useState("");
  const [genre, setGenre] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const parsed = text.trim() ? parseImportedChapters(text) : [];
  const totalWords = parsed.reduce((s, c) => s + countWords(c.content), 0);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="导入小说"
      className="fixed inset-0 z-40 overflow-y-auto bg-black/50 px-3 py-6"
      onClick={onClose}
    >
      <div
        className="mx-auto max-w-2xl rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 pb-safe text-[var(--text)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2">
          <h2 className="font-serif text-lg font-bold">导入 TXT / Markdown</h2>
          <button type="button" aria-label="关闭导入" className={`${btnCls} ml-auto`} onClick={onClose}>
            关闭
          </button>
        </div>
        <p className="mt-1 text-xs text-[var(--dim)]">
          按「第X章」标题或 Markdown 标题自动拆章建书；没有章节标题时整篇作为一章。
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="import-title" className={labelCls}>书名</label>
            <input id="import-title" {...FIELDS.importNovel.title} className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="导入的书名" />
          </div>
          <div>
            <label htmlFor="import-genre" className={labelCls}>题材（可选）</label>
            <input id="import-genre" aria-label="题材" {...FIELDS.importNovel.genre} className={inputCls} value={genre} onChange={(e) => setGenre(e.target.value)} />
          </div>
        </div>
        <div className="mt-3">
          <label htmlFor="import-file" className={labelCls}>选择文件（.txt / .md）</label>
          <input
            id="import-file" aria-label="选择导入文件"
            type="file"
            accept=".txt,.md,.markdown,text/plain,text/markdown"
            className={inputCls}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              if (!title.trim()) setTitle(file.name.replace(/\.(txt|md|markdown)$/i, ""));
              void file.text().then(setText).catch(() => onNotice("读文件失败，换个文件或直接粘贴文本。"));
            }}
          />
        </div>
        <div className="mt-3">
          <label htmlFor="import-text" className={labelCls}>或直接粘贴全文</label>
          <textarea
            id="import-text"
            className={inputCls}
            rows={8}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={"第一章 标题\n正文…\n\n第二章 标题\n正文…"}
          />
        </div>
        {parsed.length > 0 && (
          <p className="mt-2 text-sm text-[var(--dim)]">
            将拆成 {parsed.length} 章，共 {totalWords.toLocaleString()} 字
            {parsed[0] ? `，第一章《${parsed[0].title}》` : ""}
            {parsed.length > 1 && parsed[parsed.length - 1]
              ? `，最后一章《${parsed[parsed.length - 1]?.title}》`
              : ""}
            。
          </p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            className={primaryBtnCls}
            disabled={busy || !title.trim() || parsed.length === 0}
            onClick={() => {
              setBusy(true);
              void api
                .importNovel({ title: title.trim(), genre: genre.trim(), chapters: parsed })
                .then((res) => {
                  onNotice(`已导入《${title.trim()}》${res.chapterCount} 章。`);
                  onImported(res.novelId);
                })
                .catch((e: Error) => onNotice(e.message))
                .finally(() => setBusy(false));
            }}
          >
            {busy ? "导入中…" : "拆章建书"}
          </button>
          <button type="button" className={btnCls} onClick={onClose}>取消</button>
        </div>
      </div>
    </div>
  );
}
