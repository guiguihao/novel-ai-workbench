import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";

const FIELDS = actionFields<typeof Actions>();
import {
  btnCls,
  chipCls,
  copyText,
  inputCls,
  labelCls,
  presetFor,
  primaryBtnCls,
  type Topic,
} from "./shared";

const GENRES = ["都市脑洞", "都市系统", "玄幻", "仙侠", "历史", "科幻末世", "悬疑脑洞", "女频脑洞", "年代", "游戏异界"];
const TAGS = ["后悔流", "打脸爽文", "系统流", "重生", "真假少爷", "断亲", "神豪", "规则怪谈", "直播", "种田经营", "复仇", "马甲"];
const SCALES = ["短篇试水（30章内）", "中篇（100-200章）", "长篇（300-500章）", "超长篇（500章+）"];

const SCORE_DIMS: Array<{ key: keyof Topic; label: string }> = [
  { key: "scoreHook", label: "钩子" },
  { key: "scoreEmotion", label: "情绪引擎" },
  { key: "scoreContrast", label: "对照组" },
  { key: "scorePayoff", label: "爽点兑现" },
  { key: "scoreLongevity", label: "长线" },
];

const TOPIC_FIELDS: Array<{ key: keyof Topic; label: string }> = [
  { key: "sellingPoint", label: "一句话卖点" },
  { key: "mechanism", label: "核心机制" },
  { key: "hook", label: "开篇钩子" },
  { key: "engine", label: "长线引擎" },
  { key: "emotionEngine", label: "情绪引擎（先抑后扬）" },
  { key: "contrast", label: "对照组（主角↔反派）" },
  { key: "risk", label: "风险" },
];

function ScoreBars({ topic }: { topic: Topic }) {
  return (
    <div className="space-y-1">
      {SCORE_DIMS.map((dim) => {
        const value = Number(topic[dim.key] ?? 0);
        return (
          <div key={dim.key} className="flex items-center gap-2 text-xs">
            <span className="w-16 shrink-0 text-[var(--dim)]">{dim.label}</span>
            <span className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--surface-alt)]">
              <span
                className="block h-full rounded-full"
                style={{
                  width: `${value * 10}%`,
                  background: value >= 8 ? "var(--accent)" : value >= 6 ? "var(--gold)" : "var(--vermillion)",
                }}
              />
            </span>
            <span className="w-6 shrink-0 text-right font-medium">{value}</span>
          </div>
        );
      })}
    </div>
  );
}

