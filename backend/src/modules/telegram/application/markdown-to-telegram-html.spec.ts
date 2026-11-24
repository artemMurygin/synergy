import { describe, expect, it } from 'vitest';
import { markdownToTelegramHtml } from './markdown-to-telegram-html';

describe('markdownToTelegramHtml', () => {
    it.each([
        ['**жирный**', '<b>жирный</b>'],
        ['__жирный__', '<b>жирный</b>'],
        ['*курсив* и _курсив_', '<i>курсив</i> и <i>курсив</i>'],
        ['~~зачёркнут~~', '<s>зачёркнут</s>'],
        ['`код`', '<code>код</code>'],
        ['## Заголовок', '<b>Заголовок</b>'],
        ['- один\n* два', '• один\n• два'],
        [
            '[портал](https://portal.example/a?b=1&c=2)',
            '<a href="https://portal.example/a?b=1&amp;c=2">портал</a>',
        ],
    ])('converts %j', (markdown, html) => {
        expect(markdownToTelegramHtml(markdown)).toBe(html);
    });

    it('escapes HTML special characters of plain text', () => {
        expect(markdownToTelegramHtml('a < b & c > d')).toBe('a &lt; b &amp; c &gt; d');
    });

    it('keeps the content of a code block as is', () => {
        expect(markdownToTelegramHtml('```\n**не жирный** <tag>\n```')).toBe(
            '<pre>**не жирный** &lt;tag&gt;</pre>',
        );
    });

    it('leaves underscores inside words alone', () => {
        expect(markdownToTelegramHtml('snake_case_name')).toBe('snake_case_name');
    });

    it('drops horizontal rules and collapses extra blank lines', () => {
        expect(markdownToTelegramHtml('раз\n\n---\n\n\nдва')).toBe('раз\n\nдва');
    });

    it('converts a task card of the agent', () => {
        const markdown =
            'Вот карточка задачи:\n\n**Задача 1**\n- Название: тест 1\n- Срок: 23.11.2026';
        expect(markdownToTelegramHtml(markdown)).toBe(
            'Вот карточка задачи:\n\n<b>Задача 1</b>\n• Название: тест 1\n• Срок: 23.11.2026',
        );
    });
});
