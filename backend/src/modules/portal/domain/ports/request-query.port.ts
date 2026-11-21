import type { RequestStatus } from '../request-status-policy';
import type { FrequencyPeriod } from '../frequency';
import type { Page, PageRequest } from './page';

/** Вложение заявки; статус берётся из файла (удалённый файл остаётся в списке). */
export interface RequestAttachmentView {
    fileId: string;
    name: string;
    mediaType: string;
    kind: 'document' | 'image';
    sizeBytes: number;
    status: 'active' | 'deleted';
}

/** Read-модель заявки: читается через JOIN, статус для автора выводится политикой. */
export interface RequestView {
    id: string;
    authorId: string;
    authorLogin: string;
    /** Фамилия, имя, отчество автора; без ФИО (или без профиля) равно логину. */
    authorFullName: string;
    title: string;
    /** Описание текущего процесса (у старых заявок прежнее описание). */
    currentProcess: string;
    /** Поля анкеты v2: null у заявок, поданных до расширения анкеты. */
    desiredOutcome: string | null;
    dataSources: string | null;
    companyBenefit: string | null;
    priorUsage: { used: boolean; details: string | null } | null;
    /** В порядке position; у заявки без вложений пустой массив. */
    attachments: RequestAttachmentView[];
    frequency: { count: number; period: FrequencyPeriod };
    minutesPerRun: number;
    peopleCount: number;
    status: RequestStatus;
    /** Взявший в работу; ФИО по правилам employee-directory, без ФИО — логин. */
    reviewer: { id: string; login: string; fullName: string } | null;
    takenAt: Date | null;
    /** Оценка в часах; null у не принятых и у принятых до появления оценки. */
    effortHours: number | null;
    rejectReason: string | null;
    skill: { id: string; name: string; description: string } | null;
    createdAt: Date;
}

/** Заявка, привязанная к навыку: для панели навыка у роли developer. */
export interface LinkedRequestView {
    id: string;
    title: string;
    /** ФИО по правилам employee-directory; без ФИО равно логину. */
    author: { id: string; login: string; fullName: string };
    createdAt: Date;
}

export abstract class RequestQuery {
    /** Только свои заявки, новые первыми. */
    abstract listByAuthor(authorId: string, page: PageRequest): Promise<Page<RequestView>>;
    /** Очередь: `new` и `under_review`, старые первыми, с общим числом. */
    abstract listPending(page: PageRequest): Promise<Page<RequestView>>;
    abstract findView(id: string): Promise<RequestView | null>;
    /** Принятые заявки, привязанные к навыку, новые первыми, без пагинации. */
    abstract listLinkedToSkill(skillId: string): Promise<LinkedRequestView[]>;
}
