CREATE TABLE contrast_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  novel_id INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT '主角↔反派',
  title TEXT NOT NULL,
  left_name TEXT NOT NULL DEFAULT '',
  left_role TEXT NOT NULL DEFAULT '主角',
  right_name TEXT NOT NULL DEFAULT '',
  right_role TEXT NOT NULL DEFAULT '反派',
  axis TEXT NOT NULL DEFAULT '',
  mirror TEXT NOT NULL DEFAULT '',
  divergence TEXT NOT NULL DEFAULT '',
  theme TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT '未开始',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE contrast_milestones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  novel_id INTEGER NOT NULL,
  group_id INTEGER NOT NULL,
  chapter_num INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL,
  event_kind TEXT NOT NULL DEFAULT '各自成长',
  left_growth TEXT NOT NULL DEFAULT '',
  right_growth TEXT NOT NULL DEFAULT '',
  left_power INTEGER,
  right_power INTEGER,
  note TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
