import type { CatalogDictionaries } from '../../../price-policy-rag/domain/catalog-dictionaries';
import { catalogDictionariesFromSeed } from '../../../price-policy-rag/domain/catalog-dictionaries';
import {
    emptyInfoSections,
    type CatalogRecord,
    type CourseFields,
    type ProgramFields,
} from '../../domain/catalog-record';
import { unmarkedEntity } from '../../domain/entity-mark';
import { RecordVersion } from '../../domain/record-version';

export const DICTIONARIES: CatalogDictionaries = catalogDictionariesFromSeed();

export const PROGRAM_FIELDS: ProgramFields = {
    specialization: 'Клиническая психология',
    direction: 'Психология',
    profile: null,
    faculty: null,
    directionCode: null,
    level: null,
    governmentSupport: false,
    organisationId: null,
    qualificationDiploma: null,
    presentation: null,
    curriculum: null,
    notes: null,
};

export const COURSE_FIELDS: CourseFields = {
    name: 'Бухгалтерский учёт',
    direction: null,
    courseKind: null,
    organisationId: null,
    document: null,
    presentation: null,
    curriculum: null,
    notes: null,
};

export function createProgramRecord(over: Partial<CatalogRecord> = {}): CatalogRecord {
    return {
        ownerType: 'program',
        ownerId: 'uuid-program',
        sourceId: 'ПРГ-0001',
        version: RecordVersion.of(1),
        fields: PROGRAM_FIELDS,
        info: null,
        offers: [],
        exams: [],
        qualificationProjectId: null,
        mark: unmarkedEntity('program', 'ПРГ-0001'),
        ...over,
    };
}

export function createCourseRecord(over: Partial<CatalogRecord> = {}): CatalogRecord {
    return {
        ownerType: 'course',
        ownerId: 'uuid-course',
        sourceId: 'КРС-0001',
        version: RecordVersion.of(1),
        fields: COURSE_FIELDS,
        info: null,
        offers: [],
        exams: [],
        qualificationProjectId: null,
        mark: unmarkedEntity('course', 'КРС-0001'),
        ...over,
    };
}

export { emptyInfoSections };
