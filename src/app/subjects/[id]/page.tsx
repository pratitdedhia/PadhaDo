import { Suspense } from "react";
import { SubjectOverviewClient } from "@/components/subjects/SubjectOverviewClient";
import { PageSkeleton } from "@/components/ui/PageSkeleton";

async function SubjectContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <SubjectOverviewClient subjectId={id} />;
}

export default function SubjectOverviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SubjectContent params={params} />
    </Suspense>
  );
}
