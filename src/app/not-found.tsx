import { SearchX } from "lucide-react";
import Link from "next/link";
import { buttonClasses } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center px-6">
      <div className="w-full max-w-lg">
        <EmptyState
          icon={SearchX}
          title="Page not found"
          description="The page you're looking for doesn't exist, or you don't have access to it."
          action={
            <Link href="/dashboard" className={buttonClasses()}>
              Go to dashboard
            </Link>
          }
        />
      </div>
    </main>
  );
}
