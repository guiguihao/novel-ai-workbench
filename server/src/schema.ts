import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

const timestamps = {
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
};

export const novels = sqliteTable("novels", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  genre: text("genre").notNull().default(""),
  status: text("status", { enum: ["构思中", "连载中", "已完结", "暂停"] })
    .notNull()
    .default("构思中"),
  synopsis: text("synopsis").notNull().default(""),
  outline: text("outline").notNull().default(""),
  volumeOutline: text("volume_outline").notNull().default(""),
  styleNotes: text("style_notes").notNull().default(""),
  ...timestamps,
});

export const chapters = sqliteTable("chapters", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  novelId: integer("novel_id").notNull(),
  title: text("title").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  status: text("status", { enum: ["未写", "草稿", "已完成", "已发布"] })
    .notNull()
    .default("未写"),
  outline: text("outline").notNull().default(""),
  summary: text("summary").notNull().default(""),
  content: text("content").notNull().default(""),
  // 情绪规划（先抑后扬）：本章处于抑/蓄/扬/爽/余波/平哪一拍，
  // emotionValue 为抑扬值 -5（最憋屈）..+5（最爽），未规划时为 null。
  emotionPhase: text("emotion_phase", {
    enum: ["未规划", "抑", "蓄", "扬", "爽", "余波", "平"],
  })
    .notNull()
    .default("未规划"),
  emotionValue: integer("emotion_value"),
  emotionNote: text("emotion_note").notNull().default(""),
  ...timestamps,
});

export const characters = sqliteTable("characters", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  novelId: integer("novel_id").notNull(),
  name: text("name").notNull(),
  role: text("role").notNull().default(""),
  profile: text("profile").notNull().default(""),
  ...timestamps,
});

export const worldEntries = sqliteTable("world_entries", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  novelId: integer("novel_id").notNull(),
  category: text("category").notNull().default(""),
  title: text("title").notNull(),
  content: text("content").notNull().default(""),
  ...timestamps,
});

export const foreshadows = sqliteTable("foreshadows", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  novelId: integer("novel_id").notNull(),
  title: text("title").notNull(),
  detail: text("detail").notNull().default(""),
  plantedChapter: text("planted_chapter").notNull().default(""),
  plannedPayoff: text("planned_payoff").notNull().default(""),
  status: text("status", { enum: ["已埋设", "推进中", "已回收", "已放弃"] })
    .notNull()
    .default("已埋设"),
  ...timestamps,
});

export const plotLines = sqliteTable("plot_lines", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  novelId: integer("novel_id").notNull(),
  kind: text("kind", { enum: ["主线", "支线", "隐藏线"] })
    .notNull()
    .default("支线"),
  title: text("title").notNull(),
  // 主线/支线：核心目标；隐藏线：真相。
  goal: text("goal").notNull().default(""),
  // 走向与关键节点；隐藏线：埋设与揭晓节奏。
  detail: text("detail").notNull().default(""),
  status: text("status", {
    enum: ["未开始", "推进中", "已收束", "已放弃"],
  })
    .notNull()
    .default("未开始"),
  startChapter: text("start_chapter").notNull().default(""),
  // 主线/支线：计划收束；隐藏线：计划揭晓。
  payoffChapter: text("payoff_chapter").notNull().default(""),
  characters: text("characters").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  ...timestamps,
});

// 章节 ↔ 剧情线：本章推进了哪几条线。novelId 冗余存一份，方便整本删除时级联清理。
export const chapterPlotLines = sqliteTable("chapter_plot_lines", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  novelId: integer("novel_id").notNull(),
  chapterId: integer("chapter_id").notNull(),
  plotLineId: integer("plot_line_id").notNull(),
  ...timestamps,
});

// 情绪弧：一轮完整的先抑后扬（抑：憋屈点 → 蓄/转折 → 扬：爽点落地）。
export const emotionArcs = sqliteTable("emotion_arcs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  novelId: integer("novel_id").notNull(),
  pattern: text("pattern", {
    enum: ["先抑后扬", "先扬后抑", "抑扬交替", "层层递进"],
  })
    .notNull()
    .default("先抑后扬"),
  title: text("title").notNull(),
  // 抑：谁打压、读者恨什么、主角忍什么。
  suppress: text("suppress").notNull().default(""),
  // 蓄/转折：暗中准备、期待如何拉满、转折点在哪。
  turning: text("turning").notNull().default(""),
  // 扬：如何打脸/收获、围观者反应、主角实际得到什么。
  payoff: text("payoff").notNull().default(""),
  status: text("status", {
    enum: ["未开始", "抑中", "蓄力中", "已扬", "已放弃"],
  })
    .notNull()
    .default("未开始"),
  startChapter: text("start_chapter").notNull().default(""),
  payoffChapter: text("payoff_chapter").notNull().default(""),
  // 打压者 / 围观者 / 见证爽点的人。
  characters: text("characters").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  ...timestamps,
});

