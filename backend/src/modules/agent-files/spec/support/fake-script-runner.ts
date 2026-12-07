import {
    ScriptRunnerPort,
    type ScriptRunInput,
    type ScriptRunOutput,
} from '../../domain/ports/script-runner.port';

/** Двойник раннера: возвращает заданный итог, может выполнить действие «скрипта» над двойником папки. */
export class FakeScriptRunner extends ScriptRunnerPort {
    readonly calls: ScriptRunInput[] = [];
    output: ScriptRunOutput = {
        exitCode: 0,
        stdoutStderr: '',
        truncatedChars: 0,
        timedOut: false,
        durationMs: 5,
    };
    /** Побочный эффект «скрипта» (создать файл, симлинк и т.п.). */
    onRun: (input: ScriptRunInput) => void | Promise<void> = () => undefined;
    failWith: Error | null = null;

    async run(input: ScriptRunInput): Promise<ScriptRunOutput> {
        this.calls.push(input);
        await this.onRun(input);
        if (this.failWith !== null) throw this.failWith;
        return this.output;
    }
}
