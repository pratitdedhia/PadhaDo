import { LibraryPackDetailClient } from "@/components/library/LibraryPackDetailClient";

export default async function LibraryPackDetailPage({
  params,
}: {
  params: Promise<{ packId: string }>;
}) {
  const { packId } = await params;
  return <LibraryPackDetailClient packId={packId} />;
}