export const materials = sqliteTable("materials", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  novelId: integer("novel_id").notNull(),
  kind: text("kind", {
    enum: ["封面", "人物参考图", "音色", "H3分镜提示词", "其他"],
  })
    .notNull()
    .default("其他"),
  title: text("title").notNull(),
  content: text("content").notNull().default(""),
  ...timestamps,
});

// 对照组：主角需要反派对照——两个人镜像对照、同步成长。
// left 为主角方，right 为反派/对照方；mirror 是镜像点（同起点/同处境），
// divergence 是分叉点（同样的处境，两人做了什么不同的选择）。
export const contrastGroups = sqliteTable("contrast_groups", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  novelId: integer("novel_id").notNull(),
  kind: text("kind", {
    enum: ["主角↔反派", "真假对照", "同门/对手", "兄弟姐妹", "师徒", "双主角", "其他"],
  })
    .notNull()
    .default("主角↔反派"),
  title: text("title").notNull(),
  leftName: text("left_name").notNull().default(""),
  leftRole: text("left_role").notNull().default("主角"),
  rightName: text("right_name").notNull().default(""),
  rightRole: text("right_role").notNull().default("反派"),
  // 对照维度：出身/资源/性格/价值观/成长路径…在哪几条轴上对照。
  axis: text("axis").notNull().default(""),
  // 镜像点：两人相同/相似的起点、处境、遭遇。
  mirror: text("mirror").notNull().default(""),
  // 分叉点：同样的处境，两人做了什么不同的选择，由此走向相反。
  divergence: text("divergence").notNull().default(""),
  // 主题对照：这组对照想说明什么（靠自己 vs 靠掠夺、守底线 vs 无底线…）。
  theme: text("theme").notNull().default(""),
  status: text("status", {
    enum: ["未开始", "对照推进中", "已分出胜负", "已放弃"],
  })
    .notNull()
    .default("未开始"),
  sortOrder: integer("sort_order").notNull().default(0),
  ...timestamps,
});

// 成长对照节点：某一章/某一阶段，两人各自成长到哪一步。
// leftPower/rightPower 为实力/势头值 0-100，画双线成长曲线、算差距。
export const contrastMilestones = sqliteTable("contrast_milestones", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  novelId: integer("novel_id").notNull(),
  groupId: integer("group_id").notNull(),
  // 计划发生的章号（第几章），0 = 未定章。
  chapterNum: integer("chapter_num").notNull().default(0),
  title: text("title").notNull(),
  eventKind: text("event_kind", {
    enum: ["各自成长", "正面交锋", "反派压制", "主角反超", "反派反扑", "镜像事件", "终局对决"],
  })
    .notNull()
    .default("各自成长"),
  // 主角方这一阶段的成长：实力/地位/资源/心智到了哪一步，靠什么。
  leftGrowth: text("left_growth").notNull().default(""),
  // 反派方这一阶段的成长：他也在变强，靠什么手段。
  rightGrowth: text("right_growth").notNull().default(""),
  leftPower: integer("left_power"),
  rightPower: integer("right_power"),
  note: text("note").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  ...timestamps,
});

// AI 接入设置（单行 id=1）：用户自填的 OpenAI 协议地址与 Key。
// apiKey 只存服务端，任何 action 都不回显明文，只报 hasKey 与尾号。
export const aiSettings = sqliteTable("ai_settings", {
  id: integer("id").primaryKey(),
  baseUrl: text("base_url").notNull().default(""),
  apiKey: text("api_key").notNull().default(""),
  model: text("model").notNull().default(""),
  temperature: real("temperature").notNull().default(0.8),
  // 0 = 不传 max_tokens，由服务端/模型默认决定。
  maxTokens: integer("max_tokens").notNull().default(0),
  systemPrompt: text("system_prompt").notNull().default(""),
  // 全局参数：单次请求超时（秒）、失败自动重试次数、
  // 按任务预设 JSON：{选题:{profileId,model,temperature},大纲:{},细纲:{},正文:{},审稿:{}}
  timeoutSecs: integer("timeout_secs").notNull().default(240),
  retryCount: integer("retry_count").notNull().default(1),
  taskPresets: text("task_presets").notNull().default("{}"),
  ...timestamps,
});

// AI 生成记录：每次任务生成/自由对话的回复都留档，可回看、再写回。
export const aiRuns = sqliteTable("ai_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  novelId: integer("novel_id"),
  chapterId: integer("chapter_id"),
  task: text("task").notNull().default(""),
  model: text("model").notNull().default(""),
  prompt: text("prompt").notNull().default(""),
  result: text("result").notNull().default(""),
  promptTokens: integer("prompt_tokens"),
  completionTokens: integer("completion_tokens"),
  elapsedMs: integer("elapsed_ms").notNull().default(0),
  ...timestamps,
});

