"use client";

import { Archive } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";

export function InteractiveDemos() {
  const toast = useToast();
  return (
    <div className="flex flex-wrap gap-3">
      <Button variant="secondary" onClick={() => toast.success("Student record saved.")}>
        Show success message
      </Button>
      <Button variant="secondary" onClick={() => toast.error("Couldn't save. Please try again.")}>
        Show error message
      </Button>
      <ConfirmDialog
        trigger={(open) => (
          <Button variant="danger" onClick={open}>
            <Archive aria-hidden className="size-4" /> Archive class…
          </Button>
        )}
        title="Archive Basic 4 Gold?"
        description="The class is hidden from new enrolments. Students keep their class history. (Demo only: nothing is changed.)"
        confirmLabel="Archive class"
        onConfirm={async () => {
          await new Promise((r) => setTimeout(r, 800));
          toast.success("Demo: class archived.");
        }}
      />
    </div>
  );
}
