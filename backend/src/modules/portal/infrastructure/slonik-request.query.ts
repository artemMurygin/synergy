import { Injectable } from '@nestjs/common';
import { sql, type FragmentSqlToken } from 'slonik';
import { z } from 'zod';
import { formatFullName } from '../../../shared/people/full-name';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { Frequency } from '../domain/frequency';
import type { Page, PageRequest } from '../domain/ports/page';
import {
    RequestQuery,
    type LinkedRequestView,
    type RequestView,
} from '../domain/ports/request-query.port';
import { RequestDecision } from '../domain/request-decision';
import { RequestStatusPolicy } from '../domain/request-status-policy';
import { SkillStatus } from '../domain/skill-status';
import { millis } from './sql-helpers';

const viewRow = z.object({
    id: z.string(),
    author_id: z.string(),
    author_login: z.string(),
    author_last_name: z.string().nullable(),
    author_first_name: z.string().nullable(),
    author_middle_name: z.string().nullable(),
    title: z.string(),
    current_process: z.string(),
    frequency_count: z.number(),
    frequency_period: z.string(),
    minutes_per_run: z.number(),
    people_count: z.number(),
    decision: z.enum(['new', 'under_review', 'accepted', 'rejected']),
    reviewer_id: z.string().nullable(),
    reviewer_login: z.string().nullable(),
    reviewer_last_name: z.string().nullable(),
    reviewer_first_name: z.string().nullable(),
    reviewer_middle_name: z.string().nullable(),
    taken_at: z.number().nullable(),
    effort_hours: z.number().nullable(),
    skill_id: z.string().nullable(),
    skill_name: z.string().nullable(),
    skill_description: z.string().nullable(),
    skill_status: z.string().nullable(),
    reject_reason: z.string().nullable(),
    created_at: z.number(),
    desired_outcome: z.string().nullable(),
    data_sources: z.string().nullable(),
    company_benefit: z.string().nullable(),
    prior_usage_used: z.boolean().nullable(),
    prior_usage_details: z.string().nullable(),
    attachments: z.array(
        z.object({
            fileId: z.string(),
            name: z.string(),
            mediaType: z.string(),
            kind: z.enum(['document', 'image']),
            sizeBytes: z.coerce.number(),
            status: z.enum(['active', 'deleted']),
        }),
    ),
});

const linkedRow = z.object({
    id: z.string(),
    title: z.string(),
    author_id: z.string(),
    author_login: z.string(),
    author_last_name: z.string().nullable(),
    author_first_name: z.string().nullable(),
    author_middle_name: z.string().nullable(),
    created_at: z.number(),
});

const SELECT_VIEW = sql.fragment`
    SELECT r.id, r.author_id, u.login AS author_login,
           p.last_name AS author_last_name, p.first_name AS author_first_name,
           p.middle_name AS author_middle_name, r.title, r.current_process,
           r.frequency_count, r.frequency_period, r.minutes_per_run, r.people_count,
           r.decision, r.reviewer_id, rv.login AS reviewer_login,
           rp.last_name AS reviewer_last_name, rp.first_name AS reviewer_first_name,
           rp.middle_name AS reviewer_middle_name, r.effort_hours,
           ${millis('r.taken_at', 'taken_at')}, r.skill_id, s.name AS skill_name, s.description AS skill_description,
           s.status AS skill_status, r.reject_reason,
           ${millis('r.created_at', 'created_at')},
           r.desired_outcome, r.data_sources, r.company_benefit,
           r.prior_usage_used, r.prior_usage_details,
           COALESCE((
               SELECT json_agg(json_build_object(
                          'fileId', f.id, 'name', f.original_name, 'mediaType', f.media_type,
                          'kind', f.kind, 'sizeBytes', f.size_bytes, 'status', f.status
                      ) ORDER BY a.position)
                 FROM portal_request_attachments a
                 JOIN stored_file f ON f.id = a.file_id
                WHERE a.request_id = r.id
           ), '[]'::json) AS attachments
    FROM portal_requests r
    JOIN auth_users u ON u.id = r.author_id
    LEFT JOIN auth_user_profiles p ON p.user_id = r.author_id
    LEFT JOIN auth_users rv ON rv.id = r.reviewer_id
    LEFT JOIN auth_user_profiles rp ON rp.user_id = r.reviewer_id
    LEFT JOIN portal_skills s ON s.id = r.skill_id`;