// 选题库：开书前的选题方案。AI 生成或手动录入，打分对比后收藏/淘汰，
// 选中一键建书（novelId 指向建出的小说），选题内容带入大纲等起点。
export const topics = sqliteTable("topics", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  genre: text("genre").notNull().default(""),
  // 一句话卖点 / 核心机制（金手指/系统/规则）/ 开篇钩子（前三章）/
  // 长线引擎（几百章靠什么转）/ 情绪引擎（先抑后扬怎么转）/
  // 对照组（主角↔反派镜像与分叉）/ 风险（写崩点、雷区）。
  sellingPoint: text("selling_point").notNull().default(""),
  mechanism: text("mechanism").notNull().default(""),
  hook: text("hook").notNull().default(""),
  engine: text("engine").notNull().default(""),
  emotionEngine: text("emotion_engine").notNull().default(""),
  contrast: text("contrast").notNull().default(""),
  risk: text("risk").notNull().default(""),
  // 生成要求/备注（方向、平台、避开什么）。
  brief: text("brief").notNull().default(""),
  source: text("source", { enum: ["AI生成", "手动录入"] })
    .notNull()
    .default("手动录入"),
  status: text("status", { enum: ["待选", "收藏", "淘汰", "已选中"] })
    .notNull()
    .default("待选"),
  // 多维打分 0-10：钩子/卖点市场/情绪引擎/对照组/长线/可写性。
  scoreHook: integer("score_hook").notNull().default(0),
  scoreMarket: integer("score_market").notNull().default(0),
  scoreEmotion: integer("score_emotion").notNull().default(0),
  scoreContrast: integer("score_contrast").notNull().default(0),
  scoreLongevity: integer("score_longevity").notNull().default(0),
  scoreFeasibility: integer("score_feasibility").notNull().default(0),
  // 50 分制：钩子10 + 情绪引擎10 + 对照组10 + 爽点兑现10 + 长线10。
  scorePayoff: integer("score_payoff").notNull().default(0),
  scoreReason: text("score_reason").notNull().default(""),
  novelId: integer("novel_id"),
  ...timestamps,
});

// AI 配置档（可多个）：名称 + OpenAI 协议地址 + Key + 默认模型，
// isDefault 的那个是默认档。Key 只存服务端，接口只回掩码。
export const aiProfiles = sqliteTable("ai_profiles", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().default("默认"),
  baseUrl: text("base_url").notNull().default(""),
  apiKey: text("api_key").notNull().default(""),
  model: text("model").notNull().default(""),
  isDefault: integer("is_default").notNull().default(0),
  ...timestamps,
});

// 提示词模板库：内置模板（builtinKey 非空）可改，改完存为用户版本；
// 也可新建自己的模板。按任务选用，生成时作为系统提示词拼入。
export const promptTemplates = sqliteTable("prompt_templates", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  category: text("category").notNull().default("自定义"),
  content: text("content").notNull().default(""),
  builtinKey: text("builtin_key"),
  sortOrder: integer("sort_order").notNull().default(0),
  ...timestamps,
});

// 章节版本：AI 改稿前自动存旧版，也可手动存；可对比、可回滚。
export const chapterVersions = sqliteTable("chapter_versions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  novelId: integer("novel_id").notNull(),
  chapterId: integer("chapter_id").notNull(),
  title: text("title").notNull().default(""),
  outline: text("outline").notNull().default(""),
  summary: text("summary").notNull().default(""),
  content: text("content").notNull().default(""),
  source: text("source").notNull().default("手动存版"),
  ...timestamps,
});

// AI 流式生成任务：服务端边收上游 SSE 边把已生成文本写进 partial，
// 客户端轮询显示，可中途停止（cancelRequested）。
export const aiJobs = sqliteTable("ai_jobs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  novelId: integer("novel_id"),
  chapterId: integer("chapter_id"),
  task: text("task").notNull().default(""),
  model: text("model").notNull().default(""),
  status: text("status", {
    enum: ["running", "done", "error", "cancelled"],
  })
    .notNull()
    .default("running"),
  partial: text("partial").notNull().default(""),
  result: text("result").notNull().default(""),
  reasoning: text("reasoning").notNull().default(""),
  error: text("error").notNull().default(""),
  cancelRequested: integer("cancel_requested").notNull().default(0),
  promptTokens: integer("prompt_tokens"),
  completionTokens: integer("completion_tokens"),
  elapsedMs: integer("elapsed_ms").notNull().default(0),
  ...timestamps,
});
