-- Weekly event progress, one row per account per week (week = that Monday).
CREATE TABLE IF NOT EXISTS fw_weekly_progress (
  account_id BIGINT NOT NULL REFERENCES fw_accounts(id) ON DELETE CASCADE,
  week DATE NOT NULL,
  matches INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  goals INTEGER NOT NULL DEFAULT 0,
  clean_sheets INTEGER NOT NULL DEFAULT 0,
  claimed JSONB NOT NULL DEFAULT '[]'::jsonb,
  PRIMARY KEY (account_id, week)
);
