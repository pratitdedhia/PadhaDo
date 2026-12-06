import "server-only";
import { FieldValue, type Firestore, type Query } from "firebase-admin/firestore";

export interface RetrievedChunk {
  id: string;
  documentId: string;
  documentName: string;
  pageNumber: number;
  headingPath: string | null;
  text: string;
  similarity: number;
}

export class VectorIndexNotReadyError extends Error {
  public readonly publicMessage = "Search index is not ready";

  constructor(message = "Search index is not ready") {
    super(message);
    this.name = "VectorIndexNotReadyError";
  }
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

function toNumberArray(raw: unknown): number[] | null {
  if (Array.isArray(raw)) {
    return raw.map(Number);
  }
  if (raw && typeof raw === "object" && "toArray" in raw) {
    return (raw as { toArray: () => number[] }).toArray();
  }
  return null;
}

function isEmulatorFallbackAllowed(): boolean {
  return Boolean(
    process.env.FIRESTORE_EMULATOR_HOST ||
      process.env.ALLOW_EMULATOR_VECTOR_FALLBACK === "true"
  );
}

/**
 * Vector similarity search strictly scoped to either `users/{uid}/subjects/{subjectId}/chunks`
 * or an explicit shared library pack (`publicPacks/{packId}/chunks`).
 * Uses Firestore `findNearest` (COLLECTION scope) as primary.
 * In production, errors fail loudly with VectorIndexNotReadyError ("Search index is not ready")
 * instead of silently falling back. Only when running against the Firestore Emulator
 * (`FIRESTORE_EMULATOR_HOST`) does it run a filtered, paginated cosine scan.
 */
export async function searchSubjectChunks(params: {
  db: Firestore;
  uid: string;
  subjectId: string;
  packId?: string | null;
  packVersion?: number | null;
  queryEmbedding: number[];
  limit?: number;
  kindFilter?: "notes" | "pyq";
}): Promise<RetrievedChunk[]> {
  const { db, uid, subjectId, packId, packVersion, queryEmbedding, limit = 6, kindFilter } = params;
  const chunksCol = packId
    ? packVersion && packVersion >= 1
      ? db
          .collection("publicPacks")
          .doc(packId)
          .collection("versions")
          .doc(String(packVersion))
          .collection("chunks")
      : db.collection("publicPacks").doc(packId).collection("chunks")
    : db
        .collection("users")
        .doc(uid)
        .collection("subjects")
        .doc(subjectId)
        .collection("chunks");

  const baseQuery: Query = kindFilter
    ? chunksCol.where("documentKind", "==", kindFilter)
    : chunksCol;

  try {
    const vectorQuery = baseQuery.findNearest({
      vectorField: "embedding",
      queryVector: FieldValue.vector(queryEmbedding),
      limit,
      distanceMeasure: "COSINE",
    });

    const snap = await vectorQuery.get();
    return snap.docs.map((doc) => {
      const d = doc.data();
      const vec = toNumberArray(d.embedding);
      return {
        id: doc.id,
        documentId: String(d.documentId ?? ""),
        documentName: String(d.documentName ?? "Notes"),
        pageNumber: Number(d.pageNumber ?? 1),
        headingPath: d.headingPath ? String(d.headingPath) : null,
        text: String(d.text ?? ""),
        similarity: vec ? cosineSimilarity(queryEmbedding, vec) : 0,
      };
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : "unknown";
    console.error("[VectorSearch] findNearest failed", { subjectId, reason });

    if (!isEmulatorFallbackAllowed()) {
      throw new VectorIndexNotReadyError("Search index is not ready");
    }

    // Emulator-only fallback: filter in the query before limit and paginate
    const pageSize = 200;
    const scored: RetrievedChunk[] = [];
    let lastDoc: FirebaseFirestore.QueryDocumentSnapshot | null = null;

    while (true) {
      let pageQuery = baseQuery.limit(pageSize);
      if (lastDoc) {
        pageQuery = pageQuery.startAfter(lastDoc);
      }
      const pageSnap = await pageQuery.get();
      if (pageSnap.empty) break;

      for (const doc of pageSnap.docs) {
        const d = doc.data();
        const vec = toNumberArray(d.embedding);
        if (!vec) continue;
        scored.push({
          id: doc.id,
          documentId: String(d.documentId ?? ""),
          documentName: String(d.documentName ?? "Notes"),
          pageNumber: Number(d.pageNumber ?? 1),
          headingPath: d.headingPath ? String(d.headingPath) : null,
          text: String(d.text ?? ""),
          similarity: cosineSimilarity(queryEmbedding, vec),
        });
      }

      if (pageSnap.docs.length < pageSize) break;
      lastDoc = pageSnap.docs[pageSnap.docs.length - 1];
    }

    scored.sort((a, b) => b.similarity - a.similarity);
    return scored.slice(0, limit);
  }
}
