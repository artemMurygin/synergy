export interface EmployeeMistakeProps {
    metricId: string;
    title: string;
    count: number;
    text: string | null;
}

/** Типичная ошибка сотрудника за вчера: критерий, частота и формулировка (если есть). */
export class EmployeeMistake {
    private constructor(
        readonly metricId: string,
        readonly title: string,
        readonly count: number,
        readonly text: string | null,
    ) {
        Object.freeze(this);
    }

    static create(props: EmployeeMistakeProps): EmployeeMistake {
        if (!Number.isInteger(props.count) || props.count < 1) {
            throw new Error('Частота ошибки должна быть целым числом не меньше 1');
        }
        return new EmployeeMistake(props.metricId, props.title, props.count, props.text);
    }

    /** Что выводится в сообщении: формулировка LLM или название критерия. */
    get displayText(): string {
        return this.text ?? this.title;
    }
}
