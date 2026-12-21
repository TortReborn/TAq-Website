ALTER TABLE public.promo_suggestions
  ADD COLUMN IF NOT EXISTS rank_steps SMALLINT NOT NULL DEFAULT 1 CHECK (rank_steps IN (1, 2));
