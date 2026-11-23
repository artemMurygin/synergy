/**
 * Синтетические ответы API VocalAI для тестов адаптера. Структура повторяет реальные ответы
 * (design.md → Context), значения выдуманы: без ФИО, телефонов, email, ссылок CRM и текстов
 * реальных звонков.
 */

export const FIXTURE_PROJECT_ID = '515';
export const FIXTURE_CALL_ID = 1230025;

type Json = Record<string, unknown>;

/** Элемент списка `POST /api/calls/project/{id}`. */
export function callListItemFixture(overrides: Json = {}): Json {
    return {
        id: FIXTURE_CALL_ID,
        managerId: 'manager-001@example.test',
        manager: 'Менеджер Тестовый',
        client: 'Клиент Тестовый',
        callType: 'incoming',
        spaceId: 105,
        connectionTitle: 'Тестовое подключение',
        createdAt: '2026-11-01T10:00:00.000Z',
        callCompletedAt: '2026-11-01T10:05:00.000Z',
        scoredAt: '2026-11-01T10:10:00.000Z',
        rescoredAt: null,
        mark: '0F0E0D0C-0000-4000-8000-000000000004',
        totalScore: { score: 8, maxScore: 10, color: 'green' },
        fileInfo: {
            id: 9001,
            name: 'call-test.mp3',
            extension: 'mp3',
            size_kb: 512,
            duration_seconds: 300,
            is_deleted: false,
            file_url: 'https://files.example.test/should-not-be-stored',
        },
        managerSpeechPart: '54.54%',
        managerSpeechSpeed: '1.61',
        clientSpeechPart: '45.46%',
        clientSpeechSpeed: '1.2',
        emotions: { manager: { positive: 0.7 }, client: { neutral: 0.9 } },
        isTranscription: true,
        isScored: true,
        transcriptionFailedAttempts: 0,
        field1: 'значение 1',
        field2: null,
        field3: null,
        field4: null,
        field5: null,
        field6: 'значение 6',
        fieldAi: 'значение ИИ',
        additionalFields: { custom: 'x' },
        callMetadata: { source: 'synthetic' },
        metricScore: [
            {
                metricId: 42,
                metricGroupId: 7,
                title: 'Приветствие',
                scoreValue: 4,
                maxScore: 5,
                isSumScore: false,
                reason: 'Поздоровался',
                recommendations: null,
                isException: false,
                citations: [5001, 5002],
                editedBy: null,
                editedAt: null,
            },
            {
                metricId: 43,
                metricGroupId: 7,
                title: 'Выявление потребности',
                scoreValue: 2,
                maxScore: 5,
                isSumScore: true,
                reason: null,
                recommendations: 'Задавать больше вопросов',
                isException: false,
                citations: [],
                editedBy: 'editor-001',
                editedAt: '2026-11-01T11:00:00.000Z',
            },
        ],
        tags: [
            {
                id: 554,
                title: 'Тональность',
                values: [{ id: 9101, value: 'вежливо', description: null }],
            },
        ],
        summaries: [{ id: 1542, title: 'Краткое содержание', summary: 'Синтетический итог' }],
        ...overrides,
    };
}

/** `GET /api/call/{id}`: карточка плюс транскрипция и баллы по группам. */
export function callDetailFixture(overrides: Json = {}): Json {
    return {
        ...callListItemFixture(),
        summary: null,
        mistakes: null,
        recommendations: null,
        groups: [
            {
                groupId: 7,
                groupName: 'Этапы разговора',
                scoreSum: 6,
                scoreSumMax: 10,
                color: '#008000',
            },
            {
                groupId: 8,
                groupName: 'Работа с возражениями',
                scoreSum: 1,
                scoreSumMax: 5,
                color: '#FF0000',
            },
        ],
        transcription: [
            {
                id: 5001,
                speakerName: 'Менеджер',
                speakerRole: 'manager',
                startTime: 0,
                endTime: 5,
                text: 'Синтетическая реплика менеджера',
            },
            {
                id: 5002,
                speakerName: 'Клиент',
                speakerRole: 'client',
                startTime: 5,
                endTime: 9,
                text: 'Синтетическая реплика клиента',
            },
        ],
        ...overrides,
    };
}

