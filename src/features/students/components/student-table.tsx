import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { ADMISSION_STATUS_LABELS, ADMISSION_STATUS_TONES } from "@/features/students/labels";
import type { AdmissionStatus } from "@/generated/prisma/enums";
import { formatCalendarDate } from "@/lib/dates";

export type StudentRow = {
  id: string;
  admissionNumber: string;
  name: string;
  admissionDate: string;
  status: AdmissionStatus;
  currentClass: { id: string; name: string; yearName: string } | null;
  primaryGuardian: { name: string; phone: string } | null;
};

/** The student list used on the Students and Admissions pages. */
export function StudentTable({
  students,
  dateFormat,
  showClass = true,
  showGuardian = true,
}: {
  students: StudentRow[];
  dateFormat: string;
  showClass?: boolean;
  showGuardian?: boolean;
}) {
  return (
    <div className="overflow-x-auto">
      <Table>
        <THead>
          <TR>
            <TH>Student</TH>
            <TH>Admission no.</TH>
            {showClass && <TH>Class</TH>}
            {showGuardian && <TH>Primary contact</TH>}
            <TH>Registered</TH>
            <TH>Status</TH>
          </TR>
        </THead>
        <TBody>
          {students.map((s) => (
            <TR key={s.id}>
              <TD>
                <Link href={`/students/${s.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                  {s.name}
                </Link>
              </TD>
              <TD className="font-mono text-xs text-slate-600">{s.admissionNumber}</TD>
              {showClass && <TD className="text-sm text-slate-600">{s.currentClass?.name ?? <span className="text-slate-400">—</span>}</TD>}
              {showGuardian && (
                <TD className="text-sm text-slate-600">
                  {s.primaryGuardian ? (
                    <>
                      <span className="block">{s.primaryGuardian.name}</span>
                      <span className="text-xs text-slate-500">{s.primaryGuardian.phone}</span>
                    </>
                  ) : (
                    "—"
                  )}
                </TD>
              )}
              <TD className="text-sm whitespace-nowrap text-slate-600">{formatCalendarDate(s.admissionDate, dateFormat)}</TD>
              <TD>
                <Badge tone={ADMISSION_STATUS_TONES[s.status]}>{ADMISSION_STATUS_LABELS[s.status]}</Badge>
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </div>
  );
}
