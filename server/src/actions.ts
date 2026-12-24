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
      return {
        novels: rows.map((n) => {
          const mine = allChapters.filter((c) => c.novelId === n.id);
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
    description: "删除一本小说及其全部章节、剧情线、人物、世界观、伏笔与素材。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const statements: BatchItem<"sqlite">[] = [
        db
          .delete(schema.chapterPlotLines)
          .where(eq(schema.chapterPlotLines.novelId, args.id)),
        db.delete(schema.plotLines).where(eq(schema.plotLines.novelId, args.id)),
        db.delete(schema.chapters).where(eq(schema.chapters.novelId, args.id)),
        db.delete(schema.characters).where(eq(schema.characters.novelId, args.id)),
        db.delete(schema.worldEntries).where(eq(schema.worldEntries.novelId, args.id)),
        db.delete(schema.foreshadows).where(eq(schema.foreshadows.novelId, args.id)),
        db.delete(schema.materials).where(eq(schema.materials.novelId, args.id)),
        db.delete(schema.novels).where(eq(schema.novels.id, args.id)),
      ];
      const [first, ...rest] = statements;
      if (first) await db.batch([first, ...rest]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  getNovel: defineAction({
    description: "读取一本小说的全部资料：章节目录（不含正文，含每章推进的剧情线）、剧情线（主线/支线/隐藏线）、人物、世界观、伏笔与素材。",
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
    }),
    response: z.object({ ok: z.boolean(), wordCount: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [existing] = await db
        .select()
        .from(schema.chapters)
        .where(eq(schema.chapters.id, args.id));
      if (!existing) throw new Error("章节不存在，可能已被删除");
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

  exportNovel: defineAction({
    description: "把整本小说（完整大纲、剧情线、每章细纲、设定、人物、伏笔与全部章节正文）导出为 TXT 或 Markdown 文本。",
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
