interface StatCardProps {
  label: string
  value: string
  /** One sentence of context under the number. */
  hint?: string
}

/** A number the owner glances at (docs/18 §7): label, tabular value, context. */
export function StatCard({ label, value, hint }: StatCardProps) {
  return (
    <div
      data-slot="stat-card"
      className="flex flex-col gap-1 rounded-xl border bg-card bg-linear-to-t from-(--surface-wash) to-card to-70% p-4 shadow-card"
    >
      <dt className="text-[13px] font-medium text-muted-foreground">{label}</dt>
      <dd className="flex flex-col gap-1">
        <span className="text-2xl leading-8 font-semibold tracking-[-0.03em] tabular-nums">
          {value}
        </span>
        {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
      </dd>
    </div>
  )
}
