import { ShieldX } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/ui/empty-state";
import { buttonClasses } from "@/components/ui/button";

/** Shown when a signed-in user opens a page their role does not allow. */
export function AccessDenied() {
  return (
    <EmptyState
      icon={ShieldX}
      title="You don't have access to this page"
      description="Your role in this school doesn't include this area. If you think you need access, please ask your school administrator."
      action={
        <Link href="/dashboard" className={buttonClasses({ variant: "secondary" })}>
          Back to dashboard
        </Link>
      }
    />
  );
}
