import {
    Inject,
    Injectable,
    Logger,
    Module,
    type OnApplicationShutdown,
    type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Redis } from 'ioredis';
import { DomainEventRegistry } from '../../shared/outbox/application/domain-event-registry';
import { registerAuthEvents } from './contracts/register-auth-events';
import { PostgresModule } from '../../database/postgres/postgres.module';
import type { Env } from '../../shared/config/env.schema';
import { ChangePasswordUseCase } from './application/change-password.use-case';
import { FindActiveUserUseCase } from './application/find-active-user.use-case';
import { GetCurrentUserUseCase } from './application/get-current-user.use-case';
import { ListActiveUsersUseCase } from './application/list-active-users.use-case';
import { LoginThrottler, LoginThrottlerLimits } from './application/login-throttler';
import { SubmitPasswordResetRequestUseCase } from './application/submit-password-reset-request.use-case';
import { PasswordResetThrottlerGuard } from './interface/http/password-reset-throttler.guard';
import { LoginUseCase } from './application/login.use-case';
import { LogoutUseCase } from './application/logout.use-case';
import { RefreshSessionUseCase } from './application/refresh-session.use-case';
import { ProvisionEmployee } from './application/provision-employee';
import { SeedDirectoryUseCase } from './application/seed-users.use-case';
import { AccessScopeResolver } from './application/access-scope-resolver';
import { AUTH_CONFIG } from './auth.config';
import { ACCESS_SCOPE_RESOLVER, AUTH_REDIS } from './auth.tokens';
import { ActiveAdminGuard } from './application/active-admin-guard';
import { CreateDepartmentUseCase } from './application/create-department.use-case';
import { CreateEmployeeUseCase } from './application/create-employee.use-case';
import { DeleteDepartmentUseCase } from './application/delete-department.use-case';
import { CreateRoleUseCase } from './application/create-role.use-case';
import { DeleteRoleUseCase } from './application/delete-role.use-case';
import { GetRoleUseCase } from './application/get-role.use-case';
import { ListPermissionsUseCase } from './application/list-permissions.use-case';
import { ListRolesUseCase } from './application/list-roles.use-case';
import { RoleAudit } from './application/role-audit';
import { UpdateRoleUseCase } from './application/update-role.use-case';
import { DismissEmployeeUseCase } from './application/dismiss-employee.use-case';
import { GetEmployeeUseCase } from './application/get-employee.use-case';
import { GetOrgPositionUseCase } from './application/get-org-position.use-case';
import { ListDepartmentMembersUseCase } from './application/list-department-members.use-case';
import { ListDepartmentsUseCase } from './application/list-departments.use-case';
import { ListOrgEmployeesUseCase } from './application/list-org-employees.use-case';
import { ListEmployeesUseCase } from './application/list-employees.use-case';
import { ReplaceEmployeeRolesUseCase } from './application/replace-employee-roles.use-case';
import { ResetEmployeePasswordUseCase } from './application/reset-employee-password.use-case';
import { RestoreEmployeeUseCase } from './application/restore-employee.use-case';
import { UpdateDepartmentUseCase } from './application/update-department.use-case';
import { UpdateEmployeeProfileUseCase } from './application/update-employee-profile.use-case';
import { AdminLock } from './domain/ports/admin-lock.port';
import { HierarchyQuery } from './domain/ports/hierarchy-query.port';
import { PgAdminLock } from './infrastructure/pg-admin-lock';
import { OrgStructureReaderPort } from './domain/ports/org-structure-reader.port';
import { OrgStructureReader } from './infrastructure/org-structure-reader';
import { SlonikHierarchyQuery } from './infrastructure/slonik-hierarchy.query';
import { AdminDepartmentsController } from './interface/http/admin-departments.controller';
import { AdminRolesController } from './interface/http/admin-roles.controller';
import { AdminEmployeesController } from './interface/http/admin-employees.controller';
import { AdminPasswordResetRequestsController } from './interface/http/admin-password-reset-requests.controller';
import { AdminSeedPasswordsController } from './interface/http/admin-seed-passwords.controller';
import { ClaimSeedPasswordsUseCase } from './application/claim-seed-passwords.use-case';
import { SeedPasswordVaultPort } from './domain/ports/seed-password-vault.port';
import { SeedPasswordVault } from './infrastructure/seed-password-vault';
import { SeedInputSourcePort } from './application/seed-input-source.port';
import { SeedInputSource } from './infrastructure/seed-input-source';
import { SeedPasswordsGuard } from './interface/http/seed-passwords.guard';
import { ListOpenPasswordResetRequestsUseCase } from './application/list-open-password-reset-requests.use-case';
import { RejectPasswordResetRequestUseCase } from './application/reject-password-reset-request.use-case';
import { AccessTokenService } from './domain/ports/access-token-service.port';
import { AuthSessionRepository } from './domain/ports/auth-session-repository.port';
import { AuthSettings } from './domain/ports/auth-settings.port';
import { Clock } from './domain/ports/clock.port';
import { LoginAttemptStore } from './domain/ports/login-attempt-store.port';
import { PasswordResetRequestQueryPort } from './domain/ports/password-reset-request-query.port';
import { PasswordResetRequestRepositoryPort } from './domain/ports/password-reset-request-repository.port';
import { PasswordGenerator } from './domain/ports/password-generator.port';
import { PasswordHasher } from './domain/ports/password-hasher.port';
import { RefreshTokenFactory } from './domain/ports/refresh-token-factory.port';
import { DepartmentRepository } from './domain/ports/department-repository.port';
import { EmployeeQuery } from './domain/ports/employee-query.port';
import { UserProfileRepository } from './domain/ports/user-profile-repository.port';
import { RoleQuery } from './domain/ports/role-query.port';
import { RoleRepository } from './domain/ports/role-repository.port';
import { UserRepository } from './domain/ports/user-repository.port';
import { Argon2PasswordHasher } from './infrastructure/argon2-password-hasher';
import { CryptoRefreshTokenFactory } from './infrastructure/crypto-refresh-token.factory';
import {
    EnvAuthHttpSettings,
    EnvLoginThrottlerLimits,
} from './infrastructure/env-auth-http-settings';
import { EnvAuthSettings, parseTtlMs } from './infrastructure/env-auth-settings';
import { JwtAccessTokenService } from './infrastructure/jwt-access-token.service';
import { PasswordResetRequestQuery } from './infrastructure/password-reset-request.query';
import { PasswordResetRequestRepository } from './infrastructure/password-reset-request.repository';
import { RandomPasswordGenerator } from './infrastructure/random-password-generator';
import { RedisLoginAttemptStore } from './infrastructure/redis-login-attempt-store';
import { SlonikAuthSessionRepository } from './infrastructure/slonik-auth-session.repository';
import { SlonikDepartmentRepository } from './infrastructure/slonik-department.repository';
import { SlonikEmployeeQuery } from './infrastructure/slonik-employee.query';
import { SlonikUserProfileRepository } from './infrastructure/slonik-user-profile.repository';
import { SlonikRoleQuery } from './infrastructure/slonik-role.query';
import { SlonikRoleRepository } from './infrastructure/slonik-role.repository';
import { SlonikUserRepository } from './infrastructure/slonik-user.repository';
import { SystemClock } from './infrastructure/system-clock';
import { registerAuthErrorStatuses } from './interface/auth-error-status';
import { AuthHttpSettings } from './interface/auth-http.settings';
import { UserTransferController } from './interface/http/user-transfer.controller';
import { ExportUsersUseCase } from './application/export-users.use-case';
import { ImportUsersUseCase } from './application/import-users.use-case';
import { UserTransferExportQuery } from './domain/ports/user-transfer-export-query.port';
import { SlonikUserTransferExportQuery } from './infrastructure/slonik-user-transfer-export.query';
import { AuthController } from './interface/http/auth.controller';
import { JwtAuthGuard } from './interface/http/jwt-auth.guard';
import { LoginThrottlerGuard } from './interface/http/login-throttler.guard';
import { OriginGuard } from './interface/http/origin.guard';
import { PasswordChangeGuard } from './interface/http/password-change.guard';
import { RefreshCookieService } from './interface/http/refresh-cookie.service';
import { RolesGuard } from './interface/http/roles.guard';
import { UsersController } from './interface/http/users.controller';

