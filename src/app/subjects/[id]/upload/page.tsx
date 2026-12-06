import { Suspense } from "react";
import { UploadClient } from "@/components/upload/UploadClient";
import { PageSkeleton } from "@/components/ui/PageSkeleton";

async function UploadContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <UploadClient subjectId={id} />;
}

export default function UploadPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <UploadContent params={params} />
    </Suspense>
  );
}
