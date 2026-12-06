import { Suspense } from "react";
import { AuthFormClient } from "@/components/auth/AuthFormClient";
import { PageSkeleton } from "@/components/ui/PageSkeleton";

async function RegisterContent({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;
  const safeNext =
    params.next && params.next.startsWith("/") && !params.next.startsWith("//")
      ? params.next
      : "/dashboard";

  return <AuthFormClient mode="register" nextPath={safeNext} />;
}

export default function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <RegisterContent searchParams={searchParams} />
    </Suspense>
  );
}