export function TopicsPanel({
  onNotice,
  onOpenSettings,
  onAdopted,
}: {
  onNotice: (msg: string) => void;
  onOpenSettings: () => void;
  onAdopted: (novelId: number) => void;
}) {
  const queryClient = useQueryClient();
  const topicsQuery = useQuery({ queryKey: ["topics"], queryFn: () => api.listTopics({}) });
  const settingsQuery = useQuery({ queryKey: ["aiSettings"], queryFn: () => api.getAiSettings({}) });
  const topics = topicsQuery.data?.topics ?? [];
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["topics"] });
    void topicsQuery.refetch();
  };

  const [genre, setGenre] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [scale, setScale] = useState(SCALES[2] ?? "");
  const [avoid, setAvoid] = useState("");
  const [direction, setDirection] = useState("");
  const [platform, setPlatform] = useState("番茄小说，无脑爽文，快节奏");
  const [count, setCount] = useState("5");
  const [generating, setGenerating] = useState(false);
  const [filter, setFilter] = useState<"全部" | "待选" | "收藏" | "淘汰" | "已选中">("全部");
  const [sortByScore, setSortByScore] = useState(true);
  const [compareIds, setCompareIds] = useState<number[]>([]);
  const [mergeNote, setMergeNote] = useState("");
  const [merging, setMerging] = useState(false);
  const [titleVariants, setTitleVariants] = useState<{ topicId: number; titles: string[] } | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [showManual, setShowManual] = useState(false);
  const [editing, setEditing] = useState<Topic | null>(null);

  const visible = useMemo(() => {
    const filtered = topics.filter((t) => filter === "全部" || t.status === filter);
    return sortByScore
      ? [...filtered].sort((a, b) => b.totalScore - a.totalScore)
      : filtered;
  }, [topics, filter, sortByScore]);
  const compareTopics = compareIds
    .map((id) => topics.find((t) => t.id === id))
    .filter((t): t is Topic => Boolean(t));

  const generate = async () => {
    if (!settingsQuery.data?.configured) {
      onNotice("还没配 AI，先点右上角「AI 设置」填 OpenAI 协议地址、Key、模型。");
      onOpenSettings();
      return;
    }
    setGenerating(true);
    try {
      const preset = presetFor(settingsQuery.data, "选题");
      const res = await api.generateTopics({
        direction: [genre, direction.trim()].filter(Boolean).join("，"),
        platform: platform.trim(),
        extra: [
          tags.length ? `爽点/标签：${tags.join("、")}` : "",
          scale ? `字数规模：${scale}` : "",
          avoid.trim() ? `避开的元素：${avoid.trim()}` : "",
        ]
          .filter(Boolean)
          .join("；"),
        count: Math.max(1, Math.min(8, Number(count) || 5)),
        profileId: preset.profileId,
        model: preset.model,
      });
      refresh();
      setFilter("全部");
      onNotice(`已生成 ${res.created} 个选题（${res.model}），按总分排好，打分看看，收藏或淘汰。`);
    } catch (e) {
      onNotice(e instanceof Error ? e.message : "生成选题失败");
    } finally {
      setGenerating(false);
    }
  };

  const setStatus = async (topic: Topic, status: "待选" | "收藏" | "淘汰") => {
    try {
      await api.setTopicStatus({ id: topic.id, status });
      refresh();
    } catch (e) {
      onNotice(e instanceof Error ? e.message : "操作失败");
    }
  };

  const adopt = async (topic: Topic) => {
    setBusyId(topic.id);
    try {
      const res = await api.adoptTopic({ id: topic.id });
      refresh();
      void queryClient.invalidateQueries({ queryKey: ["novels"] });
      onNotice(
        res.alreadyExisted
          ? `《${topic.title}》已经建过书，直接打开。`
          : `已用选题《${topic.title}》建书：大纲骨架、主线、对照组、情绪弧起点都带入了。`,
      );
      onAdopted(res.novelId);
    } catch (e) {
      onNotice(e instanceof Error ? e.message : "建书失败");
    } finally {
      setBusyId(null);
    }
  };

  const merge = async () => {
    if (compareTopics.length !== 2) return;
    const [a, b] = compareTopics;
    if (!a || !b) return;
    setMerging(true);
    try {
      const preset = presetFor(settingsQuery.data, "选题");
      await api.mergeTopics({
        idA: a.id,
        idB: b.id,
        note: mergeNote.trim(),
        profileId: preset.profileId,
        model: preset.model,
      });
      refresh();
      onNotice(`已把《${a.title}》与《${b.title}》合并生成新选题。`);
    } catch (e) {
      onNotice(e instanceof Error ? e.message : "合并失败");
    } finally {
      setMerging(false);
    }
  };

  const genTitles = async (topic: Topic) => {
    setBusyId(topic.id);
    try {
      const preset = presetFor(settingsQuery.data, "选题");
      const res = await api.generateTitleVariants({
        topicId: topic.id,
        profileId: preset.profileId,
        model: preset.model,
      });
      setTitleVariants({ topicId: topic.id, titles: res.titles });
    } catch (e) {
      onNotice(e instanceof Error ? e.message : "生成书名失败");
    } finally {
      setBusyId(null);
    }
  };

  const toggleCompare = (id: number) => {
    setCompareIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev.slice(-2), id],
    );
  };

  return (
    <div className="space-y-4">
      <section aria-label="AI 生成选题" className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="font-serif text-lg font-bold">选题库</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          先选题再开书：AI 一次生成多个方案，每个带书名、卖点、核心机制、开篇钩子、长线引擎、情绪引擎（先抑后扬）、主角↔反派对照组、风险，50 分制打分（钩子/情绪/对照/爽点兑现/长线各 10）。收藏、淘汰、并排对比、合并，选中一键建书。
        </p>
        <div className="mt-3">
          <p className={labelCls}>品类</p>
          <div className="flex flex-wrap gap-1.5">
            {GENRES.map((g) => (
              <button
                key={g}
                type="button"
                aria-pressed={genre === g}
                onClick={() => setGenre(genre === g ? "" : g)}
                className={`rounded-full border px-2.5 py-1 text-xs ${
                  genre === g
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border-[var(--border)] text-[var(--dim)]"
                }`}
              >
                {g}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-3">
          <p className={labelCls}>爽点 / 标签（可多选）</p>
          <div className="flex flex-wrap gap-1.5">
            {TAGS.map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={tags.includes(t)}
                onClick={() => setTags(tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t])}
                className={`rounded-full border px-2.5 py-1 text-xs ${
                  tags.includes(t)
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border-[var(--border)] text-[var(--dim)]"
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="topic-direction" className={labelCls}>方向补充（可选）</label>
            <input id="topic-direction" {...FIELDS.generateTopics.direction} className={inputCls} value={direction} onChange={(e) => setDirection(e.target.value)} placeholder="例如：家人偏心假少爷" />
          </div>
          <div>
            <label htmlFor="topic-platform" className={labelCls}>平台 / 风格</label>
            <input id="topic-platform" aria-label="平台 / 风格" {...FIELDS.generateTopics.platform} className={inputCls} value={platform} onChange={(e) => setPlatform(e.target.value)} />
          </div>
          <div>
            <label htmlFor="topic-scale" className={labelCls}>字数规模</label>
            <select id="topic-scale" className={inputCls} value={scale} onChange={(e) => setScale(e.target.value)}>
              {SCALES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="topic-count" className={labelCls}>生成几个（1-8）</label>
            <input id="topic-count" aria-label="生成几个" className={inputCls} inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value.replace(/[^\d]/g, ""))} />
          </div>
          <div className="sm:col-span-2 lg:col-span-4">
            <label htmlFor="topic-avoid" className={labelCls}>避开的元素（可选）</label>
            <input id="topic-avoid" {...FIELDS.generateTopics.extra} className={inputCls} value={avoid} onChange={(e) => setAvoid(e.target.value)} placeholder="例如：不要系统、不要重生、不要后宫" />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={primaryBtnCls} disabled={generating} onClick={() => void generate()}>
            {generating
              ? "生成选题中…（长输出可能要一两分钟）"
              : settingsQuery.data?.configured
                ? `AI 生成 ${count || 5} 个选题`
                : "AI 生成选题（先配 AI）"}
          </button>
          <button
            type="button"
            className={btnCls}
            onClick={() => {
              setEditing(null);
              setShowManual((v) => !v);
            }}
          >
            手动录入选题
          </button>
        </div>
        {(showManual || editing) && (
          <TopicForm
            topic={editing}
            onDone={() => {
              setShowManual(false);
              setEditing(null);
              refresh();
            }}
            onNotice={onNotice}
          />
        )}
      </section>

      <div className="flex flex-wrap items-center gap-2">
        {(["全部", "待选", "收藏", "淘汰", "已选中"] as const).map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            className={`rounded-full border px-3 py-1 text-sm ${
              filter === f
                ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                : "border-[var(--border)] text-[var(--dim)]"
            }`}
          >
            {f} {f === "全部" ? topics.length : topics.filter((t) => t.status === f).length}
          </button>
        ))}
        <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-sm">
          <input type="checkbox" aria-label="按总分排序" className="h-4 w-4 accent-[var(--accent)]" checked={sortByScore} onChange={(e) => setSortByScore(e.target.checked)} />
          按总分排序
        </label>
      </div>

      {compareTopics.length >= 2 && (
        <section aria-label="选题并排对比" className="rounded-[var(--radius)] border border-[var(--accent)] bg-[var(--surface)] p-4">
          <h3 className="font-serif text-base font-bold">并排对比（{compareTopics.length} 个）</h3>
          <div className={`mt-3 grid gap-3 ${compareTopics.length === 2 ? "md:grid-cols-2" : "md:grid-cols-3"}`}>
            {compareTopics.map((t) => (
              <div key={t.id} className="rounded-[var(--radius)] border border-[var(--border)] px-3 py-2">
                <p className="font-serif font-bold">《{t.title}》</p>
                <p className="text-xs text-[var(--dim)]">{t.genre} · 总分 {t.totalScore}/50</p>
                <div className="mt-2">
                  <ScoreBars topic={t} />
                </div>
                {TOPIC_FIELDS.map((f) => (
                  <div key={f.key} className="mt-2">
                    <p className="text-xs font-medium text-[var(--dim)]">{f.label}</p>
                    <p className="whitespace-pre-wrap text-sm leading-relaxed">{String(t[f.key] ?? "") || "（未填）"}</p>
                  </div>
                ))}
                <button type="button" className={`${primaryBtnCls} mt-3 w-full`} disabled={busyId === t.id} onClick={() => void adopt(t)}>
                  {t.novelId ? "打开这本书" : "选中建书"}
                </button>
              </div>
            ))}
          </div>
          {compareTopics.length === 2 && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input
                {...FIELDS.mergeTopics.note}
                aria-label="合并要求"
                className={`${inputCls} max-w-sm flex-1`}
                value={mergeNote}
                onChange={(e) => setMergeNote(e.target.value)}
                placeholder="合并要求（可选）：例如保留A的机制+B的对照组"
              />
              <button type="button" className={primaryBtnCls} disabled={merging} onClick={() => void merge()}>
                {merging ? "合并生成中…" : "合并这两个方案再生成"}
              </button>
              <button type="button" className={btnCls} onClick={() => setCompareIds([])}>清空对比</button>
            </div>
          )}
        </section>
      )}

      {topicsQuery.isPending ? (
        <p className="py-10 text-center text-sm text-[var(--dim)]">加载选题库…</p>
      ) : visible.length === 0 ? (
        <div className="rounded-[var(--radius)] border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-14 text-center">
          <p className="font-serif text-lg font-bold">还没有选题</p>
          <p className="mx-auto mt-2 max-w-md text-sm text-[var(--dim)]">
            {settingsQuery.data?.configured
              ? "选好品类和标签，点上面「AI 生成选题」，一次出多个方案打分对比；也可以手动录入自己的选题。"
              : "先点右上角「AI 设置」填 OpenAI 协议地址、Key、模型，就能在这里批量生成选题；也可以先手动录入自己的选题。"}
          </p>
        </div>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {visible.map((topic) => (
            <article
              key={topic.id}
              className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
              style={{ opacity: topic.status === "淘汰" ? 0.55 : 1 }}
            >
              <div className="flex flex-wrap items-start gap-2">
                <div className="min-w-0 flex-1">
                  <h3 className="font-serif text-lg font-bold leading-snug">《{topic.title}》</h3>
                  <p className="mt-0.5 flex flex-wrap gap-1.5 text-xs text-[var(--dim)]">
                    {topic.genre && <span className={chipCls}>{topic.genre}</span>}
                    <span className={chipCls}>{topic.source}</span>
                    <span
                      className={chipCls}
                      style={{
                        color:
                          topic.status === "收藏"
                            ? "var(--gold)"
                            : topic.status === "已选中"
                              ? "var(--accent)"
                              : topic.status === "淘汰"
                                ? "var(--vermillion)"
                                : undefined,
                      }}
                    >
                      {topic.status}
                    </span>
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-serif text-2xl font-bold" style={{ color: topic.totalScore >= 40 ? "var(--accent)" : topic.totalScore >= 32 ? "var(--gold)" : "var(--vermillion)" }}>
                    {topic.totalScore}
                    <span className="text-sm text-[var(--dim)]">/50</span>
                  </p>
                </div>
              </div>
              <div className="mt-2">
                <ScoreBars topic={topic} />
              </div>
              {topic.scoreReason && (
                <p className="mt-1.5 text-xs text-[var(--dim)]">打分理由：{topic.scoreReason}</p>
              )}
              {TOPIC_FIELDS.map((f) =>
                String(topic[f.key] ?? "").trim() ? (
                  <div key={f.key} className="mt-2.5">
                    <p className="text-xs font-medium" style={{ color: f.key === "risk" ? "var(--vermillion)" : "var(--dim)" }}>
                      {f.label}
                    </p>
                    <p className="whitespace-pre-wrap text-sm leading-relaxed">{String(topic[f.key])}</p>
                  </div>
                ) : null,
              )}
              {topic.brief && <p className="mt-2 text-xs text-[var(--dim)]">生成要求：{topic.brief}</p>}
              {titleVariants?.topicId === topic.id && (
                <div className="mt-3 rounded-[var(--radius)] bg-[var(--surface-alt)] px-3 py-2">
                  <p className={labelCls}>书名变体（点选替换）</p>
                  <div className="flex flex-wrap gap-1.5">
                    {titleVariants.titles.map((title) => (
                      <button
                        key={title}
                        type="button"
                        className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs"
                        onClick={() => void api.saveTopic({ ...topicToForm(topic), title }).then(() => {
                          setTitleVariants(null);
                          refresh();
                          onNotice(`书名已换成《${title}》。`);
                        })}
                      >
                        {title}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={primaryBtnCls} disabled={busyId === topic.id} onClick={() => void adopt(topic)}>
                  {busyId === topic.id ? "建书中…" : topic.novelId ? "打开这本书" : "选中建书"}
                </button>
                {topic.status !== "收藏" && !topic.novelId && (
                  <button type="button" className={btnCls} onClick={() => void setStatus(topic, "收藏")}>收藏</button>
                )}
                {topic.status !== "淘汰" && !topic.novelId && (
                  <button type="button" className={btnCls} onClick={() => void setStatus(topic, "淘汰")}>淘汰</button>
                )}
                {(topic.status === "收藏" || topic.status === "淘汰") && !topic.novelId && (
                  <button type="button" className={btnCls} onClick={() => void setStatus(topic, "待选")}>恢复待选</button>
                )}
                <label className="flex cursor-pointer items-center gap-1.5 px-1 text-sm">
                  <input
                    type="checkbox"
                    aria-label={`把《${topic.title}》加入对比`}
                    className="h-4 w-4 accent-[var(--accent)]"
                    checked={compareIds.includes(topic.id)}
                    onChange={() => toggleCompare(topic.id)}
                  />
                  对比
                </label>
                <button type="button" className={btnCls} disabled={busyId === topic.id} onClick={() => void genTitles(topic)}>
                  {busyId === topic.id ? "生成中…" : "书名变体"}
                </button>
                <button
                  type="button"
                  className={btnCls}
                  onClick={() => {
                    setEditing(topic);
                    setShowManual(false);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                >
                  编辑/改分
                </button>
                <button
                  type="button"
                  className={btnCls}
                  onClick={() =>
                    void copyText(
                      [`《${topic.title}》(${topic.genre}) 总分 ${topic.totalScore}/50`, ...TOPIC_FIELDS.map((f) => `${f.label}：${String(topic[f.key] ?? "")}`)].join("\n"),
                    ).then((ok) => onNotice(ok ? "选题已复制。" : "复制失败"))
                  }
                >
                  复制
                </button>
                {confirmDeleteId === topic.id ? (
                  <button
                    type="button"
                    className={btnCls}
                    style={{ color: "var(--vermillion)" }}
                    onClick={() => void api.deleteTopic({ id: topic.id }).then(() => {
                      setConfirmDeleteId(null);
                      refresh();
                    })}
                  >
                    确认删除
                  </button>
                ) : (
                  <button type="button" aria-label={`删除选题${topic.title}`} className={btnCls} onClick={() => setConfirmDeleteId(topic.id)}>
                    删除
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

function topicToForm(topic: Topic) {
  return {
    id: topic.id,
    title: topic.title,
    genre: topic.genre,
    sellingPoint: topic.sellingPoint,
    mechanism: topic.mechanism,
    hook: topic.hook,
    engine: topic.engine,
    emotionEngine: topic.emotionEngine,
    contrast: topic.contrast,
    risk: topic.risk,
    brief: topic.brief,
    status: topic.status,
    scoreHook: topic.scoreHook,
    scoreMarket: topic.scoreMarket,
    scoreEmotion: topic.scoreEmotion,
    scoreContrast: topic.scoreContrast,
    scoreLongevity: topic.scoreLongevity,
    scoreFeasibility: topic.scoreFeasibility,
    scorePayoff: topic.scorePayoff,
    scoreReason: topic.scoreReason,
  };
}

function TopicForm({
  topic,
  onDone,
  onNotice,
}: {
  topic: Topic | null;
  onDone: () => void;
  onNotice: (msg: string) => void;
}) {
  const [form, setForm] = useState(() =>
    topic
      ? topicToForm(topic)
      : {
          id: null as number | null,
          title: "",
          genre: "",
          sellingPoint: "",
          mechanism: "",
          hook: "",
          engine: "",
          emotionEngine: "",
          contrast: "",
          risk: "",
          brief: "",
          status: "待选" as Topic["status"],
          scoreHook: 0,
          scoreMarket: 0,
          scoreEmotion: 0,
          scoreContrast: 0,
          scoreLongevity: 0,
          scoreFeasibility: 0,
          scorePayoff: 0,
          scoreReason: "",
        },
  );
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const [titleError, setTitleError] = useState("");
  const total = form.scoreHook + form.scoreEmotion + form.scoreContrast + form.scorePayoff + form.scoreLongevity;
  return (
    <form
      className="mt-3 rounded-[var(--radius)] border border-[var(--border)] px-3 py-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!form.title.trim()) {
          setTitleError("先填书名，选题才能保存。");
          return;
        }
        setTitleError("");
        void api.saveTopic(form).then(() => {
          onNotice(topic ? "选题已更新。" : "选题已录入选题库。");
          onDone();
        }).catch((err: Error) => onNotice(err.message));
      }}
    >
      <p className="text-sm font-medium">{topic ? `编辑选题《${topic.title}》` : "手动录入选题"}</p>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="manual-topic-title" className={labelCls}>书名</label>
          <input id="manual-topic-title" {...FIELDS.saveTopic.title} className={inputCls} value={form.title} onChange={(e) => set({ title: e.target.value })} />
        </div>
        <div>
          <label htmlFor="manual-topic-genre" className={labelCls}>题材</label>
          <input id="manual-topic-genre" {...FIELDS.saveTopic.genre} className={inputCls} value={form.genre} onChange={(e) => set({ genre: e.target.value })} placeholder="都市脑洞带系统/后悔流" />
        </div>
        {TOPIC_FIELDS.map((f) => (
          <div key={f.key} className="sm:col-span-2">
            <label htmlFor={`manual-topic-${f.key}`} className={labelCls}>{f.label}</label>
            <textarea
              id={`manual-topic-${f.key}`}
              className={inputCls}
              rows={2}
              value={String(form[f.key as keyof typeof form] ?? "")}
              onChange={(e) => set({ [f.key]: e.target.value } as Partial<typeof form>)}
            />
          </div>
        ))}
      </div>
      <p className="mt-3 text-sm font-medium">打分（50 分制，当前总分 {total}/50）</p>
      <div className="mt-1 grid grid-cols-2 gap-3 sm:grid-cols-5">
        {SCORE_DIMS.map((dim) => (
          <div key={dim.key}>
            <label htmlFor={`manual-score-${dim.key}`} className={labelCls}>{dim.label} /10</label>
            <input
              id={`manual-score-${dim.key}`}
              className={inputCls}
              type="number"
              min={0}
              max={10}
              value={Number(form[dim.key as keyof typeof form] ?? 0)}
              onChange={(e) =>
                set({ [dim.key]: Math.max(0, Math.min(10, Number(e.target.value) || 0)) } as Partial<typeof form>)
              }
            />
          </div>
        ))}
      </div>
      <div className="mt-3">
        <label htmlFor="manual-score-reason" className={labelCls}>打分理由</label>
        <input id="manual-score-reason" {...FIELDS.saveTopic.scoreReason} className={inputCls} value={form.scoreReason} onChange={(e) => set({ scoreReason: e.target.value })} />
      </div>
      {titleError && (
        <p role="alert" className="mt-2 text-sm" style={{ color: "var(--vermillion)" }}>{titleError}</p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="submit" className={primaryBtnCls}>{topic ? "保存选题" : "录入选题库"}</button>
        <button type="button" className={btnCls} onClick={onDone}>取消</button>
      </div>
    </form>
  );
}
