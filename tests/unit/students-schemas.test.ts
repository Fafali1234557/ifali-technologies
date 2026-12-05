import { describe, expect, it } from "vitest";
import { STATUS_CHANGES, addGuardianSchema, admissionSchema, formatAdmissionNumber, studentSchema } from "@/features/students/schemas";

const student = {
  firstName: " Ama ",
  middleName: "",
  lastName: "Mensah",
  dateOfBirth: "2018-03-14",
  gender: "",
  address: "",
  previousSchool: "",
  admissionDate: "2026-09-01",
};
const guardian = { fullName: "Akosua Mensah", phone: "+233 24 123 4567", email: "", address: "", occupation: "", relationship: "Mother" };

describe("student schemas", () => {
  it("cleans a student: trims, blanks become null", () => {
    const out = studentSchema.parse(student);
    expect(out).toMatchObject({ firstName: "Ama", middleName: null, gender: null, address: null });
    expect(studentSchema.parse(out)).toEqual(out);
  });

  it("refuses a birth date on or after the admission date, and impossible dates", () => {
    expect(studentSchema.safeParse({ ...student, dateOfBirth: "2026-09-01" }).success).toBe(false);
    expect(studentSchema.safeParse({ ...student, dateOfBirth: "2018-02-30" }).success).toBe(false);
    expect(studentSchema.safeParse({ ...student, gender: "OTHER" }).success).toBe(false);
  });

  it("an admission needs a reachable guardian, and a class only when admitting now", () => {
    const ok = admissionSchema.parse({ ...student, guardian, admitNow: false, classId: "" });
    expect(ok.classId).toBeNull();
    expect(ok.guardian.email).toBeNull();
    expect(ok.guardian.phone).toBe("+233241234567");
    expect(admissionSchema.parse(ok)).toEqual(ok);
    expect(admissionSchema.safeParse({ ...student, guardian: { ...guardian, phone: "call me" } }).success).toBe(false);
    expect(
      admissionSchema.safeParse({ ...student, guardian, admitNow: false, classId: "0196f1d0-0000-7000-8000-000000000001" }).success,
    ).toBe(false);
  });

  it("adding a guardian: new person or existing one", () => {
    expect(addGuardianSchema.safeParse({ mode: "new", ...guardian }).success).toBe(true);
    expect(addGuardianSchema.safeParse({ mode: "existing", guardianId: "nope", relationship: "Uncle" }).success).toBe(false);
  });

  it("formats admission numbers and only allows sensible status changes", () => {
    expect(formatAdmissionNumber(2026, 7)).toBe("ADM-2026-0007");
    expect(formatAdmissionNumber(2026, 12345)).toBe("ADM-2026-12345");
    expect(STATUS_CHANGES.PENDING).toEqual(["ADMITTED", "REJECTED"]);
    expect(STATUS_CHANGES.ADMITTED).toEqual(["WITHDRAWN"]);
    expect(STATUS_CHANGES.REJECTED).not.toContain("ADMITTED");
  });
});
