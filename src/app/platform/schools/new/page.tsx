import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/layout/guarded-page";
import { Alert } from "@/components/ui/alert";
import { Card, CardBody } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { CreateSchoolForm } from "@/features/platform/components/create-school-form";
import { planOptionLabel } from "@/features/platform/labels";
import { loadPlatformPlans } from "@/server/data/platform";

export const metadata: Metadata = { title: "Add a school · IFALI platform" };

export default function NewSchoolPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewSchool />
    </Suspense>
  );
}

async function NewSchool() {
  const plans = (await loadPlatformPlans()).filter((p) => p.isActive).map((p) => ({ id: p.id, label: planOptionLabel(p) }));
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        title="Add a school"
        description="Creates the school on a free trial and emails its first school admin an invitation. They set up everything else themselves."
      />
      {plans.length === 0 ? (
        <Alert tone="warning" title="Add a plan first">
          Every school needs a plan.{" "}
          <Link href="/platform/plans" className="font-medium underline">
            Go to Plans
          </Link>
          .
        </Alert>
      ) : (
        <Card>
          <CardBody>
            <CreateSchoolForm plans={plans} />
          </CardBody>
        </Card>
      )}
    </div>
  );
}
