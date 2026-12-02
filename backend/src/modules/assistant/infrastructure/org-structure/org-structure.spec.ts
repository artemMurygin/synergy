import { describe, expect, it, vi } from 'vitest';
import type { GetOrgPositionUseCase } from '../../../auth/application/get-org-position.use-case';
import type { ListOrgEmployeesUseCase } from '../../../auth/application/list-org-employees.use-case';
import {
    DepartmentChoiceRequiredError,
    DepartmentNotFoundError,
} from '../../../auth/domain/errors';
import {
    OrgDepartmentChoiceRequiredError,
    OrgDepartmentNotFoundError,
} from '../../domain/org-structure.errors';
import { OrgStructure } from './org-structure';

describe('OrgStructure', () => {
    const query = { scope: 'department' as const, limit: 50, page: 0 };

    function create(error: unknown): OrgStructure {
        const failing = { execute: vi.fn().mockRejectedValue(error) };
        return new OrgStructure(
            failing as unknown as GetOrgPositionUseCase,
            failing as unknown as ListOrgEmployeesUseCase,
        );
    }

    it('translates auth department errors', async () => {
        await expect(create(new DepartmentNotFoundError()).employees('u', query)).rejects.toThrow(
            OrgDepartmentNotFoundError,
        );
        await expect(
            create(new DepartmentChoiceRequiredError(['А', 'Б'])).employees('u', query),
        ).rejects.toThrow(OrgDepartmentChoiceRequiredError);
    });

    it('passes unknown errors through', async () => {
        await expect(create(new Error('boom')).position('u')).rejects.toThrow('boom');
    });
});
