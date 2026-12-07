import { WorkspaceError, WorkspaceErrorCode } from './errors';

export const ISOLATION_MODES = ['strict', 'soft'] as const;

export type IsolationMode = (typeof ISOLATION_MODES)[number];

export const IsolationMode = {
    of(raw: string): IsolationMode {
        const mode = ISOLATION_MODES.find((candidate) => candidate === raw);
        if (mode === undefined) {
            throw new WorkspaceError(
                WorkspaceErrorCode.InvalidSpec,
                `Режим изоляции должен быть strict или soft, получено «${raw}»`,
            );
        }
        return mode;
    },
} as const;
