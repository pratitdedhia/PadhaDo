import { Suspense } from "react";
import { LearnFeedClient } from "@/components/feed/LearnFeedClient";
import { PageSkeleton } from "@/components/ui/PageSkeleton";

async function LearnPageContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <LearnFeedClient subjectId={id} />;
}

export default function SubjectLearnPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <LearnPageContent params={params} />
    </Suspense>
  );
}