/** `GET /api/user/me`. */
export function userMeFixture(): Json {
    return {
        id: 1,
        email: 'user@example.test',
        userInfo: { firstName: 'Тест', lastName: 'Тестов' },
        campaigns: [
            { id: 105, title: 'Тестовая кампания' },
            { id: 106, title: 'Вторая кампания' },
        ],
    };
}

/** `GET /api/spaces/{campaignId}`. */
export function spacesFixture(): Json[] {
    return [
        {
            id: 11,
            title: 'Пространство А',
            description: 'Описание А',
            createdAt: '2026-01-10T00:00:00.000Z',
            isActive: true,
        },
        { id: 12, title: 'Пространство Б', description: null, createdAt: null, isActive: false },
    ];
}

/** `GET /api/projects/{spaceId}`. */
export function projectsFixture(): Json[] {
    return [
        { id: 515, title: 'Проект 515', description: 'Описание', totalCalls: 1000, isActive: true },
        { id: 516, title: 'Проект 516', description: null, totalCalls: 0 },
    ];
}

/** `GET /api/project/{id}/`. */
export function projectInfoFixture(overrides: Json = {}): Json {
    return {
        id: 515,
        title: 'Проект 515',
        description: 'Описание',
        totalCalls: 1000,
        spaceId: 11,
        isChecklistActive: true,
        minMetricScore: 0,
        maxMetricScore: 5,
        isActive: true,
        connectionId: 33,
        connectionTitle: 'Тестовое подключение',
        connectionField1Title: 'Поле 1',
        connectionField2Title: null,
        connectionField3Title: null,
        connectionField4Title: null,
        connectionField5Title: null,
        connectionField6Title: 'Поле 6',
        connectionFieldAiTitle: 'Поле ИИ',
        createdBy: { email: 'author@example.test', userInfo: { firstName: 'Автор' } },
        ...overrides,
    };
}

/** `GET /api/checklist/settings`. */
export function checklistSettingsFixture(overrides: Json = {}): Json {
    return {
        problemCallMode: 'SCORE_BELOW',
        problemCallThreshold: 60,
        problemCallUnit: 'PERCENT',
        updatedBy: { email: 'author@example.test' },
        ...overrides,
    };
}

/** `GET /api/metrics/group/list`. */
export function metricGroupsFixture(): Json[] {
    return [
        { id: 7, name: 'Этапы разговора', color: '#00aa00', isActive: true },
        { id: 8, name: 'Работа с возражениями', color: null, isActive: true },
    ];
}

/** `GET /api/metrics/list`. */
export function metricsFixture(): Json[] {
    return [
        {
            id: 42,
            metricGroupId: 7,
            title: 'Приветствие',
            description: 'Менеджер здоровается',
            examples: 'Добрый день',
            recommendations: null,
            exceptions: null,
            color: null,
            minScore: 0,
            maxScore: 5,
            isSumScore: false,
            isRecommendationsActive: true,
            isActive: true,
            createdAt: '2026-02-01T00:00:00.000Z',
            createdBy: { email: 'author@example.test' },
            scores: [
                { value: 0, description: 'Нет' },
                { value: 5, description: 'Да' },
            ],
        },
        {
            id: 43,
            metricGroupId: null,
            title: 'Выявление потребности',
            minScore: 0,
            maxScore: 5,
            scores: [],
        },
    ];
}

/** `GET /api/tags/list`. */
export function tagsFixture(): Json[] {
    return [
        {
            id: 554,
            title: 'Тональность',
            type: 'select',
            prompt: 'Определи тональность',
            isActive: true,
            isVisibleToManager: false,
            createdAt: '2026-03-01T00:00:00.000Z',
            updatedAt: '2026-03-02T00:00:00.000Z',
            createdBy: { email: 'author@example.test' },
            values: [
                {
                    id: 9101,
                    value: 'вежливо',
                    description: null,
                    color: '#00ff00',
                    position: 1,
                    isActive: true,
                },
                { id: 9102, value: 'грубо', position: 2 },
            ],
        },
    ];
}
