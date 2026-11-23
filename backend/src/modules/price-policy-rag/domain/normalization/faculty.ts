/**
 * Факультет без адреса (D7, D10): текст до первого « м. » или « г. » (регистр не важен), обрезанный.
 * По нему программа сопоставляется с проектом «Квалификация» и пишется строка «Факультет:» в summary.
 * Само поле `programs.faculty` хранится как в источнике.
 */
export function facultyWithoutAddress(raw: string): string {
    const lower = raw.toLowerCase();
    const cuts = [' м. ', ' г. ']
        .map((marker) => lower.indexOf(marker))
        .filter((index) => index >= 0);
    return (cuts.length > 0 ? raw.slice(0, Math.min(...cuts)) : raw).trim();
}
