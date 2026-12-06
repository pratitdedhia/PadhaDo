import "server-only";
import { FieldValue, type Firestore } from "firebase-admin/firestore";

export interface RetrievedChunk {
  id: string;
  documentId: string;
  documentName: string;
  pageNumber: number;
  headingPath: string | null;
  text: string;
  similarity: number;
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

/**
 * Vector similarity search strictly scoped to `users/{uid}/subjects/{subjectId}/chunks`.
 * Uses Firestore `findNearest` (COLLECTION scope) as primary, with an in-process
 * fallback scoped to the exact same user subcollection if the vector index is still building.
 */
export async function searchSubjectChunks(params: {
  db: Firestore;
  uid: string;
  subjectId: string;
  queryEmbedding: number[];
  limit?: number;
  kindFilter?: "notes" | "pyq";
}): Promise<RetrievedChunk[]> {
  const { db, uid, subjectId, queryEmbedding, limit = 6, kindFilter } = params;
  const chunksCol = db
    .collection("users")
    .doc(uid)
    .collection("subjects")
    .doc(subjectId)
    .collection("chunks");

  try {
    const baseQuery = kindFilter
      ? chunksCol.where("documentKind", "==", kindFilter)
      : chunksCol;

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
        similarity: vec ? cosineSimilarity(queryEmbedding, vec) : 0.75,
      };
    });
  } catch {
    // Fallback when Firestore vector index is still building or running in local emulator
    const allSnap = await chunksCol.limit(400).get();
    const scored: RetrievedChunk[] = [];
    for (const doc of allSnap.docs) {
      const d = doc.data();
      if (kindFilter && d.documentKind !== kindFilter) continue;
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
    scored.sort((a, b) => b.similarity - a.similarity);
    return scored.slice(0, limit);
  }
}
