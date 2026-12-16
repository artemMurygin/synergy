/** Отдел, по которому формируется личный отчёт. */
export class ReportDepartment {
    private constructor(
        readonly id: string,
        readonly name: string,
    ) {
        Object.freeze(this);
    }

    static create(id: string, name: string): ReportDepartment {
        const trimmedName = name.trim();
        if (id.length === 0) throw new Error('Идентификатор отдела не может быть пустым');
        if (trimmedName.length === 0) throw new Error('Название отдела не может быть пустым');
        return new ReportDepartment(id, trimmedName);
    }
}
