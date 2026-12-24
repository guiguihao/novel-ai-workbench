# 长篇小说AI工作台 (Novel AI Workbench)

一个通用长篇小说 AI 工作台，运行在 [Muse](https://muse.ai) 的 Space 运行时上。

## 功能

- 多本小说管理：完整大纲、卷纲、逐章细纲（覆盖率与缺纲提醒、批量建章）
- 剧情线管理：主线 / 多条支线 / 隐藏线，章节标注推进的剧情线，缺主线提醒
- 章节正文：自动保存、字数统计
- 人物卡、世界观条目、伏笔追踪、素材库
- AI 写作提示词组装：把大纲、细纲、剧情线、人物等拼成可复制到外部模型的提示词（不内置模型；隐藏线带“不要提前揭露”提醒）
- 导出 TXT / Markdown（含大纲、剧情线与逐章标注）

## 结构

- `client/` — React 前端（`client/src/App.tsx`）
- `server/src/actions.ts` — 服务端 actions（通用 CRUD 与导出）
- `server/src/schema.ts` — Drizzle 数据模型
- `drizzle/` — 数据库迁移
- `space.json` — Muse Space 元信息

## 说明

- 本仓库只包含工作台的代码，不包含任何小说内容数据；数据保存在运行时数据库中，不随代码发布。
- 依赖 `@hatch/space-sdk` 是 Muse Space 运行时内部包（`package.json` 中为本地文件路径），在 Muse 之外无法直接 `bun install` 运行；仓库主要用于代码存档与参考。
- 构建脚本见 `package.json` 的 `scripts`（Bun + TypeScript + React + Drizzle ORM）。
