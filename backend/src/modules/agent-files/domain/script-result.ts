import type { WorkspaceChanges } from './workspace-snapshot';

export interface ScriptResultInput {
    exitCode: number | null;
    /** Объединённый stdout и stderr. */
    output: string;
    /** Сколько символов уже отброшено раннером до передачи сюда. */
    truncatedChars?: number;
    timedOut: boolean;
    durationMs: number;
    changes: WorkspaceChanges;
    outputMaxChars: number;
}

/** Итог запуска скрипта для агента; длинный вывод режется до начала и конца. */
export class ScriptResult {
    private constructor(
        readonly exitCode: number | null,
        readonly output: string,
        readonly truncatedChars: number,
        readonly timedOut: boolean,
        readonly durationMs: number,
        readonly changes: WorkspaceChanges,
    ) {
        Object.freeze(this);
    }

    static of(input: ScriptResultInput): ScriptResult {
        const { output, outputMaxChars } = input;
        let text = output;
        let omitted = 0;
        if (output.length > outputMaxChars) {
            const head = Math.floor(outputMaxChars / 2);
            const tail = outputMaxChars - head;
            omitted = output.length - outputMaxChars;
            text = `${output.slice(0, head)}\n... пропущено ${String(omitted)} символов ...\n${output.slice(output.length - tail)}`;
        }
        return new ScriptResult(
            input.exitCode,
            text,
            omitted + (input.truncatedChars ?? 0),
            input.timedOut,
            input.durationMs,
            input.changes,
        );
    }
}
