import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import {
    VocalAiAuthenticationError,
    VocalAiCallNotFoundError,
    VocalAiRequestError,
} from '../../domain/errors';
import { ProjectReferenceSnapshot } from '../../domain/entities/reference/project-reference-snapshot';
import type { ReferenceCampaign } from '../../domain/entities/reference/reference-campaign.entity';
import type { ReferenceProject } from '../../domain/entities/reference/reference-project.entity';
import type { ReferenceSpace } from '../../domain/entities/reference/reference-space.entity';
import type { CallId } from '../../domain/value-objects/call-id.value-object';
import type { SyncWindow } from '../../domain/value-objects/sync-window.value-object';
import type {
    VocalAiCallCardDto,
    VocalAiCallDetailDto,
    VocalAiListCallsWindowKind,
    VocalAiLoginCredentials,
    VocalAiSession,
} from '../../domain/ports/vocal-ai-gateway.port';
import { VocalAiGatewayPort } from '../../domain/ports/vocal-ai-gateway.port';

import {
    callDetailSchema,
    checklistSettingsSchema,
    listCallsResponseSchema,
    metricGroupsSchema,
    metricsSchema,
    projectInfoSchema,
    projectsSchema,
    spacesSchema,
    tagsSchema,
    userMeSchema,
    type CallCard,
} from './vocal-ai-response.schemas';
import {
    toCallCardDto,
    toCallDetailDto,
    toListedProject,
    toMetric,
    toMetricGroup,
    toProjectReference,
    toReferenceCampaign,
    toReferenceSpace,
    toTag,
} from './vocal-ai-response.mappers';

const SSO_LOGIN_PATH = '/api/auth/proxy/synergy_login';
const PROVIDER_LOGIN_PATH = '/api/auth/provider/synergy';
const REFRESH_PATH = '/api/auth/token/refresh';
const callsListPath = (projectId: string): string => `/api/calls/project/${projectId}`;
const USER_ME_PATH = '/api/user/me';
const spacesPath = (campaignId: number): string => `/api/spaces/${String(campaignId)}`;
const projectsPath = (spaceId: number): string => `/api/projects/${String(spaceId)}`;
const projectInfoPath = (projectId: string): string => `/api/project/${projectId}/`;
const CHECKLIST_SETTINGS_PATH = '/api/checklist/settings';
const METRIC_GROUPS_PATH = '/api/metrics/group/list';
const METRICS_PATH = '/api/metrics/list';
const TAGS_PATH = '/api/tags/list';
const callDetailPath = (callId: number): string => `/api/call/${String(callId)}`;

const HTTP_UNAUTHORIZED = 401;
const HTTP_NOT_FOUND = 404;
const HTTP_SERVER_ERROR_MIN = 500;
const HTTP_SUCCESS_MAX = 300;

/** Приблизительный TTL токена VocalAI (JWT HS256, по исследованию ≈ 1800 с), точный `expires_in` шаг 2 не возвращает. */
const APPROXIMATE_SESSION_TTL_MS = 1_800_000;

const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_BACKOFF_MS = 500;

export interface VocalAiHttpRequest {
    method: 'GET' | 'POST';
    path: string;
    query?: Record<string, string>;
    body?: unknown;
    accessToken?: string;
}

export interface VocalAiHttpResponse {
    status: number;
    body: unknown;
}

export interface VocalAiHttpClient {
    send(request: VocalAiHttpRequest): Promise<VocalAiHttpResponse>;
}

export interface VocalAiGatewaySettings {
    baseUrl: string;
    synergyLogin: string;
    synergyPassword: string;
    maxAttempts?: number;
    backoffMs?: number;
}

const ssoLoginResponseSchema = z.object({
    access_token: z.string().min(1),
});

const vocalAiSessionResponseSchema = z.union([
    z.object({ accessToken: z.string().min(1), refreshToken: z.string().min(1) }),
    z.object({ access_token: z.string().min(1), refresh_token: z.string().min(1) }),
]);

const LIST_CALLS_PAGE_LIMIT = 100;
const LIST_CALLS_MAX_PAGES = 1000;

/**
 * Адаптер `VocalAiGatewayPort`: двухшаговый логин через SSO Синергии, авто-восстановление
 * сессии на 401 (single-flight) и ретраи с backoff при 5xx/сетевых сбоях внешнего API VocalAI.
 */
@Injectable()
export class VocalAiGateway extends VocalAiGatewayPort {
    private readonly maxAttempts: number;

    private readonly backoffMs: number;

    private session: VocalAiSession | null = null;

    private credentials: VocalAiLoginCredentials | null = null;

