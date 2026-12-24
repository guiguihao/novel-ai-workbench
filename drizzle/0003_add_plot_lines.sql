CREATE TABLE plot_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  novel_id INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT '支线',
  title TEXT NOT NULL,
  goal TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT '未开始',
  start_chapter TEXT NOT NULL DEFAULT '',
  payoff_chapter TEXT NOT NULL DEFAULT '',
  characters TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE chapter_plot_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  novel_id INTEGER NOT NULL,
  chapter_id INTEGER NOT NULL,
  plot_line_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
