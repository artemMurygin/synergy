export interface PhrasingInputItem {
    criterionId: string;
    title: string;
    count: number;
    totalCalls: number;
    reasons: readonly string[];
}

export interface PhrasingOutputItem {
    criterionId: string;
    text: string;
}

export interface AcceptedPhrasing {
    /** criterionId -> принятая формулировка (после trim). */
    texts: Map<string, string>;
    rejected: PhrasingOutputItem[];
}

/**
 * Принимает ответ LLM только для критериев из входа: непустой после trim текст
 * не длиннее maxChars. Дубликат критерия: первый принятый остаётся, остальные отклоняются.
 */
export const acceptPhrasing = (
    input: { items: readonly PhrasingInputItem[] },
    output: { items: readonly PhrasingOutputItem[] },
    maxChars: number,
): AcceptedPhrasing => {
    const known = new Set(input.items.map((i) => i.criterionId));
    const texts = new Map<string, string>();
    const rejected: PhrasingOutputItem[] = [];
    for (const item of output.items) {
        const text = item.text.trim();
        if (
            !known.has(item.criterionId) ||
            texts.has(item.criterionId) ||
            text.length === 0 ||
            text.length > maxChars
        ) {
            rejected.push(item);
            continue;
        }
        texts.set(item.criterionId, text);
    }
    return { texts, rejected };
};
