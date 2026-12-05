import { Construction } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";

/**
 * Honest placeholder for a module that is planned but not built yet.
 * The page around it already enforces the module's permissions.
 */
export function ModulePlaceholder({
  title,
  description,
  phase,
  plannedFeatures,
}: {
  title: string;
  description: string;
  phase: number;
  plannedFeatures: string[];
}) {
  return (
    <div className="space-y-6">
      <PageHeader title={title} description={description} />
      <EmptyState
        icon={Construction}
        title={`Coming in Phase ${phase}`}
        description={
          <div className="space-y-3">
            <p>This module is planned but not built yet. Nothing here is live.</p>
            <ul className="list-inside list-disc text-left text-slate-600">
              {plannedFeatures.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          </div>
        }
      />
    </div>
  );
}
