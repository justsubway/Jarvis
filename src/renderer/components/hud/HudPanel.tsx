import type { PropsWithChildren } from 'react'

interface HudPanelProps {
  label: string
  align?: 'left' | 'right'
  className?: string
}

/**
 * Side-panel chrome shared by every HUD data card. Renders a faintly glowing
 * cyan border with notched corners and a small uppercase label badge in
 * the top-left.
 *
 * The notched corners are pure CSS via `clip-path`. Two extra absolutely
 * positioned `<span>`s draw the bright corner accents that give the HUD its
 * "diagnostic readout" feel.
 */
export function HudPanel(
  props: PropsWithChildren<HudPanelProps>,
): JSX.Element {
  const { label, align = 'left', children, className = '' } = props
  const labelPosClass = align === 'left' ? 'left-3' : 'right-3'
  return (
    <div className={['relative pt-2', className].join(' ')}>
      <span
        className={[
          'pointer-events-none absolute top-0 z-10 inline-block -translate-y-1/2 bg-jarvis-bg/95 px-2 font-mono text-[9px] uppercase leading-none tracking-[0.25em] text-jarvis-accent/90',
          labelPosClass,
        ].join(' ')}
      >
        {label}
      </span>
      <div
        className="relative rounded-md border border-jarvis-accent/30 bg-jarvis-bg/40 px-3 pb-2 pt-3 text-xs text-jarvis-text/85 shadow-[0_0_20px_-12px_rgba(56,189,248,0.5)] backdrop-blur-sm"
        style={{
          clipPath:
            'polygon(8px 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%, 0 8px)',
        }}
      >
        {children}
      </div>
    </div>
  )
}
