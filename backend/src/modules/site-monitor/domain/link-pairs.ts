export interface PageLink {
    text: string;
    href: string;
}

export interface LinkPair {
    text: string;
    old: string;
    new: string;
}

export interface LinkPairs {
    pairs: LinkPair[];
    removed: PageLink[];
    added: PageLink[];
}

export const LinkPairs = {
    /**
     * Пара — удалённая и добавленная ссылка с одинаковым текстом и разными адресами
     * (один к одному, по порядку); остаток остаётся в removed / added.
     */
    from(links: { removed: PageLink[]; added: PageLink[] }): LinkPairs {
        const pairs: LinkPair[] = [];
        const removed: PageLink[] = [];
        const usedAdded = new Set<number>();

        for (const gone of links.removed) {
            const match = links.added.findIndex(
                (candidate, index) =>
                    !usedAdded.has(index) &&
                    candidate.text === gone.text &&
                    candidate.href !== gone.href,
            );
            if (match === -1) {
                removed.push(gone);
                continue;
            }
            usedAdded.add(match);
            pairs.push({ text: gone.text, old: gone.href, new: links.added[match].href });
        }

        const added = links.added.filter((_, index) => !usedAdded.has(index));
        return { pairs, removed, added };
    },
};
