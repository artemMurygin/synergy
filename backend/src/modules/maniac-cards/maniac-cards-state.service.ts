import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { BadRequestException, Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { MANIAC_CARDS_STATE_FILE } from './maniac-cards.tokens';

export interface ManiacCardsState {
    statuses: Record<string, string>;
    checks: Record<string, Record<string, boolean>>;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

@Injectable()
export class ManiacCardsStateService implements OnModuleInit {
    private readonly logger = new Logger(ManiacCardsStateService.name);
    private state: ManiacCardsState = { statuses: {}, checks: {} };
    private writeQueue: Promise<void> = Promise.resolve();

    constructor(@Inject(MANIAC_CARDS_STATE_FILE) private readonly stateFile: string) {}

    async onModuleInit(): Promise<void> {
        try {
            const raw = await readFile(this.stateFile, 'utf8');
            const parsed: unknown = JSON.parse(raw);
            if (isPlainObject(parsed)) {
                this.state = {
                    statuses: isPlainObject(parsed.statuses)
                        ? (parsed.statuses as Record<string, string>)
                        : {},
                    checks: isPlainObject(parsed.checks)
                        ? (parsed.checks as Record<string, Record<string, boolean>>)
                        : {},
                };
            }
        } catch (err) {
            const code = (err as NodeJS.ErrnoException).code;
            if (code !== 'ENOENT') {
                this.logger.warn(`Failed to read state file ${this.stateFile}: ${String(err)}`);
            }
        }
    }

    getState(): ManiacCardsState {
        return {
            statuses: { ...this.state.statuses },
            checks: { ...this.state.checks },
        };
    }

    async updateStatus(key: string, status: string): Promise<void> {
        const cleanKey = typeof key === 'string' ? key.trim() : '';
        const cleanStatus = typeof status === 'string' ? status.trim() : '';
        if (cleanKey === '' || cleanStatus === '') {
            throw new BadRequestException('key and status are required');
        }
        if (cleanStatus === 'Не звонили') {
            Reflect.deleteProperty(this.state.statuses, cleanKey);
        } else {
            this.state.statuses[cleanKey] = cleanStatus;
        }
        await this.persist();
    }

    async updateCheck(key: string, index: number, checked: boolean): Promise<void> {
        const cleanKey = typeof key === 'string' ? key.trim() : '';
        if (cleanKey === '' || !Number.isInteger(index) || index < 0) {
            throw new BadRequestException('valid key and non-negative integer index are required');
        }
        const current = this.state.checks[cleanKey] ?? {};
        if (typeof checked !== 'boolean') {
            throw new BadRequestException('checked must be a boolean');
        }
        current[String(index)] = checked;
        this.state.checks[cleanKey] = current;
        await this.persist();
    }

    private persist(): Promise<void> {
        const snapshot = JSON.stringify(this.state, null, 2);
        const tmpFile = `${this.stateFile}.tmp`;
        this.writeQueue = this.writeQueue
            .catch(() => undefined)
            .then(async () => {
                await mkdir(dirname(this.stateFile), { recursive: true });
                await writeFile(tmpFile, snapshot, 'utf8');
                await rename(tmpFile, this.stateFile);
            });
        return this.writeQueue;
    }
}
