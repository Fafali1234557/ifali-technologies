import { ArrowLeft, GraduationCap, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GuardedPage } from "@/components/layout/guarded-page";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import {
  ArchiveClassButton,
  AssignTeacherButton,
  EditClassButton,
  TeacherRowActions,
} from "@/features/classes/components/class-buttons";
import { loadClassDetail } from "@/server/data/classes";
import { NotFoundError } from "@/server/errors";
import type { TenantContext } from "@/server/tenant/resolve";

export const metadata: Metadata = { title: "Class" };

export default function ClassDetailPage({ params }: PageProps<"/classes/[classId]">) {
  return <GuardedPage page="/classes">{async (ctx) => <ClassDetail ctx={ctx} classId={(await params).classId} />}</GuardedPage>;
}

async function ClassDetail({ ctx, classId }: { ctx: TenantContext; classId: string }) {
  let data: Awaited<ReturnType<typeof loadClassDetail>>;
  try {
    data = await loadClassDetail(ctx, classId);
  } catch (error) {
    // Another school's class, a class this teacher isn't assigned to, or a made-up id: all look the same.
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  const { cls, teacherOptions } = data;
  const assigned = new Set(cls.teachers.map((t) => t.membershipId));
  const available = teacherOptions.filter((t) => !assigned.has(t.membershipId));
  const details = [cls.level, cls.section].filter(Boolean).join(" · ");

  return (
    <div className="space-y-6">
      <Link href="/classes" className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-brand-700">
        <ArrowLeft aria-hidden className="size-4" /> All classes
      </Link>
      <PageHeader
        title={cls.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span>{[cls.academicYear.name, details, cls.capacity ? `Capacity ${cls.capacity}` : "No capacity limit"].filter(Boolean).join(" · ")}</span>
            {cls.archived && <Badge tone="warning">Archived</Badge>}
          </span>
        }
        actions={
          cls.canManage ? (
            <div className="flex gap-2">
              {!cls.archived && (
                <EditClassButton
                  classId={cls.id}
                  year={cls.academicYear}
                  initial={{ name: cls.name, level: cls.level, section: cls.section, capacity: cls.capacity }}
                />
              )}
              <ArchiveClassButton classId={cls.id} name={cls.name} archived={cls.archived} />
            </div>
          ) : undefined
        }
      />

      <Card>
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <Users aria-hidden className="size-4 text-brand-500" /> Teachers
            </span>
          }
          description="The class teacher (form master) is marked with a star."
          actions={cls.canManage && !cls.archived ? <AssignTeacherButton classId={cls.id} options={available} /> : undefined}
        />
        {cls.teachers.length === 0 ? (
          <CardBody>
            <p className="text-sm text-slate-600">
              No teachers assigned yet.
              {cls.canManage && teacherOptions.length === 0 && (
                <>
                  {" "}
                  Your school has no active teachers.{" "}
                  <Link href="/users" className="font-medium text-brand-700 underline">
                    Invite a teacher
                  </Link>{" "}
                  first.
                </>
              )}
            </p>
          </CardBody>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <THead>
                <TR>
                  <TH>Name</TH>
                  <TH>Role in class</TH>
                  {cls.canManage && (
                    <TH className="text-right">
                      <span className="sr-only">Actions</span>
                    </TH>
                  )}
                </TR>
              </THead>
              <TBody>
                {cls.teachers.map((t) => (
                  <TR key={t.assignmentId}>
                    <TD>
                      <p className="font-medium text-slate-900">{t.name}</p>
                      <p className="text-xs text-slate-500">{t.email}</p>
                    </TD>
                    <TD>
                      <span className="flex flex-wrap gap-1.5">
                        {t.isClassTeacher ? <Badge tone="brand">★ Class teacher</Badge> : <span className="text-sm text-slate-600">Teacher</span>}
                        {!t.isActive && <Badge tone="danger">Suspended</Badge>}
                      </span>
                    </TD>
                    {cls.canManage && (
                      <TD>
                        <TeacherRowActions
                          classId={cls.id}
                          membershipId={t.membershipId}
                          name={t.name}
                          isClassTeacher={t.isClassTeacher}
                          archived={cls.archived}
                        />
                      </TD>
                    )}
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        )}
      </Card>

      <Card>
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <GraduationCap aria-hidden className="size-4 text-brand-500" /> Students
            </span>
          }
        />
        <CardBody>
          <EmptyState
            icon={GraduationCap}
            title="Students come next"
            description="The class list (roster) will appear here once student admissions are added in the next phase."
          />
        </CardBody>
      </Card>
    </div>
  );
}