    private recoverInFlight: Promise<VocalAiSession> | null = null;

    private readonly logger = new Logger(VocalAiGateway.name);

    constructor(
        private readonly httpClient: VocalAiHttpClient,
        private readonly settings: VocalAiGatewaySettings,
    ) {
        super();
        this.maxAttempts = settings.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
        this.backoffMs = settings.backoffMs ?? DEFAULT_BACKOFF_MS;
    }

    async login(credentials: VocalAiLoginCredentials): Promise<VocalAiSession> {
        const ssoResponse = await this.sendWithRetry({
            method: 'POST',
            path: SSO_LOGIN_PATH,
            body: { username: credentials.username, password: credentials.password },
        });
        if (ssoResponse.status >= HTTP_SUCCESS_MAX) {
            throw new VocalAiAuthenticationError(
                `VocalAI SSO login failed with HTTP ${String(ssoResponse.status)}`,
                undefined,
                { step: 'sso', status: ssoResponse.status },
            );
        }
        const sso = ssoLoginResponseSchema.safeParse(ssoResponse.body);
        if (!sso.success) {
            throw new VocalAiAuthenticationError(
                'VocalAI SSO login returned an unexpected response',
                undefined,
                {
                    step: 'sso',
                },
            );
        }

        const providerResponse = await this.sendWithRetry({
            method: 'POST',
            path: PROVIDER_LOGIN_PATH,
            body: { code: sso.data.access_token },
        });
        if (providerResponse.status >= HTTP_SUCCESS_MAX) {
            throw new VocalAiAuthenticationError(
                `VocalAI token exchange failed with HTTP ${String(providerResponse.status)}`,
                undefined,
                { step: 'provider', status: providerResponse.status },
            );
        }
        const session = toSession(providerResponse.body, 'provider');

        this.session = session;
        this.credentials = credentials;
        return session;
    }

    async refreshToken(session: VocalAiSession): Promise<VocalAiSession> {
        const response = await this.sendWithRetry({
            method: 'POST',
            path: REFRESH_PATH,
            body: { refresh_token: session.refreshToken },
        });
        if (response.status >= HTTP_SUCCESS_MAX) {
            throw new VocalAiAuthenticationError(
                `VocalAI token refresh failed with HTTP ${String(response.status)}`,
                undefined,
                { step: 'refresh', status: response.status },
            );
        }
        const refreshed = toSession(response.body, 'refresh');
        this.session = refreshed;
        return refreshed;
    }

    async listCalls(
        projectId: string,
        window: SyncWindow,
        windowKind: VocalAiListCallsWindowKind,
    ): Promise<VocalAiCallCardDto[]> {
        const items: VocalAiCallCardDto[] = [];
        let offset = 0;
        for (let pageIndex = 0; ; pageIndex += 1) {
            if (pageIndex >= LIST_CALLS_MAX_PAGES) {
                throw new VocalAiRequestError(
                    `VocalAI listCalls for project ${projectId} exceeded the hard page limit of ${String(LIST_CALLS_MAX_PAGES)}`,
                    undefined,
                    { projectId },
                );
            }
            const page = await this.fetchCallsPage(projectId, window, windowKind, offset);
            for (const item of page.items) {
                try {
                    items.push(toCallCardDto(item, projectId));
                } catch (error: unknown) {
                    // Один некорректный звонок не должен блокировать синхронизацию проекта.
                    this.logger.warn(
                        `Skipped VocalAI call ${String(item.id)} of project ${projectId} with invalid data: ${
                            error instanceof Error ? error.name : 'UnknownError'
                        }`,
                    );
                }
            }
            const fetchedUpTo = offset + page.items.length;
            if (page.items.length < LIST_CALLS_PAGE_LIMIT) break;
            if (page.totalCalls !== undefined && fetchedUpTo >= page.totalCalls) break;
            offset = fetchedUpTo;
        }
        return items;
    }

