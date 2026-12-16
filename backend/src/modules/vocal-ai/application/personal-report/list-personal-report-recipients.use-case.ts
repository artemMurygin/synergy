import { Inject, Injectable } from '@nestjs/common';
import { TelegramRecipientLookupPort } from '../../../telegram/contracts/telegram-recipient-lookup';
import type { UnlinkedEmployee } from '../../domain/analytics/unlinked-employees';
import {
    CALL_ANALYTICS_QUERY_PORT,
    type CallAnalyticsQueryPort,
} from '../../domain/ports/call-analytics-query.port';
import { ORG_STRUCTURE_PORT, type OrgStructurePort } from '../../domain/ports/org-structure.port';
import {
    resolveReadiness,
    type RecipientReadiness,
} from '../../domain/personal-report/recipient-readiness';
import { PersonalReportSettingsPort } from './personal-report-settings.port';

export interface RecipientRow {
    readonly departmentId: string;
    readonly departmentName: string;
    readonly head: { readonly userId: string; readonly fullName: string } | null;
    readonly readiness: RecipientReadiness;
    /** Активные сотрудники отдела, чей email встречается в звонках проекта. */
    readonly linkedCount: number;
    readonly unlinked: readonly UnlinkedEmployee[];
}

const normalizeEmail = (email: string | null): string => (email ?? '').trim().toLowerCase();

/** Диагностика белого списка: готовность доставки и связь сотрудников со звонками. Без LLM и отправки. */
@Injectable()
export class ListPersonalReportRecipientsUseCase {
    constructor(
        @Inject(ORG_STRUCTURE_PORT) private readonly org: OrgStructurePort,
        @Inject(CALL_ANALYTICS_QUERY_PORT)
        private readonly analytics: Pick<CallAnalyticsQueryPort, 'knownEmployeeKeys'>,
        private readonly telegram: TelegramRecipientLookupPort,
        private readonly settings: PersonalReportSettingsPort,
    ) {}

    async execute(): Promise<RecipientRow[]> {
        const snapshot = await this.org.snapshot();
        const departments = snapshot.departments.filter(
            (d) => d.headUserId !== null && this.settings.recipientUserIds.has(d.headUserId),
        );
        const rows: RecipientRow[] = [];
        for (const department of departments) {
            const headUserId = department.headUserId ?? '';
            const head = snapshot.findEmployee(headUserId);
            const link = await this.telegram.findByUserId(headUserId);
            const members = snapshot.employees.filter(
                (e) => e.departmentId === department.id && e.isActive,
            );
            const emails = [
                ...new Set(members.map((m) => normalizeEmail(m.email)).filter((e) => e !== '')),
            ];
            const known = new Set(
                (await this.analytics.knownEmployeeKeys(emails, this.settings.projectId)).map((k) =>
                    k.toLowerCase(),
                ),
            );
            const unlinked: UnlinkedEmployee[] = [];
            let linkedCount = 0;
            for (const m of members) {
                const key = normalizeEmail(m.email);
                if (key === '')
                    unlinked.push({ id: m.userId, name: m.fullName, reason: 'no_email' });
                else if (known.has(key)) linkedCount += 1;
                else
                    unlinked.push({ id: m.userId, name: m.fullName, reason: 'email_not_in_calls' });
            }
            rows.push({
                departmentId: department.id,
                departmentName: department.name,
                head: head === null ? null : { userId: head.userId, fullName: head.fullName },
                readiness: resolveReadiness({
                    isBotConfigured: this.settings.isBotConfigured,
                    head,
                    link,
                }),
                linkedCount,
                unlinked,
            });
        }
        return rows;
    }
}
