import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ArgumentsHost } from '@nestjs/common';
import type { HttpAdapterHost } from '@nestjs/core';
import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it } from 'vitest';
import type { BaseError } from '../../../../shared/errors';
import { HttpExceptionFilter } from '../../../../shared/http/http-exception.filter';
import type { CommentView } from '../../application/comment-view';
import type { RequestView } from '../../application/request-view';
import {
    RequestAttachmentGoneError,
    RequestAttachmentInUseError,
    RequestAttachmentKindNotAllowedError,
    RequestAttachmentNotFoundError,
} from '../../domain/errors';
import { registerPortalErrorStatuses } from '../portal-error-status';
import { CommentListResponse } from './comments.responses';
import { acceptRequestSchema } from './requests.schemas';
import { AttachmentLinkResponse, RequestResponse } from './requests.responses';

// Контракт фронт—бэк: общие фикстуры лежат в портале. Ответы фикстуры должны совпадать
// с реальным RequestResponse (UPDATE_CONTRACT=1 перезаписывает их), портал разбирает их своими Zod-схемами.
const CONTRACT_DIR = resolve(process.cwd(), '../portal/src/test/contract');
const RESPONSES_FILE = resolve(CONTRACT_DIR, 'request-responses.json');
const COMMENTS_FILE = resolve(CONTRACT_DIR, 'comment-responses.json');
const LINK_FILE = resolve(CONTRACT_DIR, 'request-attachment-link-response.json');
const BODIES_FILE = resolve(CONTRACT_DIR, 'accept-bodies.json');
const ATTACHMENT_ERRORS_FILE = resolve(CONTRACT_DIR, 'request-attachment-error-responses.json');

const AUTHOR = { id: 'a1', login: 'anna', fullName: 'Иванова Анна' };
const REVIEWER = { id: 'd1', login: 'petrov', fullName: 'Петров Пётр' };
const TAKEN_AT = new Date('2026-11-07T09:00:00.000Z');

function view(overrides: Partial<RequestView>): RequestView {
    return {
        id: 'r1',
        authorId: AUTHOR.id,
        authorLogin: AUTHOR.login,
        authorFullName: AUTHOR.fullName,
        title: 'Сверка актов',
        currentProcess: 'Описание',
        desiredOutcome: null,
        dataSources: null,
        companyBenefit: null,
        priorUsage: null,
        attachments: [],
        frequency: { count: 1, period: 'day' },
        minutesPerRun: 10,
        peopleCount: 1,
        status: { code: 'new', label: 'Новая' },
        reviewer: null,
        takenAt: null,
        effortHours: null,
        rejectReason: null,
        skill: null,
        createdAt: new Date('2026-11-06T10:00:00.000Z'),
        ...overrides,
    };
}

const skill = { id: 's1', name: 'Навык', description: '' };

const views: [string, RequestView][] = [
    ['new', view({})],
    [
        'under_review',
        view({
            status: { code: 'under_review', label: 'На рассмотрении' },
            reviewer: REVIEWER,
            takenAt: TAKEN_AT,
        }),
    ],
    [
        'rejected',
        view({
            status: { code: 'rejected', label: 'Отклонена' },
            reviewer: REVIEWER,
            takenAt: TAKEN_AT,
            rejectReason: 'Уже есть',
        }),
    ],
    ...(['planned', 'in_dev', 'testing', 'launched', 'rework'] as const).map(
        (code): [string, RequestView] => [
            code,
            view({
                status: { code, label: code },
                reviewer: REVIEWER,
                takenAt: TAKEN_AT,
                effortHours: 16,
                skill,
            }),
        ],
    ),
    [
        'v2 with prior usage and three attachments',
        view({
            desiredOutcome: 'Акты сверяются автоматически',
            dataSources: 'Выгрузка из 1С',
            companyBenefit: 'Экономия 20 часов в месяц',
            priorUsage: { used: true, details: 'Пробовали макросы в Excel' },
            attachments: [
                {
                    fileId: 'f1',
                    name: 'акты.xlsx',
                    mediaType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                    kind: 'document',
                    sizeBytes: 20480,
                    status: 'active',
                },
                {
                    fileId: 'f2',
                    name: 'схема.png',
                    mediaType: 'image/png',
                    kind: 'image',
                    sizeBytes: 3072,
                    status: 'active',
                },
                {
                    fileId: 'f3',
                    name: 'регламент.pdf',
                    mediaType: 'application/pdf',
                    kind: 'document',
                    sizeBytes: 102400,
                    status: 'deleted',
                },
            ],
        }),
    ],
    [
        'v2 without prior usage and attachments',
        view({
            desiredOutcome: 'Отчёт по расписанию',
            dataSources: 'CRM',
            companyBenefit: 'Меньше ошибок',
            priorUsage: { used: false, details: null },
        }),
    ],
    [
        'accepted before estimates existed',
        view({
            status: { code: 'planned', label: 'Запланировано' },
            reviewer: REVIEWER,
            takenAt: TAKEN_AT,
            effortHours: null,
            skill,
        }),
    ],
];

