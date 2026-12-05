"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { switchMembershipForCurrentSession } from "@/server/tenant/context";

const selectSchema = z.object({ membershipId: z.uuid() });

export async function selectMembership(formData: FormData): Promise<void> {
  const parsed = selectSchema.safeParse({ membershipId: formData.get("membershipId") });
  if (!parsed.success) redirect("/select-school");

  const ok = await switchMembershipForCurrentSession(parsed.data.membershipId);
  redirect(ok ? "/dashboard" : "/select-school");
}
