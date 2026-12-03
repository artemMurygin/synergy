/** Сколько программ и курсов затронет правка сущности (D13). */
export interface EditImpact {
    readonly programs: number;
    readonly courses: number;
}