describe('RequestResponse contract fixture', () => {
    const actual = views.map(([name, requestView]) => ({
        name,
        response: JSON.parse(JSON.stringify(new RequestResponse(requestView))) as unknown,
    }));

    if (process.env.UPDATE_CONTRACT === '1') {
        writeFileSync(RESPONSES_FILE, `${JSON.stringify(actual, null, 2)}\n`);
    }

    it('portal fixture equals the real backend response for every status', () => {
        expect(existsSync(RESPONSES_FILE)).toBe(true);
        expect(JSON.parse(readFileSync(RESPONSES_FILE, 'utf8'))).toEqual(actual);
    });

    it('old request has null v2 fields and no attachments; v2 attachments keep kind and status', () => {
        const byName = new Map(actual.map((item) => [item.name, item.response as RequestResponse]));
        const old = byName.get('new');
        expect(old).toMatchObject({
            desiredOutcome: null,
            dataSources: null,
            companyBenefit: null,
            priorUsage: null,
            attachments: [],
        });
        expect(old).not.toHaveProperty('description');
        const v2 = byName.get('v2 with prior usage and three attachments');
        expect(v2?.attachments.map((a) => [a.kind, a.mediaType, a.status])).toEqual([
            ['document', expect.any(String), 'active'],
            ['image', 'image/png', 'active'],
            ['document', 'application/pdf', 'deleted'],
        ]);
    });

    it('covers every request status code', () => {
        const codes = actual.map((item) => (item.response as RequestResponse).status.code);
        expect(new Set(codes)).toEqual(
            new Set([
                'new',
                'under_review',
                'rejected',
                'planned',
                'in_dev',
                'testing',
                'launched',
                'rework',
            ]),
        );
    });
});

describe('AttachmentLinkResponse contract fixture', () => {
    const actual = JSON.parse(
        JSON.stringify(
            new AttachmentLinkResponse({
                url: 'https://api.example.com/files/f1/content?token=abc',
                expiresAt: new Date('2026-11-06T10:05:00.000Z'),
            }),
        ),
    ) as unknown;

    if (process.env.UPDATE_CONTRACT === '1') {
        writeFileSync(LINK_FILE, `${JSON.stringify(actual, null, 2)}\n`);
    }

    it('portal fixture equals the real backend response', () => {
        expect(existsSync(LINK_FILE)).toBe(true);
        expect(JSON.parse(readFileSync(LINK_FILE, 'utf8'))).toEqual(actual);
        expect(actual).toEqual({
            url: 'https://api.example.com/files/f1/content?token=abc',
            expiresAt: '2026-11-06T10:05:00.000Z',
        });
    });
});

/** Тело ошибки так, как его отдаёт настоящий HttpExceptionFilter. */
function errorBody(error: BaseError): unknown {
    let body: unknown;
    const adapterHost = {
        httpAdapter: {
            reply: (_response: unknown, payload: unknown) => {
                body = payload;
            },
            setHeader: () => undefined,
        },
    } as unknown as HttpAdapterHost;
    const logger = { setContext: () => undefined, debug: () => undefined } as unknown as PinoLogger;
    const host = {
        switchToHttp: () => ({ getResponse: () => ({}) }),
    } as unknown as ArgumentsHost;
    new HttpExceptionFilter(adapterHost, logger).catch(error, host);
    return JSON.parse(JSON.stringify(body)) as unknown;
}

