/** Выбор страниц для визуальной оценки при превышении лимита. */
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- статический доменный сервис
export class PageSelection {
    /** Приоритет: последняя, изменённые, затем первые страницы; результат по возрастанию, без повторов. */
    static pick(total: number, changed: readonly number[], limit: number): number[] {
        if (total <= 0 || limit <= 0) return [];
        const chosen = new Set<number>();
        const add = (page: number): void => {
            if (chosen.size < limit && page >= 1 && page <= total) chosen.add(page);
        };
        add(total);
        [...new Set(changed)].sort((a, b) => a - b).forEach(add);
        for (let p = 1; p <= total && chosen.size < limit; p++) add(p);
        return [...chosen].sort((a, b) => a - b);
    }

    /** Номера (с 1) страниц, текст которых отличается от прошлой проверки; без прошлой проверки — все. */
    static changed(current: readonly string[], previous: readonly string[] | null): number[] {
        const out: number[] = [];
        current.forEach((text, i) => {
            if (previous?.[i] !== text) out.push(i + 1);
        });
        return out;
    }
}
