import { describe, expect, it } from 'vitest';
import { ScriptRequest } from '../../domain/script-request';

const limits = { timeoutSec: 60, timeoutMaxSec: 180 };

describe('ScriptRequest', () => {
    it('принимает код и берёт таймаут по умолчанию', () => {
        const request = ScriptRequest.of({ code: 'console.log(1)' }, limits);
        expect(request.code).toBe('console.log(1)');
        expect(request.fileName).toBeNull();
        expect(request.timeoutSec).toBe(60);
    });

    it.each(['build.js', 'build.cjs', 'build.mjs'])('принимает файл %s', (fileName) => {
        expect(ScriptRequest.of({ fileName }, limits).fileName?.value).toBe(fileName);
    });

    it('отклоняет одновременно code и fileName', () => {
        expect(() => ScriptRequest.of({ code: 'x', fileName: 'a.js' }, limits)).toThrow(
            'ровно одно',
        );
    });

    it('отклоняет отсутствие code и fileName', () => {
        expect(() => ScriptRequest.of({}, limits)).toThrow('ровно одно');
    });

    it('отклоняет пустой код', () => {
        expect(() => ScriptRequest.of({ code: '  \n' }, limits)).toThrow('пустой');
    });

    it('отклоняет код длиннее 100000 символов, но принимает ровно 100000', () => {
        expect(() => ScriptRequest.of({ code: 'a'.repeat(100_001) }, limits)).toThrow('100000');
        expect(() => ScriptRequest.of({ code: 'a'.repeat(100_000) }, limits)).not.toThrow();
    });

    it('отклоняет не-JavaScript расширение', () => {
        expect(() => ScriptRequest.of({ fileName: 'build.py' }, limits)).toThrow('.js');
    });

    it('отклоняет путь вне папки', () => {
        expect(() => ScriptRequest.of({ fileName: '../a.js' }, limits)).toThrow(
            'путь вне рабочей папки',
        );
    });

    it('принимает timeoutSec до максимума и отклоняет больше', () => {
        expect(ScriptRequest.of({ code: 'x', timeoutSec: 180 }, limits).timeoutSec).toBe(180);
        expect(() => ScriptRequest.of({ code: 'x', timeoutSec: 181 }, limits)).toThrow('180');
        expect(() => ScriptRequest.of({ code: 'x', timeoutSec: 0 }, limits)).toThrow('180');
    });
});