    private async fetchCallsPage(
        projectId: string,
        window: SyncWindow,
        windowKind: VocalAiListCallsWindowKind,
        offset: number,
    ): Promise<{ items: CallCard[]; totalCalls: number | undefined }> {
        const fromAt = window.fromAt.toISOString();
        const toAt = window.toAt.toISOString();
        const isCallWindow = windowKind === 'callWindow';
        const response = await this.authorizedSend({
            method: 'POST',
            path: callsListPath(projectId),
            query: { limit: String(LIST_CALLS_PAGE_LIMIT), offset: String(offset) },
            body: {
                managers: [],
                clients: [],
                callTypes: [],
                marks: [],
                startDate: isCallWindow ? fromAt : null,
                endDate: isCallWindow ? toAt : null,
                scoreStartDate: isCallWindow ? null : fromAt,
                scoreEndDate: isCallWindow ? null : toAt,
                dateFromScore: isCallWindow ? null : fromAt,
                dateToScore: isCallWindow ? null : toAt,
                durationMin: null,
                durationMax: null,
                totalScoreMin: null,
                totalScoreMax: null,
                metricFilter: null,
                metricIds: [],
                tagFilter: null,
                tagIds: [],
                additionalFields: {},
                projectIds: [],
            },
        });
        if (response.status >= HTTP_SUCCESS_MAX) {
            throw new VocalAiRequestError(
                `VocalAI listCalls for project ${projectId} failed with HTTP ${String(response.status)}`,
                undefined,
                { projectId, status: response.status },
            );
        }
        const parsed = listCallsResponseSchema.safeParse(response.body);
        if (!parsed.success) {
            throw new VocalAiRequestError(
                'VocalAI listCalls returned an unexpected response',
                undefined,
                {
                    projectId,
                },
            );
        }
        return { items: parsed.data.items, totalCalls: parsed.data.totalCalls };
    }

    async getCallDetail(callId: CallId, projectId: string): Promise<VocalAiCallDetailDto> {
        const response = await this.authorizedSend({
            method: 'GET',
            path: callDetailPath(callId.value),
            query: { project_id: projectId },
        });
        if (response.status === HTTP_NOT_FOUND) throw new VocalAiCallNotFoundError(callId);
        const parsed = callDetailSchema.safeParse(
            this.requireSuccess(response, `getCallDetail ${String(callId.value)}`, {
                callId: callId.value,
                projectId,
            }),
        );
        if (!parsed.success) {
            throw new VocalAiRequestError(
                'VocalAI getCallDetail returned an unexpected response',
                undefined,
                { callId: callId.value, projectId },
            );
        }
        return toCallDetailDto(parsed.data, projectId);
    }

    async listCampaigns(): Promise<ReferenceCampaign[]> {
        const body = await this.getJson({ path: USER_ME_PATH }, 'listCampaigns');
        const parsed = userMeSchema.safeParse(body);
        if (!parsed.success) throw unexpectedResponse('listCampaigns');
        return (parsed.data.campaigns ?? []).map(toReferenceCampaign);
    }

    async listSpaces(campaignId: number): Promise<ReferenceSpace[]> {
        const body = await this.getJson({ path: spacesPath(campaignId) }, 'listSpaces');
        const parsed = spacesSchema.safeParse(body);
        if (!parsed.success) throw unexpectedResponse('listSpaces');
        return parsed.data.map((space) => toReferenceSpace(space, campaignId));
    }

    async listProjects(spaceId: number): Promise<ReferenceProject[]> {
        const body = await this.getJson({ path: projectsPath(spaceId) }, 'listProjects');
        const parsed = projectsSchema.safeParse(body);
        if (!parsed.success) throw unexpectedResponse('listProjects');
        return parsed.data.map((project) => toListedProject(project, spaceId));
    }

    async getProjectReference(projectId: string): Promise<ProjectReferenceSnapshot> {
        const query = { project_id: projectId };
        const infoBody = await this.getJson({ path: projectInfoPath(projectId) }, 'getProject');
        const checklistBody = await this.getJson(
            { path: CHECKLIST_SETTINGS_PATH, query },
            'getChecklistSettings',
        );
        const groupsBody = await this.getJson({ path: METRIC_GROUPS_PATH, query }, 'listGroups');
        const metricsBody = await this.getJson({ path: METRICS_PATH, query }, 'listMetrics');
        const tagsBody = await this.getJson({ path: TAGS_PATH, query }, 'listTags');

        const info = projectInfoSchema.safeParse(infoBody);
        const checklist = checklistSettingsSchema.safeParse(checklistBody);
        const groups = metricGroupsSchema.safeParse(groupsBody);
        const metrics = metricsSchema.safeParse(metricsBody);
        const tags = tagsSchema.safeParse(tagsBody);
        if (
            !info.success ||
            !checklist.success ||
            !groups.success ||
            !metrics.success ||
            !tags.success
        ) {
            throw unexpectedResponse('getProjectReference', { projectId });
        }
        return ProjectReferenceSnapshot.create({
            project: toProjectReference(info.data, checklist.data, projectId),
            metricGroups: groups.data.map((group) => toMetricGroup(group, projectId)),
            metrics: metrics.data.map((metric) => toMetric(metric, projectId)),
            tags: tags.data.map((tag) => toTag(tag, projectId)),
            summaryTypes: [],
        });
    }

