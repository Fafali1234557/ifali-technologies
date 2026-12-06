import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/layout/guarded-page";
import { Card, CardBody } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { CreateSchoolForm } from "@/features/platform/components/create-school-form";
import { loadPlatformActor } from "@/server/data/platform";

export const metadata: Metadata = { title: "Add a school · IFALI platform" };

export default function NewSchoolPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewSchool />
    </Suspense>
  );
}

async function NewSchool() {
  await loadPlatformActor();
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        title="Add a school"
        description="Creates the school and emails its first school admin an invitation. They set up everything else themselves."
      />
      <Card>
        <CardBody>
          <CreateSchoolForm />
        </CardBody>
      </Card>
    </div>
  );
}
