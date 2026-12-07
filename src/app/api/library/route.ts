import { NextResponse, type NextRequest } from "next/server";
import { withApiErrorHandler } from "@/lib/security/api-error";
import {
  isValidFirestoreId,
  requireAuthenticatedContext,
} from "@/lib/security/api-helpers";
import { buildPublicPackMetadataDto } from "@/lib/library/allowlist";

export const GET = withApiErrorHandler(async function GET(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(
    request,
    {
      scope: "library_browse",
      maxPerIp: 40,
      maxPerUser: 30,
      windowSeconds: 60,
    },
    { requireVerifiedEmail: true }
  );
  if ("errorResponse" in ctx) return ctx.errorResponse;

  const sp = request.nextUrl.searchParams;
  const q = (sp.get("q") || "").trim().toLowerCase();
  const university = (sp.get("university") || "").trim().toLowerCase();
  const branch = (sp.get("branch") || "").trim();
  const semester = (sp.get("semester") || "").trim();
  const subject = (sp.get("subject") || "").trim().toLowerCase();
  const sort = sp.get("sort") === "popular" ? "popular" : "newest";
  const cursorId = sp.get("cursor") || "";
  const pageLimit = Math.min(15, Math.max(1, Number(sp.get("limit") || 12)));

  let query = ctx.db
    .collection("publicPacks")
    .where("visibilityStatus", "==", "active");

  if (sort === "newest" && branch && !semester) {
    query = query.where("branch", "==", branch);
  } else if (sort === "newest" && semester && !branch) {
    query = query.where("semester", "==", semester);
  }

  query =
    sort === "popular"
      ? query.orderBy("usersCount", "desc")
      : query.orderBy("publishedAt", "desc");

  if (cursorId && isValidFirestoreId(cursorId)) {
    const cursorSnap = await ctx.db.collection("publicPacks").doc(cursorId).get();
    if (cursorSnap.exists) {
      query = query.startAfter(cursorSnap);
    }
  }

  const hasTextFilter = Boolean(q || university || subject || (branch && semester));
  const fetchSize = hasTextFilter ? 30 : pageLimit + 1;
  const snap = await query.limit(fetchSize).get();

  const matchingDocs = snap.docs.filter((doc) => {
    const d = doc.data();
    if (branch && String(d.branch ?? "").toLowerCase() !== branch.toLowerCase()) {
      return false;
    }
    if (semester && String(d.semester ?? "").toLowerCase() !== semester.toLowerCase()) {
      return false;
    }
    if (
      university &&
      !String(d.university ?? "").toLowerCase().includes(university)
    ) {
      return false;
    }
    if (
      subject &&
      !String(d.subjectName ?? "").toLowerCase().includes(subject)
    ) {
      return false;
    }
    if (q) {
      const hay = [
        d.title,
        d.subjectName,
        d.description,
        d.university,
        d.branch,
        d.semester,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const sliced = matchingDocs.slice(0, pageLimit);
  const hasMore = matchingDocs.length > pageLimit || (!hasTextFilter && snap.docs.length > pageLimit);
  const nextCursor =
    hasMore && sliced.length > 0 ? sliced[sliced.length - 1].id : null;

  return NextResponse.json({
    packs: sliced.map((doc) => buildPublicPackMetadataDto(doc.id, doc.data())),
    nextCursor,
  });
}, "/api/library");
