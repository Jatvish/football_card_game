-- Best Ranked division reached (10 = Division 10, 0 = Elite), for one-off promotion rewards.
ALTER TABLE fw_ranked_profiles ADD COLUMN IF NOT EXISTS best_division SMALLINT NOT NULL DEFAULT 10 CHECK (best_division BETWEEN 0 AND 10);
