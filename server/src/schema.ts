import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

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
