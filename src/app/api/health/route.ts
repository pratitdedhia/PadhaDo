import { NextResponse } from "next/server";
import { EMBEDDING_DIMENSION } from "@/lib/ai/constants";
import { isFirebaseClientConfigured } from "@/lib/firebase";
import { isFirebaseAdminConfigured } from "@/lib/firebase-admin";

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: "studyreels",
    backend: "firebase-spark",
    embeddingDimension: EMBEDDING_DIMENSION,
    firebaseClientConfigured: isFirebaseClientConfigured(),
    firebaseAdminConfigured: isFirebaseAdminConfigured(),
  });
}
