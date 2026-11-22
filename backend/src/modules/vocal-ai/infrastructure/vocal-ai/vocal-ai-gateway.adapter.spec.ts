import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    VocalAiAuthenticationError,
    VocalAiCallNotFoundError,
    VocalAiRequestError,
} from '../../domain/errors';
import {
    callDetailFixture,
    callListItemFixture,
    checklistSettingsFixture,
    metricGroupsFixture,
    metricsFixture,
    projectInfoFixture,
    projectsFixture,
    spacesFixture,
    tagsFixture,
    userMeFixture,
} from './fixtures/vocal-ai-api.fixtures';
import { CallId } from '../../domain/value-objects/call-id.value-object';
import type { VocalAiCallCardDto } from '../../domain/ports/vocal-ai-gateway.port';
import { SyncWindow } from '../../domain/value-objects/sync-window.value-object';
import type { VocalAiHttpRequest, VocalAiHttpResponse } from './vocal-ai-gateway.adapter';
import { VocalAiGateway } from './vocal-ai-gateway.adapter';

interface MockHttpClient {
    send: ReturnType<typeof vi.fn<(request: VocalAiHttpRequest) => Promise<VocalAiHttpResponse>>>;
}

const BASE_URL = 'https://vocal-ai.example.com';
const CREDENTIALS = { username: 'manager@synergy.ru', password: 'secret' };
const PROJECT_ID = '482';

function jsonResponse(status: number, body: unknown): VocalAiHttpResponse {
    return { status, body };
}

function ssoLoginResponse(accessToken = 'sso-access-token'): VocalAiHttpResponse {
    return jsonResponse(200, {
        access_token: accessToken,
        expires_in: 300,
        refresh_token: 'sso-refresh-token',
        refresh_expires_in: 1800,
        token_type: 'Bearer',
    });
}

function providerLoginResponse(
    accessToken = 'vocal-access-token',
    refreshToken = 'vocal-refresh-token',
): VocalAiHttpResponse {
    return jsonResponse(200, {
        userInfo: { id: 1, email: 'manager@synergy.ru' },
        accessToken,
        refreshToken,
    });
}

function callItem(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return callListItemFixture({ id: 777, ...overrides });
}

function createHttpClient(): MockHttpClient {
    return { send: vi.fn() };
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
    try {
        await promise;
    } catch (error: unknown) {
        return error;
    }
    throw new Error('Expected the promise to reject');
}

function createGateway(
    httpClient: MockHttpClient,
    overrides: Record<string, unknown> = {},
): VocalAiGateway {
    return new VocalAiGateway(httpClient, {
        baseUrl: BASE_URL,
        synergyLogin: CREDENTIALS.username,
        synergyPassword: CREDENTIALS.password,
        maxAttempts: 1,
        backoffMs: 1,
        ...overrides,
    });
}

