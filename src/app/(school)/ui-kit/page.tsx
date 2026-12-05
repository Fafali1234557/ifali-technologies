import { Inbox, Plus } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/layout/guarded-page";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { FormField, describedBy } from "@/components/ui/form-field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { SearchInput } from "@/components/ui/search-input";
import { Skeleton } from "@/components/ui/skeleton";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { requireTenantContext } from "@/server/tenant/context";
import { InteractiveDemos } from "./interactive-demos";

export const metadata: Metadata = { title: "UI kit" };

/** Example rows for the table demo. Clearly fictional; this page only exists in development. */
const EXAMPLE_ROWS = [
  { no: "EX-0001", name: "Example Student One", cls: "Basic 4 Gold", status: "Admitted" },
  { no: "EX-0002", name: "Example Student Two", cls: "Basic 4 Gold", status: "Pending" },
  { no: "EX-0003", name: "Example Student Three", cls: "JHS 1A", status: "Withdrawn" },
] as const;

const STATUS_TONE = { Admitted: "success", Pending: "warning", Withdrawn: "neutral" } as const;

/**
 * DEVELOPMENT ONLY: every shared component on one page, for design review.
 * Returns "not found" in production builds.
 */
export default function UiKitPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return (
    <Suspense fallback={<PageSkeleton />}>
      <UiKit />
    </Suspense>
  );
}

async function UiKit() {
  await requireTenantContext(); // any signed-in user, development only
  return (
    <div className="space-y-10">
      <PageHeader
        title="UI kit"
        description="Development-only preview of the shared components. Example data below is fictional."
        actions={
          <Button>
            <Plus aria-hidden className="size-4" /> Primary action
          </Button>
        }
      />

      <Section title="Buttons">
        <div className="flex flex-wrap items-center gap-3">
          <Button>Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger">Danger</Button>
          <Button loading>Saving…</Button>
          <Button disabled>Disabled</Button>
          <Button size="sm">Small</Button>
        </div>
      </Section>

      <Section title="Badges and alerts">
        <div className="flex flex-wrap gap-2">
          <Badge>Neutral</Badge>
          <Badge tone="brand">Brand</Badge>
          <Badge tone="success">Paid</Badge>
          <Badge tone="warning">Part-paid</Badge>
          <Badge tone="danger">Overdue</Badge>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <Alert tone="info" title="Information">Helpful context for the user.</Alert>
          <Alert tone="success" title="Saved">The change was saved.</Alert>
          <Alert tone="warning" title="Check this">Something needs attention.</Alert>
          <Alert tone="danger" title="Couldn't save">Explain what went wrong and what to do.</Alert>
        </div>
      </Section>

      <Section title="Form fields">
        <Card>
          <CardBody className="grid gap-5 md:grid-cols-2">
            <FormField id="demo-name" label="First name" required hint="As written on the birth certificate.">
              <Input id="demo-name" aria-describedby={describedBy("demo-name", { hint: "x" })} placeholder="e.g. Ama" />
            </FormField>
            <FormField id="demo-email" label="Email address" error="Enter a valid email address.">
              <Input id="demo-email" defaultValue="not-an-email" aria-invalid aria-describedby="demo-email-error" />
            </FormField>
            <FormField id="demo-class" label="Class">
              <Select id="demo-class" defaultValue="">
                <option value="" disabled>
                  Choose a class
                </option>
                <option>Basic 4 Gold</option>
                <option>JHS 1A</option>
              </Select>
            </FormField>
            <FormField id="demo-disabled" label="Admission number" hint="Generated automatically.">
              <Input id="demo-disabled" disabled defaultValue="EX-0004" />
            </FormField>
            <div className="md:col-span-2">
              <FormField id="demo-notes" label="Notes">
                <Textarea id="demo-notes" placeholder="Optional" />
              </FormField>
            </div>
          </CardBody>
        </Card>
      </Section>

      <Section title="Table with search and pagination">
        <SearchInput placeholder="Search students…" />
        <Table>
          <THead>
            <tr>
              <TH>Admission no.</TH>
              <TH>Name</TH>
              <TH>Class</TH>
              <TH>Status</TH>
            </tr>
          </THead>
          <TBody>
            {EXAMPLE_ROWS.map((row) => (
              <TR key={row.no}>
                <TD className="font-mono text-xs">{row.no}</TD>
                <TD className="font-medium">{row.name}</TD>
                <TD>{row.cls}</TD>
                <TD>
                  <Badge tone={STATUS_TONE[row.status]}>{row.status}</Badge>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
        <Pagination pathname="/ui-kit" searchParams={{}} page={1} pageSize={3} total={3} />
      </Section>

      <Section title="Cards">
        <Card>
          <CardHeader
            title="Card title"
            description="Optional description"
            actions={<Button size="sm" variant="secondary">Action</Button>}
          />
          <CardBody>
            <p className="text-sm text-slate-600">Card content goes here.</p>
          </CardBody>
        </Card>
      </Section>

      <Section title="Empty and loading states">
        <EmptyState
          icon={Inbox}
          title="No students yet"
          description="Students you register will appear here."
          action={<Button>Register a student</Button>}
        />
        <div className="space-y-2">
          <Skeleton className="h-5 w-1/3" />
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-5 w-1/2" />
        </div>
      </Section>

      <Section title="Messages and confirmation">
        <InteractiveDemos />
      </Section>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <h2 className="border-b border-slate-200 pb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">
        {title}
      </h2>
      {children}
    </section>
  );
}
