import type { SourceGrid } from '../catalog-source';

/** Чтение листов-источников (только чтение). */
export abstract class CatalogSourcePort {
    abstract readPrograms(): Promise<SourceGrid>;
    abstract readCourses(): Promise<SourceGrid>;
    abstract readQualificationProjects(): Promise<SourceGrid>;
}