describe('attachment error contract fixture', () => {
    registerPortalErrorStatuses();
    const FILE_ID = '7f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f';
    const actual = (
        [
            ['not found', new RequestAttachmentNotFoundError(FILE_ID)],
            ['gone', new RequestAttachmentGoneError(FILE_ID)],
            ['kind not allowed', new RequestAttachmentKindNotAllowedError(FILE_ID)],
            ['in use', new RequestAttachmentInUseError(FILE_ID)],
        ] as const
    ).map(([name, error]) => ({ name, response: errorBody(error) }));

    if (process.env.UPDATE_CONTRACT === '1') {
        writeFileSync(ATTACHMENT_ERRORS_FILE, `${JSON.stringify(actual, null, 2)}\n`);
    }

    it('portal fixture equals the real error bodies', () => {
        expect(existsSync(ATTACHMENT_ERRORS_FILE)).toBe(true);
        expect(JSON.parse(readFileSync(ATTACHMENT_ERRORS_FILE, 'utf8'))).toEqual(actual);
    });

    it('every attachment error names exactly one file in fileId', () => {
        expect(actual.map((item) => item.response)).toEqual([
            expect.objectContaining({
                statusCode: 404,
                code: 'PORTAL_ATTACHMENT_NOT_FOUND',
                fileId: FILE_ID,
            }),
            expect.objectContaining({
                statusCode: 410,
                code: 'PORTAL_ATTACHMENT_GONE',
                fileId: FILE_ID,
            }),
            expect.objectContaining({
                statusCode: 400,
                code: 'PORTAL_ATTACHMENT_KIND_NOT_ALLOWED',
                fileId: FILE_ID,
            }),
            expect.objectContaining({
                statusCode: 409,
                code: 'PORTAL_ATTACHMENT_IN_USE',
                fileId: FILE_ID,
            }),
        ]);
    });
});

describe('portal accept body passes acceptRequestSchema', () => {
    const bodies = (
        JSON.parse(readFileSync(BODIES_FILE, 'utf8')) as { name: string; body: unknown }[]
    ).map((item): [string, unknown] => [item.name, item.body]);
    const uuid = '7f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f';

    it('has all three variants', () => {
        expect(bodies).toHaveLength(4);
    });

    it.each(bodies)('%s', (_name, body) => {
        expect(acceptRequestSchema.safeParse(body).success).toBe(true);
    });

    it('rejects the old top-level shape', () => {
        expect(acceptRequestSchema.safeParse({ skillId: uuid }).success).toBe(false);
    });
});

describe('CommentListResponse contract fixture', () => {
    const base: CommentView = {
        id: 'c1',
        authorId: AUTHOR.id,
        body: 'Нужны выгрузки',
        author: AUTHOR,
        authorRole: 'request_author',
        createdAt: new Date('2026-11-06T10:00:00.000Z'),
        editedAt: null,
        canEdit: true,
    };
    const comments: CommentView[] = [
        base,
        {
            ...base,
            id: 'c2',
            authorId: REVIEWER.id,
            body: 'Уточню\nу коллег',
            author: REVIEWER,
            authorRole: 'developer',
            createdAt: new Date('2026-11-06T10:03:00.000Z'),
            editedAt: new Date('2026-11-06T10:05:00.000Z'),
            canEdit: false,
        },
    ];
    const actual = JSON.parse(JSON.stringify(new CommentListResponse(comments))) as unknown;

    if (process.env.UPDATE_CONTRACT === '1') {
        writeFileSync(COMMENTS_FILE, `${JSON.stringify(actual, null, 2)}\n`);
    }

    it('portal fixture equals the real backend response', () => {
        expect(existsSync(COMMENTS_FILE)).toBe(true);
        expect(JSON.parse(readFileSync(COMMENTS_FILE, 'utf8'))).toEqual(actual);
    });

    it('has the documented shape with ISO dates and both roles', () => {
        const { items } = actual as { items: Record<string, unknown>[] };
        expect(Object.keys(items[0] ?? {}).sort()).toEqual(
            ['author', 'authorRole', 'body', 'canEdit', 'createdAt', 'editedAt', 'id'].sort(),
        );
        expect(items.map((item) => item.authorRole)).toEqual(['request_author', 'developer']);
        expect(items.map((item) => item.editedAt)).toEqual([null, '2026-11-06T10:05:00.000Z']);
        expect(items[0]?.createdAt).toBe('2026-11-06T10:00:00.000Z');
    });
});
