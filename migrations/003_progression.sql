-- Best Ranked division reached (10 = Division 10, 0 = Elite), for one-off promotion rewards.
ALTER TABLE fw_ranked_profiles ADD COLUMN IF NOT EXISTS best_division SMALLINT NOT NULL DEFAULT 10 CHECK (best_division BETWEEN 0 AND 10);

-- Existing players already hold their current division, so they are not paid for it again
-- after this update. Rows that have since moved up are left as they are. These thresholds
-- match DIVISIONS in public/economy.js.
UPDATE fw_ranked_profiles SET best_division = LEAST(best_division, CASE
  WHEN rating >= 1850 THEN 0 WHEN rating >= 1720 THEN 1 WHEN rating >= 1600 THEN 2 WHEN rating >= 1490 THEN 3
  WHEN rating >= 1390 THEN 4 WHEN rating >= 1300 THEN 5 WHEN rating >= 1220 THEN 6 WHEN rating >= 1150 THEN 7
  WHEN rating >= 1090 THEN 8 WHEN rating >= 1040 THEN 9 ELSE 10 END)
WHERE best_division = 10;
