export interface FilterEchoProps {
    employees?: readonly string[];
    departments?: readonly string[];
    metrics?: readonly string[];
    tags?: { anyOf?: readonly string[]; allOf?: readonly string[]; noneOf?: readonly string[] };
    /** Прочие значения условий (поля подключения, типы звонков и т.п.), уже в читаемом виде. */
    values?: readonly string[];
    period?: { from?: string; to?: string; by?: 'created' | 'completed' | 'scored' };
}

const hasItems = (list: readonly string[] | undefined): list is readonly string[] =>
    list !== undefined && list.length > 0;

const hasPeriod = (
    period: FilterEchoProps['period'],
): period is NonNullable<FilterEchoProps['period']> =>
    period !== undefined && (period.from !== undefined || period.to !== undefined);

const PERIOD_BY_LABEL = { created: 'создан', completed: 'завершён', scored: 'оценён' } as const;

/** Читаемое описание применённого фильтра (разрешённые имена) для ответа модели. */
export class FilterEcho {
    private constructor(private readonly props: FilterEchoProps) {
        Object.freeze(this);
    }

    static create(props: FilterEchoProps): FilterEcho {
        return new FilterEcho(props);
    }

    private parts(): [string, string][] {
        const { employees, departments, metrics, tags, values, period } = this.props;
        const out: [string, string][] = [];
        const add = (label: string, list: readonly string[] | undefined): void => {
            if (hasItems(list)) out.push([label, list.join(', ')]);
        };
        add('сотрудники', employees);
        add('отделы', departments);
        add('метрики', metrics);
        add('теги (любой из)', tags?.anyOf);
        add('теги (все)', tags?.allOf);
        add('теги (исключая)', tags?.noneOf);
        add('значения', values);
        if (hasPeriod(period)) {
            const by = PERIOD_BY_LABEL[period.by ?? 'created'];
            out.push([`период (${by})`, `${period.from ?? '…'} — ${period.to ?? '…'}`]);
        }
        return out;
    }

    describe(): string {
        const parts = this.parts();
        if (parts.length === 0) return 'все звонки';
        return parts.map(([label, value]) => `${label}: ${value}`).join('; ');
    }

    /** Только заполненные части фильтра. */
    toJSON(): Record<string, unknown> {
        const { employees, departments, metrics, tags, values, period } = this.props;
        const out: Record<string, unknown> = {};
        if (hasItems(employees)) out.employees = [...employees];
        if (hasItems(departments)) out.departments = [...departments];
        if (hasItems(metrics)) out.metrics = [...metrics];
        const t: Record<string, string[]> = {};
        if (hasItems(tags?.anyOf)) t.anyOf = [...tags.anyOf];
        if (hasItems(tags?.allOf)) t.allOf = [...tags.allOf];
        if (hasItems(tags?.noneOf)) t.noneOf = [...tags.noneOf];
        if (Object.keys(t).length > 0) out.tags = t;
        if (hasItems(values)) out.values = [...values];
        if (hasPeriod(period)) out.period = { ...period };
        return out;
    }
}
