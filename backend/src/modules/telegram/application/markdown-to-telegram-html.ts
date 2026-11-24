import { escapeHtml } from './bot-replies';

const FENCE = /```[^\n`]*\n?([\s\S]*?)```/g;
const INLINE_CODE = /`([^`\n]+)`/g;
const LINK = /\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g;
const BOLD = /\*\*(?=\S)([^\n]*?\S)\*\*|__(?=\S)([^\n]*?\S)__/g;
const ITALIC = /(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*(?!\w)|(^|[^\w])_(?=\S)([^_\n]*?\S)_(?!\w)/g;
const STRIKE = /~~(?=\S)([^\n]*?\S)~~/g;
const HEADING = /^ {0,3}#{1,6}\s+(.+?)\s*#*\s*$/gm;
const BULLET = /^(\s*)[-*+]\s+/gm;
const QUOTE = /^&gt;\s?/gm;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/gm;
const PLACEHOLDER = /\uE000(\d+)\uE000/g;
const EXTRA_BLANK_LINES = /\n{3,}/g;

/**
 * Turns the Markdown of an agent answer into the HTML subset Telegram understands. Telegram has
 * no headings, lists or tables, so headings become bold lines and list markers become bullets.
 */
export function markdownToTelegramHtml(markdown: string): string {
    const protectedParts: string[] = [];
    const protect = (html: string): string => {
        protectedParts.push(html);
        return `\uE000${String(protectedParts.length - 1)}\uE000`;
    };

    let text = markdown.replace(FENCE, (_match, code: string) =>
        protect(`<pre>${escapeHtml(code.replace(/\n$/, ''))}</pre>`),
    );
    text = text.replace(INLINE_CODE, (_match, code: string) =>
        protect(`<code>${escapeHtml(code)}</code>`),
    );
    text = escapeHtml(text);
    text = text.replace(LINK, (_match, label: string, href: string) =>
        protect(`<a href="${href}">${label}</a>`),
    );
    text = text
        .replace(RULE, '')
        .replace(HEADING, '<b>$1</b>')
        .replace(BULLET, '$1• ')
        .replace(QUOTE, '')
        .replace(BOLD, (_match, star: string | undefined, under: string | undefined) => {
            return `<b>${star ?? under ?? ''}</b>`;
        })
        .replace(STRIKE, '<s>$1</s>')
        .replace(
            ITALIC,
            (
                _match,
                starLead: string | undefined,
                star: string | undefined,
                underLead: string | undefined,
                under: string | undefined,
            ) => `${starLead ?? underLead ?? ''}<i>${star ?? under ?? ''}</i>`,
        );
    text = text.replace(
        PLACEHOLDER,
        (_match, index: string) => protectedParts[Number(index)] ?? '',
    );
    return text.replace(EXTRA_BLANK_LINES, '\n\n').trim();
}
