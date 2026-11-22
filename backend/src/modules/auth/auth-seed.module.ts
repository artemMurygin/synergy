import { Module } from '@nestjs/common';
import { AppConfigModule } from '../../shared/config/app-config.module';
import { AppLoggerModule } from '../../shared/logger/app-logger.module';
import { OutboxModule } from '../../shared/outbox/outbox.module';
import { AuthModule } from './auth.module';

@Module({ imports: [AppConfigModule, AppLoggerModule, OutboxModule, AuthModule] })
export class AuthSeedModule {}
