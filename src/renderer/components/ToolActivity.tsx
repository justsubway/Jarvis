interface ToolActivityProps {
  /** Human-readable label, e.g. "Searching web..." */
  label: string | null
}

/**
 * Pill below the voice orb that fades in/out as tools execute. Step 1 keeps
 * this purely presentational; step 5 will drive `label` from real tool
 * execution events streamed from the main process.
 */
export function ToolActivity({ label }: ToolActivityProps): JSX.Element {
  return (
    <div
      className={[
        'pointer-events-none flex items-center justify-center transition-opacity duration-200',
        label ? 'opacity-100' : 'opacity-0',
      ].join(' ')}
      aria-live="polite"
    >
      <span className="rounded-full border border-jarvis-border bg-jarvis-surface/70 px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-jarvis-muted">
        {label ?? '\u00A0'}
      </span>
    </div>
  )
}
