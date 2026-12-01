/**
 * Ссылка на карточку звонка в веб-интерфейсе VocalAI; чистая функция, без обращения к VocalAI API.
 * Без `spaceId` маршрут не построить, поэтому результат `null`.
 */
export function buildCallUrl(
    baseUrl: string,
    spaceId: string | null,
    projectId: string,
    callId: string,
): string | null {
    if (spaceId === null) return null;
    const base = baseUrl.replace(/\/+$/, '');
    const [space, project, call] = [spaceId, projectId, callId].map(encodeURIComponent);
    return `${base}/space/${space}/project/${project}/calls/${call}`;
}
