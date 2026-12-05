/** School initials on the school's brand colour (the logo upload arrives in Phase 3). */
export function SchoolBrand({ name }: { name: string }) {
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase())
      .join("") || "S";
  return (
    <div className="flex min-w-0 items-center gap-3">
      <div
        aria-hidden
        className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-school font-display text-sm font-bold text-white"
      >
        {initials}
      </div>
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-slate-900">{name}</p>
        <p className="text-xs text-slate-500">IFALI SMS</p>
      </div>
    </div>
  );
}
