import type { WorkspaceChanges } from './workspace-snapshot';

export interface ScriptResultInput {
    exitCode: number | null;
    /** Объединённый stdout и stderr. */
    output: string;
    /** Раннер уже отбросил часть вывода. */
    truncated?: boolean;
    timedOut: boolean;
    durationMs: number;
    changes: WorkspaceChanges;
    outputMaxChars: number;
    rolledBack?: boolean;
}

/** Итог запуска скрипта для агента; длинный вывод режется до головы и хвоста. */
export class ScriptResult {
    private constructor(
        readonly exitCode: number | null,
        readonly output: string,
        readonly truncated: boolean,
        readonly timedOut: boolean,
        readonly durationMs: number,
        readonly changes: WorkspaceChanges,
        readonly rolledBack: boolean | undefined,
    ) {
        Object.freeze(this);
    }

    static of(input: ScriptResultInput): ScriptResult {
        const { output, outputMaxChars } = input;
        let text = output;
        let truncated = input.truncated ?? false;
        if (output.length > outputMaxChars) {
            const head = Math.floor(outputMaxChars / 2);
            const tail = outputMaxChars - head;
            const omitted = output.length - outputMaxChars;
            text = `${output.slice(0, head)}\n... пропущено ${String(omitted)} символов ...\n${output.slice(output.length - tail)}`;
            truncated = true;
        }
        return new ScriptResult(
            input.exitCode,
            text,
            truncated,
            input.timedOut,
            input.durationMs,
            input.changes,
            input.rolledBack,
        );
    }

    withRollback(changes: WorkspaceChanges): ScriptResult {
        return new ScriptResult(
            this.exitCode,
            this.output,
            this.truncated,
            this.timedOut,
            this.durationMs,
            changes,
            true,
        );
    }

    toText(): string {
        const { created, modified, deleted, rejected } = this.changes;
        const lines = [
            `exitCode: ${this.exitCode === null ? 'нет (процесс прерван)' : String(this.exitCode)}`,
            `timedOut: ${this.timedOut ? 'да' : 'нет'}`,
            `durationMs: ${String(this.durationMs)}`,
            `truncated: ${this.truncated ? 'да' : 'нет'}`,
            `created: ${list(created)}`,
            `modified: ${list(modified)}`,
            `deleted: ${list(deleted)}`,
            `rejected: ${rejected.length === 0 ? '-' : rejected.map((r) => `${r.name} (${r.kind})`).join(', ')}`,
        ];
        if (this.rolledBack === true) lines.push('rolledBack: да (изменения откачены)');
        lines.push('output:', this.output.length === 0 ? '(пусто)' : this.output);
        return lines.join('\n');
    }
}

function list(names: string[]): string {
    return names.length === 0 ? '-' : names.join(', ');
}
