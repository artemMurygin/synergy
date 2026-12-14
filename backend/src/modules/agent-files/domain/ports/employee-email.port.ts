/** Рабочая почта сотрудника для выдачи доступа к Google-файлу. */
export abstract class EmployeeEmailPort {
    /** `null` — сотрудник или почта неизвестны. */
    abstract findEmail(userId: string): Promise<string | null>;
}
