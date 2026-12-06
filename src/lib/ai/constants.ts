/**
 * Single source of truth for embedding vector dimensionality.
 * Must stay synchronized with:
 * - `vectorConfig.dimension` in `firestore.indexes.json`
 * - `outputDimensionality` passed to the Gemini embedding model
 */
export const EMBEDDING_DIMENSION = 768 as const;

export const DEFAULT_EMBEDDING_MODEL =
  process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-001";
export const DEFAULT_LLM_MODEL =
  process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
