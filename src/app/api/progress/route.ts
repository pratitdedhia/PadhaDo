import { NextResponse, type NextRequest } from "next/server";
import { withApiErrorHandler } from "@/lib/security/api-error";
import { requireAuthenticatedContext } from "@/lib/security/api-helpers";
import { resolvePackContentRoot } from "@/lib/library/resolve-subject";

export const GET = withApiErrorHandler(async function GET(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(request, {
    scope: "progress_read",
    maxPerIp: 60,
    maxPerUser: 45,
    windowSeconds: 60,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  const userRef = ctx.db.collection("users").doc(ctx.user.uid);
  const [userSnap, subjectsSnap] = await Promise.all([
    userRef.get(),
    userRef.collection("subjects").get(),
  ]);

  const streakCount = Number(userSnap.data()?.streakCount ?? 0);
  let totalTopics = 0;
  let topicsMastered = 0;

  const weakTopics: Array<{
    subjectId: string;
    subjectName: string;
    topicId: string;
    title: string;
    masteryPct: number;
    importanceScore: number;
  }> = [];

  for (const sDoc of subjectsSnap.docs) {
    const sData = sDoc.data();
    const subjectName = String(sData.name ?? "Subject");
    const isLinked = sData.sourceType === "linked" && typeof sData.packId === "string" && sData.packId;
    let topicSourceRef = sDoc.ref;

    if (isLinked) {
      const packRef = ctx.db.collection("publicPacks").doc(String(sData.packId));
      const packSnap = await packRef.get();
      if (!packSnap.exists || packSnap.data()?.visibilityStatus !== "active") {
        continue;
      }
      topicSourceRef = resolvePackContentRoot(packRef, packSnap.data() || {});
    }

    const [topicsSnap, progSnap] = await Promise.all([
      topicSourceRef.collection("topics").where("level", "==", "topic").get(),
      sDoc.ref.collection("progress").get(),
    ]);

    const progMap = new Map(progSnap.docs.map((p) => [p.id, p.data()]));

    for (const tDoc of topicsSnap.docs) {
      totalTopics++;
      const t = tDoc.data();
      const prog = progMap.get(tDoc.id);
      const masteryPct = Number(prog?.masteryPct ?? 0);
      const status = String(prog?.status ?? "unseen");

      if (status === "known" || masteryPct >= 80) {
        topicsMastered++;
      }

      if (status === "needs_revision" || (prog && masteryPct < 60)) {
        weakTopics.push({
          subjectId: sDoc.id,
          subjectName,
          topicId: tDoc.id,
          title: String(t.title ?? "Topic"),
          masteryPct,
          importanceScore: Number(t.importanceScore ?? 0),
        });
      }
    }
  }

  weakTopics.sort((a, b) => b.importanceScore - a.importanceScore);

  return NextResponse.json({
    streakCount,
    topicsMastered,
    totalTopics,
    weakTopics: weakTopics.slice(0, 20),
  });
}, "/api/progress");