    private async getJson(
        request: { path: string; query?: Record<string, string> },
        operation: string,
    ): Promise<unknown> {
        const response = await this.authorizedSend({ method: 'GET', ...request });
        return this.requireSuccess(response, operation, { path: request.path });
    }

    private requireSuccess(
        response: VocalAiHttpResponse,
        operation: string,
        context: Record<string, unknown>,
    ): unknown {
        if (response.status >= HTTP_SUCCESS_MAX) {
            throw new VocalAiRequestError(
                `VocalAI ${operation} failed with HTTP ${String(response.status)}`,
                undefined,
                { ...context, status: response.status },
            );
        }
        return response.body;
    }

    private async authorizedSend(
        request: Omit<VocalAiHttpRequest, 'accessToken'>,
    ): Promise<VocalAiHttpResponse> {
        const session = await this.ensureSession();
        const response = await this.sendWithRetry({ ...request, accessToken: session.accessToken });
        if (response.status !== HTTP_UNAUTHORIZED) return response;

        const recovered = await this.recoverSessionSingleFlight();
        return this.sendWithRetry({ ...request, accessToken: recovered.accessToken });
    }

    private async ensureSession(): Promise<VocalAiSession> {
        if (this.session !== null) return this.session;
        return this.login({
            username: this.settings.synergyLogin,
            password: this.settings.synergyPassword,
        });
    }

    private recoverSessionSingleFlight(): Promise<VocalAiSession> {
        this.recoverInFlight ??= this.recoverSession().finally(() => {
            this.recoverInFlight = null;
        });
        return this.recoverInFlight;
    }

    private async recoverSession(): Promise<VocalAiSession> {
        const session = this.session;
        if (session !== null) {
            try {
                return await this.refreshToken(session);
            } catch (refreshError: unknown) {
                return await this.reLoginAfterFailedRefresh(refreshError);
            }
        }
        return this.reLoginAfterFailedRefresh(undefined);
    }

    private async reLoginAfterFailedRefresh(cause: unknown): Promise<VocalAiSession> {
        if (this.credentials === null) {
            throw new VocalAiAuthenticationError(
                'VocalAI session recovery failed: no credentials available for re-login',
                cause instanceof Error ? cause : undefined,
                { step: 'recover' },
            );
        }
        return this.login(this.credentials);
    }

    /**
     * Повторяет запрос при сетевой ошибке или 5xx, ограниченное число раз (backoff нарастающий).
     * Статусный ответ (включая 5xx) возвращается вызывающему методу после исчерпания попыток —
     * тот сам решает, каким доменным исключением его обернуть. Бросает только когда все попытки
     * завершились транспортной ошибкой (ответа вообще не было).
     */
    private async sendWithRetry(request: VocalAiHttpRequest): Promise<VocalAiHttpResponse> {
        for (let attempt = 1; attempt <= this.maxAttempts; attempt += 1) {
            const isLastAttempt = attempt === this.maxAttempts;
            try {
                const response = await this.httpClient.send(request);
                if (response.status < HTTP_SERVER_ERROR_MIN || isLastAttempt) return response;
            } catch (error: unknown) {
                if (isLastAttempt) {
                    throw new VocalAiRequestError(
                        `VocalAI request to ${request.path} failed after ${String(attempt)} attempt(s)`,
                        error instanceof Error ? error : undefined,
                        { path: request.path },
                    );
                }
            }
            await this.delay(this.backoffMs * attempt);
        }
        throw new VocalAiRequestError(`VocalAI request to ${request.path} failed`, undefined, {
            path: request.path,
        });
    }

    private delay(ms: number): Promise<void> {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }
}

function toSession(body: unknown, step: 'provider' | 'refresh'): VocalAiSession {
    const parsed = vocalAiSessionResponseSchema.safeParse(body);
    if (!parsed.success) {
        throw new VocalAiAuthenticationError(
            `VocalAI ${step} step returned an unexpected response`,
            undefined,
            {
                step,
            },
        );
    }
    const accessToken =
        'accessToken' in parsed.data ? parsed.data.accessToken : parsed.data.access_token;
    const refreshToken =
        'refreshToken' in parsed.data ? parsed.data.refreshToken : parsed.data.refresh_token;
    return {
        accessToken,
        refreshToken,
        expiresAt: new Date(Date.now() + APPROXIMATE_SESSION_TTL_MS),
    };
}

function unexpectedResponse(
    operation: string,
    context: Record<string, unknown> = {},
): VocalAiRequestError {
    return new VocalAiRequestError(
        `VocalAI ${operation} returned an unexpected response`,
        undefined,
        context,
    );
}
