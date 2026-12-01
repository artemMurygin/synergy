/**
 * Splits a people search query into words, so that the order of the first and last name does not
 * matter. «ё» is replaced with «е»: the searched text has to be normalized the same way.
 */
export function userSearchWords(query: string): string[] {
    return foldYo(query)
        .split(/\s+/)
        .filter((word) => word.length > 0);
}

export function foldYo(text: string): string {
    return text.normalize('NFC').replace(/ё/g, 'е').replace(/Ё/g, 'Е');
}
