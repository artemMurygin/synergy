import { Controller, Get, Inject } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { HealthCheck, HealthCheckResult, HealthCheckService } from '@nestjs/terminus';
import { DatabasePool } from 'slonik';
import { PG_POOL } from '../../database/postgres/database.constants';
import { Public } from '../../modules/auth/interface/http/decorators';

@ApiTags('health')
@Public()
@Controller('health')
export class HealthController {
    constructor(
        private readonly health: HealthCheckService,
        @Inject(PG_POOL) private readonly pg: DatabasePool,
    ) {}

    @Get()
    @HealthCheck()
    check(): Promise<HealthCheckResult> {
        return this.health.check([
            () => {
                return { postgres: { status: 'up' as const } };
            },
        ]);
    }
}
