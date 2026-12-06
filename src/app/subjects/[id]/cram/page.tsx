import { Suspense } from "react";
import { CramModeClient } from "@/components/cram/CramModeClient";
import { PageSkeleton } from "@/components/ui/PageSkeleton";

async function CramPageContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <CramModeClient subjectId={id} />;
}

export default function SubjectCramPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <CramPageContent params={params} />
    </Suspense>
  );
}
