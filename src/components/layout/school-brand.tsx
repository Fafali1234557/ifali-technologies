/** The school's logo (or its initials on the brand colour) and name. */
export function SchoolBrand({ name, logoUrl }: { name: string; logoUrl?: string | null }) {
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase())
      .join("") || "S";
  return (
    <div className="flex min-w-0 items-center gap-3">
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- private, session-checked file; not for the image optimiser
        <img src={logoUrl} alt="" className="size-9 shrink-0 rounded-lg border border-slate-100 bg-white object-contain" />
      ) : (
        <div
          aria-hidden
          className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-school font-display text-sm font-bold text-white"
        >
          {initials}
        </div>
      )}
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-slate-900">{name}</p>
        <p className="text-xs text-slate-500">IFALI SMS</p>
      </div>
    </div>
  );
}
