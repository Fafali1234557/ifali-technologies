"use client";

import { RefreshCw, ServerCrash } from "lucide-react";
import Link from "next/link";
import { Button, buttonClasses } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

/**
 * Shown when a page inside the app fails. The technical details stay in the server
 * logs; users see a plain message and a reference code they can quote to support.
 */
export default function SchoolError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest =
    typeof error === "object" && error !== null && "digest" in error && typeof error.digest === "string"
      ? error.digest
      : null;
  return (
    <EmptyState
      icon={ServerCrash}
      title="Something went wrong"
      description={
        <>
          <p>This page couldn&apos;t load. Please try again in a moment.</p>
          {digest && <p className="mt-2 font-mono text-xs text-slate-500">Reference: {digest}</p>}
        </>
      }
      action={
        <div className="flex flex-wrap justify-center gap-2">
          <Button onClick={() => retry()}>
            <RefreshCw aria-hidden className="size-4" /> Try again
          </Button>
          <Link href="/dashboard" className={buttonClasses({ variant: "secondary" })}>
            Back to dashboard
          </Link>
        </div>
      }
    />
  );
}
