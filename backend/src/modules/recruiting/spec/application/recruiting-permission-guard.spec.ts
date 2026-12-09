import { describe, expect, it } from 'vitest';
import {
    RecruitingAccessDeniedError,
    RecruitingNotConfiguredError,
} from '../../application/errors';
import { RecruitingPermissionGuard } from '../../application/recruiting-permission-guard';
import { InMemoryHhAccessToken, InMemoryRecruitingAccess } from '../support/in-memory-ports';

function setup(token: string | null = 'tok'): {
    access: InMemoryRecruitingAccess;
    hhToken: InMemoryHhAccessToken;
    guard: RecruitingPermissionGuard;
} {
    const access = new InMemoryRecruitingAccess();
    const hhToken = new InMemoryHhAccessToken(token);
    return { access, hhToken, guard: new RecruitingPermissionGuard(access, hhToken) };
}

describe('RecruitingPermissionGuard', () => {
    it('пропускает пользователя с правом', async () => {
        const { access, guard } = setup();
        access.allowed.add('u1');
        await expect(guard.ensureCanScreen('u1')).resolves.toBeUndefined();
    });

    it('без права бросает RecruitingAccessDeniedError', async () => {
        const { guard } = setup();
        await expect(guard.ensureCanScreen('u1')).rejects.toBeInstanceOf(
            RecruitingAccessDeniedError,
        );
    });

    it('без права ошибка доступа важнее «не настроено»', async () => {
        const { guard } = setup(null);
        await expect(guard.ensureCanScreen('u1')).rejects.toBeInstanceOf(
            RecruitingAccessDeniedError,
        );
    });

    it('при пустом токене hh бросает RecruitingNotConfiguredError', async () => {
        const { access, guard } = setup(null);
        access.allowed.add('u1');
        await expect(guard.ensureCanScreen('u1')).rejects.toBeInstanceOf(
            RecruitingNotConfiguredError,
        );
    });

    it('пустая строка токена считается ненастроенным', async () => {
        const { access, guard } = setup('');
        access.allowed.add('u1');
        await expect(guard.ensureCanScreen('u1')).rejects.toBeInstanceOf(
            RecruitingNotConfiguredError,
        );
    });

    it('права читаются на каждый вызов', async () => {
        const { access, guard } = setup();
        access.allowed.add('u1');
        await guard.ensureCanScreen('u1');
        access.allowed.delete('u1');
        await expect(guard.ensureCanScreen('u1')).rejects.toBeInstanceOf(
            RecruitingAccessDeniedError,
        );
        expect(access.calls).toEqual(['u1', 'u1']);
    });
});
