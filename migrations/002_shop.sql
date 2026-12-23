-- In-game coins and the shop. Coins are earned by playing; there are no real-money purchases.
ALTER TABLE fw_ranked_profiles ADD COLUMN IF NOT EXISTS coins INTEGER NOT NULL DEFAULT 1000 CHECK (coins >= 0);

-- Every shop purchase, for support questions and to stop double-buying a market card.
CREATE TABLE IF NOT EXISTS fw_shop_purchases (
  id BIGSERIAL PRIMARY KEY,
  account_id BIGINT NOT NULL REFERENCES fw_accounts(id) ON DELETE CASCADE,
  item VARCHAR(40) NOT NULL,
  price INTEGER NOT NULL CHECK (price >= 0),
  cards JSONB NOT NULL DEFAULT '[]'::jsonb,
  coins_back INTEGER NOT NULL DEFAULT 0,
  day DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fw_shop_purchases_account_idx ON fw_shop_purchases(account_id, created_at DESC);
