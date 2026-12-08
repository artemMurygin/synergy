export type TrendMark = 'up' | 'stable' | 'down';

const ICONS: Readonly<Record<TrendMark, string>> = { up: '🟢', stable: '⚪', down: '🔴' };

export const TrendMark = {
    /** delta >= +stable -> up; delta <= -stable -> down; иначе stable (десятые процента). */
    fromDelta(deltaTenths: number, stableTenths: number): TrendMark {
        if (deltaTenths >= stableTenths) return 'up';
        if (deltaTenths <= -stableTenths) return 'down';
        return 'stable';
    },
    icon(mark: TrendMark): string {
        return ICONS[mark];
    },
} as const;
