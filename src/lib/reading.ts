import type { Typography } from './server/db/schema.ts';

export const FONT_STACKS = {
	serif: "'Source Serif 4', Georgia, 'Times New Roman', serif",
	sans: 'Inter, system-ui, -apple-system, sans-serif'
} as const;

/** Narrow/Normal/Wide map to these column widths; Normal is the ticket's 62ch default. */
export const WIDTH_CH = { narrow: 52, normal: 62, wide: 78 } as const;

/** Tight/Normal/Loose; Normal is the ticket's 1.85 default. */
export const LINE_HEIGHTS = { tight: 1.55, normal: 1.85, loose: 2.05 } as const;

/** Inline custom properties that drive the article stylesheet. */
export function readingStyle(typography: Typography): string {
	return [
		`--read-font: ${FONT_STACKS[typography.font]}`,
		`--read-size: ${typography.size}px`,
		`--read-width: ${WIDTH_CH[typography.width]}ch`,
		`--read-lh: ${LINE_HEIGHTS[typography.lineHeight]}`
	].join('; ');
}
