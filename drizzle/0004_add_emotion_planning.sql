ALTER TABLE chapters ADD COLUMN emotion_phase TEXT NOT NULL DEFAULT '未规划';
--> statement-breakpoint
ALTER TABLE chapters ADD COLUMN emotion_value INTEGER;
--> statement-breakpoint
ALTER TABLE chapters ADD COLUMN emotion_note TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TABLE emotion_arcs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  novel_id INTEGER NOT NULL,
  pattern TEXT NOT NULL DEFAULT '先抑后扬',
  title TEXT NOT NULL,
  suppress TEXT NOT NULL DEFAULT '',
  turning TEXT NOT NULL DEFAULT '',
  payoff TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT '未开始',
  start_chapter TEXT NOT NULL DEFAULT '',
  payoff_chapter TEXT NOT NULL DEFAULT '',
  characters TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