describe('VocalAiGateway', () => {
    let httpClient: MockHttpClient;
    let gateway: VocalAiGateway;

    beforeEach(() => {
        httpClient = createHttpClient();
        gateway = createGateway(httpClient);
    });

    describe('login', () => {
        it('выполняет двухшаговый логин и сохраняет полученные токены', async () => {
            httpClient.send
                .mockResolvedValueOnce(ssoLoginResponse('sso-token-1'))
                .mockResolvedValueOnce(providerLoginResponse('access-1', 'refresh-1'));

            const session = await gateway.login(CREDENTIALS);

            expect(session).toMatchObject({ accessToken: 'access-1', refreshToken: 'refresh-1' });
            expect(session.expiresAt).toBeInstanceOf(Date);
            expect(httpClient.send).toHaveBeenCalledTimes(2);
            expect(httpClient.send.mock.calls[0][0]).toMatchObject({
                method: 'POST',
                path: '/api/auth/proxy/synergy_login',
                body: { username: CREDENTIALS.username, password: CREDENTIALS.password },
            });
            expect(httpClient.send.mock.calls[1][0]).toMatchObject({
                method: 'POST',
                path: '/api/auth/provider/synergy',
                body: { code: 'sso-token-1' },
            });
        });

        it('пробрасывает ошибку с контекстом и не сохраняет токены при сбое SSO', async () => {
            gateway = createGateway(httpClient, { maxAttempts: 1 });
            httpClient.send.mockResolvedValueOnce(jsonResponse(401, { error: 'invalid_grant' }));

            const error = await rejectionOf(gateway.login(CREDENTIALS));
            expect(error).toBeInstanceOf(VocalAiAuthenticationError);
            if (!(error instanceof VocalAiAuthenticationError)) throw new Error('unreachable');
            expect(error.metadata).toMatchObject({ step: 'sso' });
            expect(httpClient.send).toHaveBeenCalledTimes(1);

            // Последующий логин должен снова выполнять оба шага, т.к. состояние не было сохранено.
            httpClient.send
                .mockResolvedValueOnce(ssoLoginResponse())
                .mockResolvedValueOnce(providerLoginResponse());
            await expect(gateway.login(CREDENTIALS)).resolves.toMatchObject({
                accessToken: 'vocal-access-token',
            });
            expect(httpClient.send).toHaveBeenCalledTimes(3);
        });

        it('пробрасывает ошибку и не сохраняет токены при сбое обмена на токен VocalAI', async () => {
            gateway = createGateway(httpClient, { maxAttempts: 1 });
            httpClient.send
                .mockResolvedValueOnce(ssoLoginResponse())
                .mockResolvedValueOnce(jsonResponse(500, { error: 'server_error' }));

            const error = await rejectionOf(gateway.login(CREDENTIALS));
            expect(error).toBeInstanceOf(VocalAiAuthenticationError);
            if (!(error instanceof VocalAiAuthenticationError)) throw new Error('unreachable');
            expect(error.metadata).toMatchObject({ step: 'provider' });
        });
    });

    describe('повторная авторизация на 401', () => {
        async function primeSession(): Promise<void> {
            httpClient.send
                .mockResolvedValueOnce(ssoLoginResponse())
                .mockResolvedValueOnce(providerLoginResponse('initial-access', 'initial-refresh'));
            await gateway.login(CREDENTIALS);
            httpClient.send.mockClear();
        }

        it('на 401 выполняет refreshToken и повторяет исходный запрос один раз', async () => {
            await primeSession();

            httpClient.send
                .mockResolvedValueOnce(jsonResponse(401, { error: 'unauthorized' }))
                .mockResolvedValueOnce(
                    providerLoginResponse('refreshed-access', 'refreshed-refresh'),
                )
                .mockResolvedValueOnce(jsonResponse(200, { items: [callItem()] }));

            const window = new SyncWindow({
                fromAt: new Date('2026-11-01T00:00:00Z'),
                toAt: new Date('2026-11-16T00:00:00Z'),
            });
            const calls = await gateway.listCalls(PROJECT_ID, window, 'callWindow');

            expect(calls).toHaveLength(1);
            expect(httpClient.send).toHaveBeenCalledTimes(3);
            expect(httpClient.send.mock.calls[0][0]).toMatchObject({
                accessToken: 'initial-access',
            });
            expect(httpClient.send.mock.calls[2][0]).toMatchObject({
                accessToken: 'refreshed-access',
            });
        });

        it('параллельные запросы, упавшие в 401 одновременно, используют один и тот же refresh', async () => {
            await primeSession();

            let refreshCalls = 0;
            httpClient.send.mockImplementation((request: { path: string }) => {
                if (request.path === '/api/call/1') {
                    const priorAttempts = httpClient.send.mock.calls.filter(
                        (call: unknown[]) => (call[0] as { path: string }).path === '/api/call/1',
                    ).length;
                    if (priorAttempts <= 2) return Promise.resolve(jsonResponse(401, {}));
                    return Promise.resolve(jsonResponse(200, { ...callItem(), id: 1 }));
                }
                if (request.path === '/api/auth/token/refresh') {
                    refreshCalls += 1;
                    return Promise.resolve(
                        jsonResponse(200, {
                            accessToken: 'shared-refresh-access',
                            refreshToken: 'shared-refresh-refresh',
                        }),
                    );
                }
                return Promise.resolve(jsonResponse(500, {}));
            });

            const [first, second] = await Promise.all([
                gateway.getCallDetail(new CallId(1), PROJECT_ID),
                gateway.getCallDetail(new CallId(1), PROJECT_ID),
            ]);

            expect(first.callId.value).toBe(1);
            expect(second.callId.value).toBe(1);
            expect(refreshCalls).toBe(1);
        });

        it('если refreshToken тоже упал — выполняет полный повторный логин через SSO', async () => {
            await primeSession();

            httpClient.send
                .mockResolvedValueOnce(jsonResponse(401, {}))
                .mockResolvedValueOnce(jsonResponse(500, { error: 'refresh_failed' }))
                .mockResolvedValueOnce(ssoLoginResponse('sso-after-refresh-fail'))
                .mockResolvedValueOnce(providerLoginResponse('relogin-access', 'relogin-refresh'))
                .mockResolvedValueOnce(jsonResponse(200, { ...callItem(), id: 1 }));

            const call = await gateway.getCallDetail(new CallId(1), PROJECT_ID);

            expect(call.callId.value).toBe(1);
            expect(httpClient.send.mock.calls[4][0]).toMatchObject({
                accessToken: 'relogin-access',
            });
        });

        it('если и повторный логин не проходит — ошибка пробрасывается без побочных изменений', async () => {
            await primeSession();

            httpClient.send
                .mockResolvedValueOnce(jsonResponse(401, {}))
                .mockResolvedValueOnce(jsonResponse(500, { error: 'refresh_failed' }))
                .mockResolvedValueOnce(jsonResponse(401, { error: 'login_failed' }));

            const error = await rejectionOf(gateway.getCallDetail(new CallId(1), PROJECT_ID));
            expect(error).toBeInstanceOf(VocalAiAuthenticationError);

            // Состояние не испорчено: следующий успешный обмен восстанавливает доступ без лишних шагов.
            httpClient.send.mockClear();
            httpClient.send
                .mockResolvedValueOnce(jsonResponse(401, {}))
                .mockResolvedValueOnce(jsonResponse(500, { error: 'refresh_failed' }))
                .mockResolvedValueOnce(ssoLoginResponse())
                .mockResolvedValueOnce(
                    providerLoginResponse('recovered-access', 'recovered-refresh'),
                )
                .mockResolvedValueOnce(jsonResponse(200, { ...callItem(), id: 1 }));
            const recovered = await gateway.getCallDetail(new CallId(1), PROJECT_ID);
            expect(recovered.callId.value).toBe(1);
        });
    });

    describe('listCalls', () => {
        it('не теряет звонок с некорректной долей речи: значение становится null', async () => {
            httpClient.send
                .mockResolvedValueOnce(ssoLoginResponse())
                .mockResolvedValueOnce(providerLoginResponse())
                .mockResolvedValueOnce(
                    jsonResponse(200, {
                        items: [
                            callItem({ id: 1, managerSpeechPart: '100.4%' }),
                            callItem({ id: 2 }),
                        ],
                    }),
                );
            const window = new SyncWindow({
                fromAt: new Date('2026-11-01T00:00:00Z'),
                toAt: new Date('2026-11-16T00:00:00Z'),
            });

            const calls = await gateway.listCalls(PROJECT_ID, window, 'callWindow');

            expect(calls.map((call) => call.callId.value)).toEqual([1, 2]);
            expect(calls[0]?.speech.managerPart).toBeNull();
        });

        it('для callWindow фильтрует только по дате звонка, не по дате оценки', async () => {
            httpClient.send
                .mockResolvedValueOnce(ssoLoginResponse())
                .mockResolvedValueOnce(providerLoginResponse())
                .mockResolvedValueOnce(jsonResponse(200, { items: [callItem()] }));

            const fromAt = new Date('2026-11-01T00:00:00.000Z');
            const toAt = new Date('2026-11-16T00:00:00.000Z');
            const window = new SyncWindow({ fromAt, toAt });

            const calls = await gateway.listCalls(PROJECT_ID, window, 'callWindow');

            expect(calls).toHaveLength(1);
            const [call] = calls;
            expect(call.callId).toEqual(new CallId(777));
            expect(call.projectId).toBe(PROJECT_ID);
            expect(call.totalScore).toBe(8);
            expect(call.maxScore).toBe(10);
            expect(call.metricScores).toHaveLength(2);
            expect(call.tags).toHaveLength(1);
            expect(call.summaries).toHaveLength(1);

            const listRequest = httpClient.send.mock.calls[2][0] as {
                method: string;
                path: string;
                body: Record<string, unknown>;
            };
            expect(listRequest.method).toBe('POST');
            expect(listRequest.path).toBe(`/api/calls/project/${PROJECT_ID}`);
            expect(listRequest.body).toMatchObject({
                startDate: fromAt.toISOString(),
                endDate: toAt.toISOString(),
                scoreStartDate: null,
                scoreEndDate: null,
                dateFromScore: null,
                dateToScore: null,
            });
        });

        it('для scoreWindow фильтрует только по дате оценки, не по дате звонка', async () => {
            httpClient.send
                .mockResolvedValueOnce(ssoLoginResponse())
                .mockResolvedValueOnce(providerLoginResponse())
                .mockResolvedValueOnce(jsonResponse(200, { items: [callItem()] }));

            const fromAt = new Date('2026-11-01T00:00:00.000Z');
            const toAt = new Date('2026-11-16T00:00:00.000Z');
            const window = new SyncWindow({ fromAt, toAt });

            const calls = await gateway.listCalls(PROJECT_ID, window, 'scoreWindow');

            expect(calls).toHaveLength(1);
            const listRequest = httpClient.send.mock.calls[2][0] as {
                body: Record<string, unknown>;
            };
            expect(listRequest.body).toMatchObject({
                startDate: null,
                endDate: null,
                scoreStartDate: fromAt.toISOString(),
                scoreEndDate: toAt.toISOString(),
                dateFromScore: fromAt.toISOString(),
                dateToScore: toAt.toISOString(),
            });
        });

        it('запрашивает первую страницу с limit/offset', async () => {
            httpClient.send
                .mockResolvedValueOnce(ssoLoginResponse())
                .mockResolvedValueOnce(providerLoginResponse())
                .mockResolvedValueOnce(jsonResponse(200, { items: [callItem()] }));

            const window = new SyncWindow({
                fromAt: new Date('2026-11-01T00:00:00Z'),
                toAt: new Date('2026-11-16T00:00:00Z'),
            });
            await gateway.listCalls(PROJECT_ID, window, 'callWindow');

            const listRequest = httpClient.send.mock.calls[2][0] as {
                query?: Record<string, string>;
            };
            expect(listRequest.query).toEqual({ limit: '100', offset: '0' });
        });

        it('забирает все страницы, когда звонков больше, чем вмещает одна страница', async () => {
            const firstPageItems = Array.from({ length: 100 }, (_unused, index) =>
                callItem({ id: index + 1 }),
            );
            const secondPageItems = [callItem({ id: 101 }), callItem({ id: 102 })];
            httpClient.send
                .mockResolvedValueOnce(ssoLoginResponse())
                .mockResolvedValueOnce(providerLoginResponse())
                .mockResolvedValueOnce(
                    jsonResponse(200, {
                        offset: 0,
                        limit: 100,
                        totalCalls: 102,
                        items: firstPageItems,
                    }),
                )
                .mockResolvedValueOnce(
                    jsonResponse(200, {
                        offset: 100,
                        limit: 100,
                        totalCalls: 102,
                        items: secondPageItems,
                    }),
                );

            const window = new SyncWindow({
                fromAt: new Date('2026-11-01T00:00:00Z'),
                toAt: new Date('2026-11-16T00:00:00Z'),
            });
            const calls = await gateway.listCalls(PROJECT_ID, window, 'callWindow');

            expect(calls).toHaveLength(102);
            const secondRequest = httpClient.send.mock.calls[3][0] as {
                query?: Record<string, string>;
            };
            expect(secondRequest.query).toEqual({ limit: '100', offset: '100' });
        });

        it('останавливается после страницы короче лимита', async () => {
            httpClient.send
                .mockResolvedValueOnce(ssoLoginResponse())
                .mockResolvedValueOnce(providerLoginResponse())
                .mockResolvedValueOnce(jsonResponse(200, { items: [callItem()] }));

            const window = new SyncWindow({
                fromAt: new Date('2026-11-01T00:00:00Z'),
                toAt: new Date('2026-11-16T00:00:00Z'),
            });
            const calls = await gateway.listCalls(PROJECT_ID, window, 'callWindow');

            expect(calls).toHaveLength(1);
            expect(httpClient.send).toHaveBeenCalledTimes(3);
        });

        it('останавливается с явной ошибкой по жёсткому потолку страниц, когда сервер всегда отдаёт полную страницу без totalCalls', async () => {
            httpClient.send
                .mockResolvedValueOnce(ssoLoginResponse())
                .mockResolvedValueOnce(providerLoginResponse())
                .mockResolvedValue(
                    jsonResponse(200, {
                        items: Array.from({ length: 100 }, (_unused, index) =>
                            callItem({ id: index + 1 }),
                        ),
                    }),
                );

            const window = new SyncWindow({
                fromAt: new Date('2026-11-01T00:00:00Z'),
                toAt: new Date('2026-11-16T00:00:00Z'),
            });

            const error = await rejectionOf(gateway.listCalls(PROJECT_ID, window, 'callWindow'));

            expect(error).toBeInstanceOf(VocalAiRequestError);
        });
    });

    describe('полная карточка из списка', () => {
        async function listOne(item: Record<string, unknown>): Promise<VocalAiCallCardDto> {
            httpClient.send
                .mockResolvedValueOnce(ssoLoginResponse())
                .mockResolvedValueOnce(providerLoginResponse())
                .mockResolvedValueOnce(jsonResponse(200, { items: [item] }));
            const window = new SyncWindow({
                fromAt: new Date('2026-11-01T00:00:00Z'),
                toAt: new Date('2026-11-16T00:00:00Z'),
            });
            const [card] = await gateway.listCalls(PROJECT_ID, window, 'callWindow');
            return card;
        }

        it('читает callCompletedAt и fileInfo.duration_seconds, без file_url', async () => {
            const card = await listOne(callItem());

            expect(card.callCompletedAt).toEqual(new Date('2026-11-01T10:05:00.000Z'));
            expect(card.file.durationSeconds).toBe(300);
            expect(card.file).toEqual({
                fileId: '9001',
                name: 'call-test.mp3',
                extension: 'mp3',
                sizeKb: 512,
                durationSeconds: 300,
                isDeleted: false,
            });
            expect(JSON.stringify(card)).not.toContain('file_url');
        });

        it('маппит менеджера, оценку, статусы, поля и речь (строки в числа)', async () => {
            const card = await listOne(callItem());

            expect(card.managerExternalId).toBe('manager-001@example.test');
            expect(card.mark).toBe('0F0E0D0C-0000-4000-8000-000000000004');
            expect(card.isScored).toBe(true);
            expect(card.isTranscription).toBe(true);
            expect(card.speech).toEqual({
                managerSpeed: 1.61,
                managerPart: 54.54,
                clientSpeed: 1.2,
                clientPart: 45.46,
            });
            expect(card.emotions).toEqual({ manager: { positive: 0.7 }, client: { neutral: 0.9 } });
            expect(card.fields).toEqual(['значение 1', null, null, null, null, 'значение 6']);
            expect(card.fieldAi).toBe('значение ИИ');
            expect(card.additionalFields).toEqual({ custom: 'x' });
            expect(card.callMetadata).toEqual({ source: 'synthetic' });
        });

        it('маппит оценки метрик с группой, суммой, цитатами, правкой и названием', async () => {
            const card = await listOne(callItem());

            expect(card.metricScores).toHaveLength(2);
            expect(card.metricScores[0]).toMatchObject({
                metricId: '42',
                metricGroupId: '7',
                metricTitle: 'Приветствие',
                isSumScore: false,
                citations: [5001, 5002],
                editedBy: null,
                editedAt: null,
            });
            expect(card.metricScores[1]).toMatchObject({
                isSumScore: true,
                editedBy: 'editor-001',
                editedAt: new Date('2026-11-01T11:00:00.000Z'),
            });
        });

        it('маппит значения тегов и типы саммари по id', async () => {
            const card = await listOne(callItem());

            expect(card.tags).toEqual([
                {
                    tagId: '554',
                    tagValueId: '9101',
                    tagTitle: 'Тональность',
                    tagValueText: 'вежливо',
                },
            ]);
            expect(card.summaries).toEqual([
                {
                    summaryTypeId: '1542',
                    summaryTitle: 'Краткое содержание',
                    summaryText: 'Синтетический итог',
                },
            ]);
        });

        it('принимает элемент только с id: остальные поля необязательны', async () => {
            const card = await listOne({ id: 5 });

            expect(card.callId.value).toBe(5);
            expect(card.callCompletedAt).toBeNull();
            expect(card.file.durationSeconds).toBeNull();
            expect(card.isScored).toBe(false);
            expect(card.metricScores).toEqual([]);
        });

        it('отбрасывает неизвестные поля', async () => {
            const card = await listOne(callItem({ unknownField: 'x' }));

            expect(JSON.stringify(card)).not.toContain('unknownField');
        });

        it('ошибка, если нет id звонка', async () => {
            httpClient.send
                .mockResolvedValueOnce(ssoLoginResponse())
                .mockResolvedValueOnce(providerLoginResponse())
                .mockResolvedValueOnce(jsonResponse(200, { items: [{ manager: 'x' }] }));
            const window = new SyncWindow({
                fromAt: new Date('2026-11-01T00:00:00Z'),
                toAt: new Date('2026-11-16T00:00:00Z'),
            });

            const error = await rejectionOf(gateway.listCalls(PROJECT_ID, window, 'callWindow'));
            expect(error).toBeInstanceOf(VocalAiRequestError);
        });
    });

    describe('getCallDetail', () => {
        function mockLogin(): void {
            httpClient.send
                .mockResolvedValueOnce(ssoLoginResponse())
                .mockResolvedValueOnce(providerLoginResponse());
        }

        it('запрашивает карточку с project_id и возвращает группы и транскрипцию с id реплик', async () => {
            mockLogin();
            httpClient.send.mockResolvedValueOnce(
                jsonResponse(200, callDetailFixture({ id: 777 })),
            );

            const detail = await gateway.getCallDetail(new CallId(777), PROJECT_ID);

            expect(detail.callId).toEqual(new CallId(777));
            expect(detail.groupScores).toEqual([
                { groupId: '7', groupTitle: 'Этапы разговора', scoreSum: 6, scoreSumMax: 10 },
                {
                    groupId: '8',
                    groupTitle: 'Работа с возражениями',
                    scoreSum: 1,
                    scoreSumMax: 5,
                },
            ]);
            expect(detail.transcriptLines).toHaveLength(2);
            expect(detail.transcriptLines[0]).toMatchObject({
                lineId: 5001,
                lineIndex: 0,
                speakerRole: 'manager',
            });
            expect(detail.transcriptLines[1]).toMatchObject({
                lineId: 5002,
                text: 'Синтетическая реплика клиента',
            });
            expect(detail.metricScores).toHaveLength(2);

            expect(httpClient.send.mock.calls[2][0]).toMatchObject({
                method: 'GET',
                path: '/api/call/777',
                query: { project_id: PROJECT_ID },
            });
        });

        it('404 превращает в VocalAiCallNotFoundError без повторов', async () => {
            gateway = createGateway(httpClient, { maxAttempts: 3 });
            mockLogin();
            httpClient.send.mockResolvedValueOnce(jsonResponse(404, { detail: 'not found' }));

            const error = await rejectionOf(gateway.getCallDetail(new CallId(777), PROJECT_ID));

            expect(error).toBeInstanceOf(VocalAiCallNotFoundError);
            expect(httpClient.send).toHaveBeenCalledTimes(3);
        });

        it('повторяет запрос при 5xx и бросает VocalAiRequestError после исчерпания попыток', async () => {
            gateway = createGateway(httpClient, { maxAttempts: 3 });
            mockLogin();
            httpClient.send
                .mockResolvedValueOnce(jsonResponse(502, {}))
                .mockResolvedValueOnce(jsonResponse(503, {}))
                .mockResolvedValueOnce(jsonResponse(500, {}));

            const error = await rejectionOf(gateway.getCallDetail(new CallId(777), PROJECT_ID));

            expect(error).toBeInstanceOf(VocalAiRequestError);
            expect(httpClient.send).toHaveBeenCalledTimes(5);
        });

        it('восстанавливается после временного 5xx', async () => {
            gateway = createGateway(httpClient, { maxAttempts: 3 });
            mockLogin();
            httpClient.send
                .mockResolvedValueOnce(jsonResponse(502, {}))
                .mockResolvedValueOnce(jsonResponse(200, callDetailFixture({ id: 777 })));

            const detail = await gateway.getCallDetail(new CallId(777), PROJECT_ID);

            expect(detail.callId.value).toBe(777);
        });
    });

    describe('справочники', () => {
        function mockLogin(): void {
            httpClient.send
                .mockResolvedValueOnce(ssoLoginResponse())
                .mockResolvedValueOnce(providerLoginResponse());
        }

        it('listCampaigns берёт кампании из /api/user/me', async () => {
            mockLogin();
            httpClient.send.mockResolvedValueOnce(jsonResponse(200, userMeFixture()));

            const campaigns = await gateway.listCampaigns();

            expect(campaigns.map((campaign) => [campaign.campaignId, campaign.title])).toEqual([
                [105, 'Тестовая кампания'],
                [106, 'Вторая кампания'],
            ]);
            expect(httpClient.send.mock.calls[2][0]).toMatchObject({ path: '/api/user/me' });
            expect(JSON.stringify(campaigns)).not.toContain('example.test');
        });

        it('listSpaces маппит пространства кампании', async () => {
            mockLogin();
            httpClient.send.mockResolvedValueOnce(jsonResponse(200, spacesFixture()));

            const spaces = await gateway.listSpaces(105);

            expect(spaces).toHaveLength(2);
            expect(spaces[0]).toMatchObject({ spaceId: 11, campaignId: 105, isActive: true });
            expect(spaces[1].isActive).toBe(false);
            expect(httpClient.send.mock.calls[2][0]).toMatchObject({ path: '/api/spaces/105' });
        });

        it('listProjects маппит проекты пространства', async () => {
            mockLogin();
            httpClient.send.mockResolvedValueOnce(jsonResponse(200, projectsFixture()));

            const projects = await gateway.listProjects(11);

            expect(projects.map((project) => project.projectId)).toEqual(['515', '516']);
            expect(projects[0]).toMatchObject({
                spaceId: 11,
                title: 'Проект 515',
                totalCalls: 1000,
            });
            expect(httpClient.send.mock.calls[2][0]).toMatchObject({ path: '/api/projects/11' });
        });

        it('getProjectReference собирает снимок из пяти запросов без данных авторов', async () => {
            mockLogin();
            httpClient.send
                .mockResolvedValueOnce(jsonResponse(200, projectInfoFixture()))
                .mockResolvedValueOnce(jsonResponse(200, checklistSettingsFixture()))
                .mockResolvedValueOnce(jsonResponse(200, metricGroupsFixture()))
                .mockResolvedValueOnce(jsonResponse(200, metricsFixture()))
                .mockResolvedValueOnce(jsonResponse(200, tagsFixture()));

            const snapshot = await gateway.getProjectReference('515');

            const paths = httpClient.send.mock.calls.slice(2).map((call) => call[0].path);
            expect(paths).toEqual([
                '/api/project/515/',
                '/api/checklist/settings',
                '/api/metrics/group/list',
                '/api/metrics/list',
                '/api/tags/list',
            ]);
            const referenceQueries = httpClient.send.mock.calls
                .slice(3)
                .map((call) => call[0].query);
            expect(referenceQueries).toEqual(Array(4).fill({ projectId: '515' }));
            expect(snapshot.project).toMatchObject({
                projectId: '515',
                spaceId: 11,
                title: 'Проект 515',
            });
            expect(snapshot.project.settings).toMatchObject({
                isChecklistActive: true,
                connectionId: 33,
                connectionTitle: 'Тестовое подключение',
                minMetricScore: 0,
                maxMetricScore: 5,
                problemCall: { mode: 'SCORE_BELOW', threshold: 60, unit: 'PERCENT' },
            });
            expect(snapshot.project.settings.fieldTitles.field6).toBe('Поле 6');
            expect(snapshot.metricGroups.map((group) => group.groupId)).toEqual(['7', '8']);
            expect(snapshot.metrics.map((metric) => [metric.metricId, metric.groupId])).toEqual([
                ['42', '7'],
                ['43', null],
            ]);
            expect(snapshot.metrics[0].grades.map((grade) => grade.value)).toEqual([0, 5]);
            expect(snapshot.tags[0].values.map((value) => value.tagValueId)).toEqual([
                '9101',
                '9102',
            ]);
            expect(snapshot.tags[0].isVisibleToManager).toBe(false);
            const serialized = JSON.stringify(snapshot);
            expect(serialized).not.toContain('example.test');
            expect(serialized).not.toContain('userInfo');
        });

        it('ошибка справочника пробрасывается как VocalAiRequestError', async () => {
            mockLogin();
            httpClient.send.mockResolvedValueOnce(jsonResponse(403, {}));

            const error = await rejectionOf(gateway.getProjectReference('515'));

            expect(error).toBeInstanceOf(VocalAiRequestError);
        });
    });

    describe('устойчивость к сбоям', () => {
        it('повторяет запрос при сетевой ошибке и возвращает результат при восстановлении', async () => {
            gateway = createGateway(httpClient, { maxAttempts: 3 });
            httpClient.send
                .mockResolvedValueOnce(ssoLoginResponse())
                .mockResolvedValueOnce(providerLoginResponse())
                .mockRejectedValueOnce(new Error('ECONNRESET'))
                .mockResolvedValueOnce(jsonResponse(200, { items: [callItem()] }));

            const window = new SyncWindow({
                fromAt: new Date('2026-11-01T00:00:00Z'),
                toAt: new Date('2026-11-16T00:00:00Z'),
            });
            const calls = await gateway.listCalls(PROJECT_ID, window, 'callWindow');

            expect(calls).toHaveLength(1);
            expect(httpClient.send).toHaveBeenCalledTimes(4);
        });

        it('пробрасывает ошибку наружу, когда ретраи исчерпаны при 5xx', async () => {
            gateway = createGateway(httpClient, { maxAttempts: 3 });
            httpClient.send
                .mockResolvedValueOnce(ssoLoginResponse())
                .mockResolvedValueOnce(providerLoginResponse())
                .mockResolvedValueOnce(jsonResponse(502, { error: 'bad_gateway' }))
                .mockResolvedValueOnce(jsonResponse(503, { error: 'unavailable' }))
                .mockResolvedValueOnce(jsonResponse(500, { error: 'server_error' }));

            const window = new SyncWindow({
                fromAt: new Date('2026-11-01T00:00:00Z'),
                toAt: new Date('2026-11-16T00:00:00Z'),
            });

            const error = await rejectionOf(gateway.listCalls(PROJECT_ID, window, 'callWindow'));
            expect(error).toBeInstanceOf(VocalAiRequestError);
            expect(httpClient.send).toHaveBeenCalledTimes(5);
        });

        it('пробрасывает ошибку наружу, когда сетевые сбои повторяются постоянно', async () => {
            gateway = createGateway(httpClient, { maxAttempts: 3 });
            httpClient.send
                .mockResolvedValueOnce(ssoLoginResponse())
                .mockResolvedValueOnce(providerLoginResponse())
                .mockRejectedValueOnce(new Error('ECONNRESET'))
                .mockRejectedValueOnce(new Error('ECONNRESET'))
                .mockRejectedValueOnce(new Error('ECONNRESET'));

            const window = new SyncWindow({
                fromAt: new Date('2026-11-01T00:00:00Z'),
                toAt: new Date('2026-11-16T00:00:00Z'),
            });

            const error = await rejectionOf(gateway.listCalls(PROJECT_ID, window, 'callWindow'));
            expect(error).toBeInstanceOf(VocalAiRequestError);
        });
    });
});
