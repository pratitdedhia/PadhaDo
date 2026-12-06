/**
 * Single source of truth for embedding vector dimensionality.
 * Must stay synchronized with:
 * - `vector(768)` columns in `supabase/migrations/001_initial_schema.sql`
 * - `vector(768)` parameter in `supabase/migrations/003_vector_search_rpc.sql`
 * - Gemini `outputDimensionality` parameter in the AI provider adapter
 */
export const EMBEDDING_DIMENSION = 768 as const;

export const DEFAULT_EMBEDDING_MODEL =
  process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-001";
export const DEFAULT_LLM_MODEL =
  process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