/** Статус для автора выводится политикой; решение собирается только для вывода статуса. */
function toView(raw: unknown): RequestView {
    const row = viewRow.parse(raw);
    const reviewerId = row.reviewer_id ?? '';
    const takenAt = new Date(row.taken_at ?? 0);
    const decided = new Date(0);
    const decision =
        row.decision === 'new'
            ? RequestDecision.new()
            : row.decision === 'under_review'
              ? RequestDecision.underReview(reviewerId, takenAt)
              : row.decision === 'accepted'
                ? RequestDecision.accepted(
                      reviewerId,
                      takenAt,
                      row.skill_id ?? '',
                      row.effort_hours,
                      reviewerId,
                      decided,
                  )
                : RequestDecision.rejected(
                      reviewerId,
                      takenAt,
                      row.reject_reason ?? '',
                      reviewerId,
                      decided,
                  );
    const frequency = Frequency.of(row.frequency_count, row.frequency_period);
    const skill =
        row.skill_id === null
            ? null
            : {
                  id: row.skill_id,
                  name: row.skill_name ?? '',
                  description: row.skill_description ?? '',
              };
    return {
        id: row.id,
        authorId: row.author_id,
        authorLogin: row.author_login,
        authorFullName: formatFullName(
            {
                lastName: row.author_last_name,
                firstName: row.author_first_name,
                middleName: row.author_middle_name,
            },
            row.author_login,
        ),
        title: row.title,
        currentProcess: row.current_process,
        desiredOutcome: row.desired_outcome,
        dataSources: row.data_sources,
        companyBenefit: row.company_benefit,
        priorUsage:
            row.prior_usage_used === null
                ? null
                : { used: row.prior_usage_used, details: row.prior_usage_details },
        attachments: row.attachments,
        frequency: { count: frequency.count, period: frequency.period },
        minutesPerRun: row.minutes_per_run,
        peopleCount: row.people_count,
        status: RequestStatusPolicy.statusOf(
            decision,
            row.skill_status === null ? null : SkillStatus.parse(row.skill_status),
        ),
        reviewer:
            row.reviewer_id === null || row.reviewer_login === null
                ? null
                : {
                      id: row.reviewer_id,
                      login: row.reviewer_login,
                      fullName: formatFullName(
                          {
                              lastName: row.reviewer_last_name,
                              firstName: row.reviewer_first_name,
                              middleName: row.reviewer_middle_name,
                          },
                          row.reviewer_login,
                      ),
                  },
        takenAt: row.taken_at === null ? null : new Date(row.taken_at),
        effortHours: row.effort_hours,
        rejectReason: row.reject_reason,
        skill,
        createdAt: new Date(row.created_at),
    };
}

@Injectable()
export class SlonikRequestQuery extends RequestQuery {
    constructor(private readonly transactions: TransactionRunnerPort) {
        super();
    }

    listByAuthor(authorId: string, page: PageRequest): Promise<Page<RequestView>> {
        return this.list(
            sql.fragment`r.author_id = ${authorId}`,
            sql.fragment`ORDER BY r.created_at DESC, r.id DESC`,
            page,
        );
    }

    listPending(page: PageRequest): Promise<Page<RequestView>> {
        return this.list(
            sql.fragment`r.decision IN ('new', 'under_review')`,
            sql.fragment`ORDER BY r.created_at ASC, r.id ASC`,
            page,
        );
    }

    async findView(id: string): Promise<RequestView | null> {
        const row = await this.transactions.executor().maybeOne(sql.unsafe`
            ${SELECT_VIEW} WHERE r.id = ${id}`);
        return row === null ? null : toView(row);
    }

    async listLinkedToSkill(skillId: string): Promise<LinkedRequestView[]> {
        const rows = await this.transactions.executor().any(sql.type(linkedRow)`
            SELECT r.id, r.title, r.author_id, u.login AS author_login,
                   p.last_name AS author_last_name, p.first_name AS author_first_name,
                   p.middle_name AS author_middle_name,
                   ${millis('r.created_at', 'created_at')}
              FROM portal_requests r
              JOIN auth_users u ON u.id = r.author_id
              LEFT JOIN auth_user_profiles p ON p.user_id = r.author_id
             WHERE r.skill_id = ${skillId} AND r.decision = 'accepted'
             ORDER BY r.created_at DESC, r.id DESC`);
        return rows.map((row) => ({
            id: row.id,
            title: row.title,
            author: {
                id: row.author_id,
                login: row.author_login,
                fullName: formatFullName(
                    {
                        lastName: row.author_last_name,
                        firstName: row.author_first_name,
                        middleName: row.author_middle_name,
                    },
                    row.author_login,
                ),
            },
            createdAt: new Date(row.created_at),
        }));
    }

    private async list(
        where: FragmentSqlToken,
        orderBy: FragmentSqlToken,
        page: PageRequest,
    ): Promise<Page<RequestView>> {
        const executor = this.transactions.executor();
        const total = await executor.oneFirst(
            sql.type(z.object({ count: z.number() }))`
                SELECT count(*)::int AS count FROM portal_requests r WHERE ${where}`,
        );
        const rows = await executor.any(sql.unsafe`
            ${SELECT_VIEW} WHERE ${where} ${orderBy}
            LIMIT ${page.limit} OFFSET ${page.page * page.limit}`);
        return { items: rows.map(toView), total };
    }
}
