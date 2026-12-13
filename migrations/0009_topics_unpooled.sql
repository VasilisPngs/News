CREATE INDEX IF NOT EXISTS topics_unpooled ON topics (created_at) WHERE pooled_at IS NULL;
