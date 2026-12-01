import { z } from 'zod';
import type { MonitorReportInput } from '../../application/monitor-report-input';
import { InvalidMonitorReportError } from '../../domain/errors';

/** Сколько нарушений попадает в сообщение об ошибке. */
const MAX_LISTED_ISSUES = 5;

const count = z.number().int().min(0);
const nullableString = z.string().nullable();

const page = z.object({ url: z.string().min(1), title: z.string() });

const link = z.object({ text: z.string(), href: z.string() });

const block = z.object({
    key: z.string(),
    kind: z.enum(['changed', 'added', 'removed']),
    title: z.string(),
    heading: z.string(),
    label: z.string(),
    textDiff: z
        .looseObject({
            removed_lines: z.array(z.string()).optional(),
            added_lines: z.array(z.string()).optional(),
        })
        .nullable(),
    lines: count,
    preview: nullableString,
    textLines: z.array(z.string()).nullable(),
    links: z.object({ removed: z.array(link), added: z.array(link) }).nullable(),
    images: z.unknown(),
});

const card = z.object({
    id: z.string(),
    title: z.string(),
    tag: z.string(),
    section: z.string(),
    size: count,
    urls: z.array(page),
    meta: z.array(z.object({ field: z.string(), old: nullableString, new: nullableString })),
    outside: z.unknown(),
    blocks: z.array(block),
});

const added = z.object({
    url: z.string().min(1),
    title: z.string(),
    section: z.string(),
    lastmod: nullableString,
    preview: nullableString,
});

const removed = z.object({
    url: z.string().min(1),
    title: z.string(),
    section: z.string(),
    reason: z.string(),
});

const reliability = z.object({
    notDownloaded: z.array(
        z.object({
            url: z.string(),
            title: z.string(),
            result: nullableString,
            httpStatus: z.number().int().nullable(),
        }),
    ),
    doubtful: z.array(
        z.object({
            url: z.string(),
            title: z.string(),
            reasons: z.array(z.object({ code: z.string(), text: z.string() })),
        }),
    ),
    sharedFiltered: z.object({ appeared: count, disappeared: count, pagesTotal: count }),
    ignoredByRules: count,
});

const shotState = z.union([z.object({ file: z.string() }), z.object({ unavailable: z.string() })]);

/**
 * Тело приёма: форма модели монитора. Лишние поля (`cmsOnly`, `programLists`, `cards[].cms`
 * и прочие) отбрасываются (`strip`); неизвестная версия схемы — нарушение.
 */
export const ingestReportSchema = z.object({
    schemaVersion: z.literal(1),
    model: z.object({
        header: z.object({
            date: z.string(),
            old_date: nullableString,
            pages_checked: count,
            added: count,
            removed: count,
            changed: count,
            cards: count,
        }),
        cards: z.array(card),
        added: z.array(added),
        removed: z.array(removed),
        reliability,
    }),
    descriptions: z.record(
        z.string(),
        z.object({
            summary: z.string(),
            tag: z.string(),
            source: z.enum(['model', 'template']),
        }),
    ),
    screenshots: z.record(
        z.string(),
        z.record(z.string(), z.object({ old: shotState.optional(), new: shotState.optional() })),
    ),
});

/** Разбирает тело приёма; нарушения схемы — `InvalidMonitorReportError` с путями первых полей. */
export function parseIngestReport(body: unknown): MonitorReportInput {
    const result = ingestReportSchema.safeParse(body);
    if (!result.success) {
        const listed = result.error.issues
            .slice(0, MAX_LISTED_ISSUES)
            .map((issue) => {
                const path = issue.path.map(String).join('.');
                return path === '' ? issue.message : `${path}: ${issue.message}`;
            })
            .join('; ');
        throw new InvalidMonitorReportError(listed);
    }
    return result.data;
}
