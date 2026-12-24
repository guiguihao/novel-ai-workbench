import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";

const FIELDS = actionFields<typeof Actions>();

type Novel = ApiResponse<typeof api, "listNovels">["novels"][number];
type NovelData = ApiResponse<typeof api, "getNovel">;
type ChapterMeta = NovelData["chapters"][number];
type Character = NovelData["characters"][number];
type WorldEntry = NovelData["worldEntries"][number];
type Foreshadow = NovelData["foreshadows"][number];
type Material = NovelData["materials"][number];
type PlotLine = NovelData["plotLines"][number];

const NOVEL_STATUSES = ["构思中", "连载中", "已完结", "暂停"] as const;
const CHAPTER_STATUSES = ["未写", "草稿", "已完成", "已发布"] as const;
const FORESHADOW_STATUSES = ["已埋设", "推进中", "已回收", "已放弃"] as const;
const MATERIAL_KINDS = ["封面", "人物参考图", "音色", "H3分镜提示词", "其他"] as const;
const PLOT_LINE_KINDS = ["主线", "支线", "隐藏线"] as const;
type PlotLineKind = (typeof PLOT_LINE_KINDS)[number];
const PLOT_LINE_STATUSES = ["未开始", "推进中", "已收束", "已放弃"] as const;
const RIGHT_TABS = ["大纲", "剧情线", "设定", "人物", "世界观", "伏笔", "素材", "AI组装"] as const;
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
            </>
          ) : (
            <h1 className="font-serif text-xl font-bold">长篇小说工作台</h1>
          )}
          <div className="ml-auto flex flex-wrap gap-2">
            <button
              type="button"
              className={primaryBtnCls}
              onClick={() => setShowNewNovel((v) => !v)}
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
        {(showNewNovel || novels.length === 0) && (
          <NewNovelForm
            first={novels.length === 0}
            onCreated={(id) => {
              setShowNewNovel(false);
              switchNovel(id);
              setNotice("新小说已建好：先在「大纲」页写完整大纲，在「剧情线」页定主线、支线与隐藏线，再批量建章、逐章填细纲，最后开写正文。");
            }}
            onCancel={novels.length ? () => setShowNewNovel(false) : undefined}
            onError={onError}
          />
        )}

        {novel && (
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
                    先在「大纲」页写完整大纲，在「剧情线」页定主线、支线（可多条）与隐藏线，再在左侧「章节」里批量建章、逐章填细纲，最后开始正文。人物、世界观和伏笔可以在右侧资料栏随时补。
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
                  invalidate={invalidate}
                  onError={onError}
                  onOpenPlotLines={() => {
                    setRightTab("剧情线");
                    setMobileView("资料");
                  }}
                />
              ) : (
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
                  {rightTab === "AI组装" && (
                    <PromptAssembler
                      novel={novel}
                      data={data}
                      draft={draft && chapterMeta && draft.id === chapterMeta.id ? draft : null}
                      chapterMeta={chapterMeta}
                      onNotice={setNotice}
                    />
                  )}
                </>
              ) : (
                <p className="py-10 text-center text-sm text-[var(--dim)]">加载资料中…</p>
              )}
            </aside>
          </div>
        )}
      </main>

      {/* Mobile bottom nav */}
      {novel && (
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
  invalidate,
  onError,
  onOpenPlotLines,
}: {
  draft: ChapterDraft;
  chapterIndex: number;
  saveState: "idle" | "dirty" | "saving" | "saved" | "error";
  onEdit: (patch: Partial<ChapterDraft>) => void;
  onSave: () => void;
  saving: boolean;
  plotLines: PlotLine[];
  chapterPlotLineIds: number[];
  invalidate: () => void;
  onError: (e: Error) => void;
  onOpenPlotLines: () => void;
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

const PROMPT_TASKS = [
  "续写本章",
  "生成完整大纲",
  "规划剧情线",
  "生成本章细纲",
  "生成全书每章细纲",
  "扩写片段",
  "润色片段",
  "生成本章摘要",
] as const;
type PromptTask = (typeof PROMPT_TASKS)[number];

function PromptAssembler({
  novel,
  data,
  draft,
  chapterMeta,
  onNotice,
}: {
  novel: Novel;
  data: NovelData;
  draft: ChapterDraft | null;
  chapterMeta: ChapterMeta | undefined;
  onNotice: (msg: string) => void;
}) {
  const [task, setTask] = useState<PromptTask>("续写本章");
  const [includeOutline, setIncludeOutline] = useState(true);
  const [includePlotLines, setIncludePlotLines] = useState(true);
  const [includeCharacters, setIncludeCharacters] = useState(true);
  const [includeWorld, setIncludeWorld] = useState(true);
  const [includeForeshadows, setIncludeForeshadows] = useState(true);
  const [includePrevSummary, setIncludePrevSummary] = useState(true);
  const [targetWords, setTargetWords] = useState("2000");
  const [extra, setExtra] = useState("");
  const [fragment, setFragment] = useState("");
  const [copied, setCopied] = useState(false);
  const promptRef = useRef<HTMLTextAreaElement>(null);

  const prompt = useMemo(() => {
    const lines: string[] = [];
    lines.push(
      `你是一位长篇小说写作助手。请严格依据下面的设定完成【${task}】，不要改动已确立的人物关系、世界观规则和伏笔真相，不要提前揭晓未到回收时机的伏笔。`,
    );
    lines.push("", `【小说】《${novel.title}》${novel.genre ? `（题材：${novel.genre}）` : ""}`);
    if (novel.synopsis) lines.push(`【简介】${novel.synopsis}`);
    if (includeOutline && novel.outline) lines.push("", "【完整大纲】", novel.outline);
    if (includeOutline && novel.volumeOutline) lines.push("", "【卷纲】", novel.volumeOutline);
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
    if (novel.styleNotes) lines.push("", "【文风要求】", novel.styleNotes);
    if (includeCharacters && data.characters.length) {
      lines.push("", "【人物】");
      for (const c of data.characters) {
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
      for (const f of open) {
        const meta = [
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
      const outline = draft?.outline ?? chapterMeta.outline;
      if (outline.trim()) lines.push(`【本章细纲】${outline.trim()}`);
    }

    if (
      (task === "生成完整大纲" || task === "生成全书每章细纲" || task === "规划剧情线") &&
      data.chapters.length
    ) {
      lines.push("", "【现有章节与细纲】");
      data.chapters.forEach((c, i) => {
        const tags = data.plotLines
          .filter((p) => c.plotLineIds.includes(p.id))
          .map((p) => `${p.kind}·${p.title}`)
          .join("、");
        lines.push(
          `- 第${i + 1}章《${c.title}》（${c.status}${tags ? `；推进：${tags}` : ""}）：${c.outline.trim() || "（缺细纲）"}`,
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
        "完整大纲须包含：核心卖点/一句话钩子、主线（主角想要什么→阻碍→如何解决）、分卷规划（每卷的章节范围、目标、高潮、卷末钩子）、主要人物弧光、伏笔总表（埋设章节→计划回收章节→真相）、结局（最终对决、情感落点、最后一幕）。若已有剧情线（主线/支线/隐藏线）与章节细纲，大纲须与之对齐。用条目列出，不要写正文。",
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
    } else if (task === "生成本章细纲") {
      const existing = (draft?.outline ?? chapterMeta?.outline ?? "").trim();
      lines.push(
        existing
          ? "把【本章细纲】细化、补全成可直接照着写正文的细纲，保留已定的情节与钩子。"
          : "依据【完整大纲】、卷纲与前文摘要，为当前章节生成一份细纲。",
        "细纲须包含：本章目标、开场钩子、2-3 个场景推进（每场写清谁在场、发生什么、信息增量）、冲突升级点、人物关系或状态变化、本章埋设/呼应/回收的伏笔、结尾钩子。用条目列出，不要写正文。",
      );
    } else if (task === "生成全书每章细纲") {
      lines.push(
        data.chapters.length
          ? "依据【完整大纲】与卷纲，为【现有章节与细纲】中的每一章生成细纲；已有细纲的章节在此基础上细化，不要推翻已写正文对应的情节。"
          : "依据【完整大纲】与卷纲，先规划全书（或第一卷）的章节划分，再为每一章生成细纲。",
        "逐章输出：第N章《章名》+ 本章目标、开场钩子、2-3 个场景推进、冲突升级、人物变化、伏笔埋设/回收、结尾钩子。章与章之间因果衔接，伏笔的埋设与回收要前后对应。用条目列出，不要写正文。",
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
    includeOutline, includePlotLines, includeCharacters, includeWorld,
    includeForeshadows, includePrevSummary, targetWords, extra, fragment,
  ]);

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
        把完整大纲、剧情线（主线/支线/隐藏线）、每章细纲、人物、未回收伏笔与前文摘要拼成一段提示词，复制到你常用的 AI 里使用。
        {chapterMeta
          ? `当前章节：《${draft?.title || chapterMeta.title}》`
          : "先批量建章并填细纲，组装会带上本章细纲。"}
      </p>
      {(novel.outlineWordCount === 0 ||
        novel.mainLineCount === 0 ||
        (chapterMeta && !(draft?.outline ?? chapterMeta.outline).trim())) && (
        <p className="mt-2 rounded-[var(--radius)] bg-[var(--surface-alt)] px-3 py-2 text-sm" style={{ color: "var(--vermillion)" }}>
          {novel.outlineWordCount === 0 && "完整大纲还没填，"}
          {novel.mainLineCount === 0 && "剧情线缺主线，"}
          {chapterMeta &&
            !(draft?.outline ?? chapterMeta.outline).trim() &&
            "本章细纲还没填，"}
          建议先用下面的「生成完整大纲 / 规划剧情线 / 生成本章细纲」任务补齐，再续写正文。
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
          {toggle("人物", includeCharacters, setIncludeCharacters)}
          {toggle("世界观", includeWorld, setIncludeWorld)}
          {toggle("未回收伏笔", includeForeshadows, setIncludeForeshadows)}
          {toggle("前文摘要", includePrevSummary, setIncludePrevSummary)}
        </div>
      </fieldset>
      {(task === "扩写片段" || task === "润色片段") && (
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
        <textarea id="prompt-output" ref={promptRef} readOnly
          className={`${inputCls} font-mono text-xs leading-relaxed`} rows={14} value={prompt} />
      </div>
      <button type="button" className={`${primaryBtnCls} mt-3 w-full`} onClick={() => void copyPrompt()}>
        {copied ? "已复制，去粘贴使用" : "复制提示词"}
      </button>
    </section>
  );
}