@Injectable()
class RedisLifecycle implements OnApplicationShutdown {
    constructor(@Inject(AUTH_REDIS) private readonly client: Redis) {}

    async onApplicationShutdown(): Promise<void> {
        if (this.client.status === 'ready') await this.client.quit();
        else this.client.disconnect();
    }
}

@Module({
    imports: [PostgresModule],
    controllers: [
        AuthController,
        UsersController,
        AdminEmployeesController,
        AdminRolesController,
        AdminPasswordResetRequestsController,
        AdminDepartmentsController,
        AdminSeedPasswordsController,
        UserTransferController,
    ],
    providers: [
        LoginUseCase,
        RefreshSessionUseCase,
        LogoutUseCase,
        ChangePasswordUseCase,
        GetCurrentUserUseCase,
        FindActiveUserUseCase,
        ListActiveUsersUseCase,
        SeedDirectoryUseCase,
        ExportUsersUseCase,
        ImportUsersUseCase,
        { provide: UserTransferExportQuery, useClass: SlonikUserTransferExportQuery },
        ProvisionEmployee,
        ActiveAdminGuard,
        AccessScopeResolver,
        { provide: ACCESS_SCOPE_RESOLVER, useExisting: AccessScopeResolver },
        ListEmployeesUseCase,
        GetEmployeeUseCase,
        CreateEmployeeUseCase,
        UpdateEmployeeProfileUseCase,
        ReplaceEmployeeRolesUseCase,
        RoleAudit,
        CreateRoleUseCase,
        UpdateRoleUseCase,
        DeleteRoleUseCase,
        GetRoleUseCase,
        ListRolesUseCase,
        ListPermissionsUseCase,
        DismissEmployeeUseCase,
        RestoreEmployeeUseCase,
        ResetEmployeePasswordUseCase,
        ListOpenPasswordResetRequestsUseCase,
        RejectPasswordResetRequestUseCase,
        ClaimSeedPasswordsUseCase,
        SeedPasswordsGuard,
        {
            provide: SeedInputSourcePort,
            inject: [ConfigService],
            useFactory: (config: ConfigService<Env, true>): SeedInputSourcePort =>
                new SeedInputSource(config.get('AUTH_SEED_FILE', { infer: true })),
        },
        {
            provide: SeedPasswordVaultPort,
            inject: [ConfigService],
            useFactory: (config: ConfigService<Env, true>): SeedPasswordVaultPort =>
                new SeedPasswordVault(config.get('AUTH_SEED_PASSWORDS_FILE', { infer: true })),
        },
        ListDepartmentsUseCase,
        GetOrgPositionUseCase,
        ListOrgEmployeesUseCase,
        ListDepartmentMembersUseCase,
        CreateDepartmentUseCase,
        UpdateDepartmentUseCase,
        DeleteDepartmentUseCase,
        LoginThrottler,
        LoginThrottlerGuard,
        PasswordResetThrottlerGuard,
        SubmitPasswordResetRequestUseCase,
        { provide: PasswordResetRequestRepositoryPort, useClass: PasswordResetRequestRepository },
        { provide: PasswordResetRequestQueryPort, useClass: PasswordResetRequestQuery },
        OriginGuard,
        RolesGuard,
        RefreshCookieService,
        { provide: UserRepository, useClass: SlonikUserRepository },
        { provide: RoleRepository, useClass: SlonikRoleRepository },
        { provide: RoleQuery, useClass: SlonikRoleQuery },
        { provide: EmployeeQuery, useClass: SlonikEmployeeQuery },
        { provide: DepartmentRepository, useClass: SlonikDepartmentRepository },
        { provide: AdminLock, useClass: PgAdminLock },
        { provide: HierarchyQuery, useClass: SlonikHierarchyQuery },
        { provide: OrgStructureReaderPort, useClass: OrgStructureReader },
        { provide: UserProfileRepository, useClass: SlonikUserProfileRepository },
        { provide: AuthSessionRepository, useClass: SlonikAuthSessionRepository },
        { provide: PasswordHasher, useClass: Argon2PasswordHasher },
        { provide: RefreshTokenFactory, useClass: CryptoRefreshTokenFactory },
        { provide: PasswordGenerator, useClass: RandomPasswordGenerator },
        { provide: Clock, useClass: SystemClock },
        { provide: AuthSettings, useClass: EnvAuthSettings },
        { provide: AuthHttpSettings, useClass: EnvAuthHttpSettings },
        { provide: LoginThrottlerLimits, useClass: EnvLoginThrottlerLimits },
        {
            provide: AccessTokenService,
            inject: [ConfigService, Clock],
            useFactory: (config: ConfigService<Env, true>, clock: Clock): AccessTokenService =>
                new JwtAccessTokenService({
                    secret: config.get('JWT_SECRET', { infer: true }),
                    ttlSeconds: parseTtlMs(AUTH_CONFIG.base.accessTtl) / 1000,
                    clock,
                }),
        },
        {
            provide: AUTH_REDIS,
            inject: [ConfigService],
            useFactory: (config: ConfigService<Env, true>): Redis => {
                const client = new Redis({
                    host: config.get('REDIS_HOST', { infer: true }),
                    port: config.get('REDIS_PORT', { infer: true }),
                    password: config.get('REDIS_PASSWORD', { infer: true }),
                    db: config.get('REDIS_DB', { infer: true }),
                    lazyConnect: true,
                    commandTimeout: 1000,
                    maxRetriesPerRequest: 1,
                });
                const logger = new Logger('AuthRedis');
                client.on('error', (error: Error) => {
                    logger.error(error.message);
                });
                return client;
            },
        },
        RedisLifecycle,
        {
            provide: LoginAttemptStore,
            inject: [AUTH_REDIS],
            useFactory: (redis: Redis): LoginAttemptStore => new RedisLoginAttemptStore(redis),
        },
        // Deny by default: authentication first, then the forced password change check.
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: PasswordChangeGuard },
        // Active only where @Roles() is present; runs after authentication.
        { provide: APP_GUARD, useClass: RolesGuard },
    ],
    exports: [
        AccessTokenService,
        ACCESS_SCOPE_RESOLVER,
        FindActiveUserUseCase,
        RolesGuard,
        ListEmployeesUseCase,
        GetEmployeeUseCase,
        ListDepartmentsUseCase,
        GetOrgPositionUseCase,
        ListOrgEmployeesUseCase,
        ListDepartmentMembersUseCase,
    ],
})
export class AuthModule implements OnModuleInit {
    constructor(private readonly events: DomainEventRegistry) {}

    onModuleInit(): void {
        registerAuthErrorStatuses();
        registerAuthEvents(this.events);
    }
}
