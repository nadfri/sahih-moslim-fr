-- Enable trigram indexes for fast case-insensitive substring search.
-- This complements PostgreSQL FTS: the current UI expects substring matching
-- (e.g. searching "Omar" inside a longer name/text), so pg_trgm is a better
-- fit than a plain B-tree index.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS "idx_hadith_matn_ar_trgm"
ON "Hadith" USING GIN ("matn_ar" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "idx_hadith_matn_fr_trgm"
ON "Hadith" USING GIN ("matn_fr" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "idx_hadith_matn_en_trgm"
ON "Hadith" USING GIN ("matn_en" gin_trgm_ops);
