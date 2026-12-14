import { MODULE_METADATA } from '@nestjs/common/constants';
import { describe, expect, it } from 'vitest';
import { GetEmployeeUseCase } from '../application/get-employee.use-case';
import { AuthModule } from '../auth.module';

describe('AuthModule', () => {
    const exportsOf = (): unknown[] =>
        Reflect.getMetadata(MODULE_METADATA.EXPORTS, AuthModule) as unknown[];

    it('экспортирует GetEmployeeUseCase для модулей-потребителей', () => {
        expect(exportsOf()).toContain(GetEmployeeUseCase);
    });

    it('GetEmployeeUseCase зарегистрирован как провайдер модуля', () => {
        expect(Reflect.getMetadata(MODULE_METADATA.PROVIDERS, AuthModule)).toContain(
            GetEmployeeUseCase,
        );
    });
});
