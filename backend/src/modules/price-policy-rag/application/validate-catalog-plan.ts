import type { CatalogPlan, CatalogWarning } from '../domain/catalog-plan';
import type { CatalogDictionaries } from '../domain/catalog-dictionaries';
import type { CatalogValidationError } from '../domain/errors';

export interface CatalogValidationResult {
    readonly errors: CatalogValidationError[];
    readonly warnings: CatalogWarning[];
}

/** Верхняя граница NUMERIC(12,2). */
const MAX_AMOUNT = 9_999_999_999.99;

function isBlank(value: string | null): boolean {
    return value === null || value.trim() === '';
}

function isAmountValid(amount: number): boolean {
    return Number.isFinite(amount) && amount >= 0 && amount <= MAX_AMOUNT;
}

/** Ключ уникальности: NULL равен NULL (UNIQUE NULLS NOT DISTINCT). */
function keyOf(...parts: readonly (string | null)[]): string {
    return JSON.stringify(parts);
}

/**
 * Проверка плана до записи (D8). Блокирующие ошибки собираются все сразу, с ID строк
 * источника (ПРГ-/КРС-); предупреждения берутся из плана как есть.
 */
export function validateCatalogPlan(
    plan: CatalogPlan,
    dictionaries: CatalogDictionaries,
): CatalogValidationResult {
    const errors: CatalogValidationError[] = [];
    const add = (rule: string, message: string, sourceIds: readonly string[] = []): void => {
        errors.push({ rule, message, sourceIds });
    };

    const programById = new Map(plan.programs.map((program) => [program.id, program]));
    const courseById = new Map(plan.courses.map((course) => [course.id, course]));
    const programOfferById = new Map(plan.programOffers.map((offer) => [offer.id, offer]));
    const courseOfferById = new Map(plan.courseOffers.map((offer) => [offer.id, offer]));

    const programIds = (programId: string): readonly string[] => {
        const program = programById.get(programId);
        return program ? [program.sourceId] : [];
    };
    const courseIds = (courseId: string): readonly string[] =>
        courseById.get(courseId)?.sourceIds ?? [];
    const programOfferIds = (offerId: string): readonly string[] => {
        const offer = programOfferById.get(offerId);
        return offer ? programIds(offer.programId) : [];
    };
    const courseOfferIds = (offerId: string): readonly string[] => {
        const offer = courseOfferById.get(offerId);
        return offer ? courseIds(offer.courseId) : [];
    };

    // обязательные поля
    plan.organisations.forEach((organisation, index) => {
        if (isBlank(organisation.name)) {
            add('empty-name', `organisation.name пусто (запись ${String(index + 1)})`);
        }
    });
    plan.qualificationProjects.forEach((project, index) => {
        if (isBlank(project.name)) {
            add('empty-name', `qualification_project.name пусто (запись ${String(index + 1)})`);
        }
    });
    for (const course of plan.courses) {
        if (isBlank(course.name)) add('empty-name', 'courses.name пусто', course.sourceIds);
    }

    // суммы
    for (const project of plan.qualificationProjects) {
        if (project.price !== null && !isAmountValid(project.price)) {
            add(
                'amount-range',
                `qualification_project «${project.name}»: сумма ${String(project.price)} вне [0; ${String(MAX_AMOUNT)}]`,
            );
        }
    }
    for (const price of plan.offerPrices) {
        if (!isAmountValid(price.amount)) {
            add(
                'amount-range',
                `offer_prices: сумма ${String(price.amount)} вне [0; ${String(MAX_AMOUNT)}]`,
                programOfferIds(price.offerId),
            );
        }
    }
    for (const price of plan.coursePrices) {
        if (!isAmountValid(price.amount)) {
            add(
                'amount-range',
                `course_prices: сумма ${String(price.amount)} вне [0; ${String(MAX_AMOUNT)}]`,
                courseOfferIds(price.courseOfferId),
            );
        }
    }

    // часы
    for (const offer of plan.courseOffers) {
        if (offer.hours !== null && !(Number.isInteger(offer.hours) && offer.hours > 0)) {
            add(
                'hours',
                `course_offers.hours: ${String(offer.hours)} не целое положительное`,
                courseIds(offer.courseId),
            );
        }
    }

    // уникальности
    const seen = new Set<string>();
    const duplicate = (
        scope: string,
        key: string,
        rule: string,
        message: string,
        sourceIds: readonly string[] = [],
    ): void => {
        const full = `${scope}${key}`;
        if (seen.has(full)) add(rule, message, sourceIds);
        else seen.add(full);
    };
    for (const organisation of plan.organisations) {
        duplicate(
            'organisation',
            keyOf(organisation.name),
            'duplicate-organisation',
            `дубль organisation.name «${organisation.name}»`,
        );
    }
    for (const project of plan.qualificationProjects) {
        duplicate(
            'qualification_project',
            keyOf(project.faculty, project.name),
            'duplicate-qualification-project',
            `дубль qualification_project (${project.faculty ?? 'без факультета'}, ${project.name})`,
        );
    }
    for (const offer of plan.programOffers) {
        duplicate(
            'program_offers',
            keyOf(offer.programId, offer.studyFormatCode, offer.admissionBaseCode),
            'duplicate-program-offer',
            `дубль program_offers (${offer.studyFormatCode}, ${offer.admissionBaseCode ?? 'без базы'})`,
            programIds(offer.programId),
        );
    }
    for (const price of plan.offerPrices) {
        duplicate(
            'offer_prices',
            keyOf(price.offerId, price.period, price.kind),
            'duplicate-offer-price',
            `дубль offer_prices (${price.period}, ${price.kind})`,
            programOfferIds(price.offerId),
        );
    }
    for (const offer of plan.courseOffers) {
        duplicate(
            'course_offers',
            keyOf(offer.courseId, offer.tariff, offer.studyFormatCode),
            'duplicate-course-offer',
            `дубль course_offers (тариф ${offer.tariff}, форма ${offer.studyFormatCode ?? 'не указана'})`,
            offer.duplicateSourceIds ?? courseIds(offer.courseId),
        );
    }
    for (const price of plan.coursePrices) {
        duplicate(
            'course_prices',
            keyOf(price.courseOfferId, price.kind),
            'duplicate-course-price',
            `дубль course_prices (${price.kind})`,
            courseOfferIds(price.courseOfferId),
        );
    }

    // ID источника: у каждой программы и курса есть, уникален среди программ и среди курсов
    const seenSourceIds = new Set<string>();
    const checkSourceId = (scope: string, sourceId: string | undefined, label: string): void => {
        if (sourceId === undefined || isBlank(sourceId)) {
            add('missing-source-id', `${label}: нет ID источника`);
            return;
        }
        const key = `${scope}|${sourceId}`;
        if (seenSourceIds.has(key)) {
            add('duplicate-source-id', `дубль source_id ${scope} «${sourceId}»`, [sourceId]);
        } else {
            seenSourceIds.add(key);
        }
    };
    for (const program of plan.programs) {
        checkSourceId(
            'программы',
            program.sourceId,
            `programs «${program.direction ?? program.id}»`,
        );
    }
    for (const course of plan.courses) {
        checkSourceId('курса', course.sourceIds[0], `courses «${course.name}»`);
    }

    // коды справочников
    const codes = dictionaries.codes;
    const checkCode = (
        dictionary: string,
        allowed: readonly string[],
        code: string | null,
        sourceIds: readonly string[],
    ): void => {
        if (code !== null && !allowed.includes(code)) {
            add(
                'unknown-dictionary-code',
                `код «${code}» не найден в справочнике ${dictionary}`,
                sourceIds,
            );
        }
    };
    for (const program of plan.programs) {
        checkCode('program_levels', codes.programLevels, program.levelCode, [program.sourceId]);
    }
    for (const offer of plan.programOffers) {
        const sourceIds = programIds(offer.programId);
        checkCode('study_formats', codes.studyFormats, offer.studyFormatCode, sourceIds);
        checkCode('admission_bases', codes.admissionBases, offer.admissionBaseCode, sourceIds);
    }
    for (const course of plan.courses) {
        checkCode('course_kinds', codes.courseKinds, course.kindCode, course.sourceIds);
    }
    for (const offer of plan.courseOffers) {
        checkCode(
            'study_formats',
            codes.studyFormats,
            offer.studyFormatCode,
            courseIds(offer.courseId),
        );
    }

    // пустой summary
    for (const document of plan.searchDocuments) {
        if (document.summary.trim() === '') {
            const sourceIds =
                document.ownerType === 'program'
                    ? programIds(document.ownerId)
                    : courseIds(document.ownerId);
            add(
                'empty-summary',
                `пустой summary у ${document.ownerType} ${document.ownerId}`,
                sourceIds,
            );
        }
    }

    return { errors, warnings: [...plan.warnings] };
}
