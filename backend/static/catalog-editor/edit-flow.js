/** Выполнение правки справочной сущности: статус сохранения, конфликт версии, откат строки. */

/**
 * `work` - запрос правки; `ui.track` показывает «Сохраняем…» и ошибки.
 * Конфликт версии: актуальная сущность из ответа попадает в `onEntity`, правка не применяется.
 * Прочие 409 (дубликат, «используется») - перечитываем список через `reload`, чтобы строки не врали.
 * Возвращает результат запроса или `undefined`, если правка не сохранена.
 */
export async function runEdit({ ui, work, onEntity, reload, onFieldErrors }) {
    try {
        return await ui.track(work);
    } catch (error) {
        if (error && error.name === 'ApiError' && error.status === 409) {
            if (error.code === 'CATALOG_EDIT_CONFLICT' && error.entity && onEntity) onEntity(error.entity);
            else if (reload) await reload();
        } else if (error && error.name === 'ApiError' && error.status === 400) {
            if (onFieldErrors) onFieldErrors(error.fieldErrors ?? {});
        } else if (reload) {
            await reload();
        }
        return undefined;
    }
}

/** Проверка `/impact` до правки: ошибка показывается тостом, без числа затронутых сохранять нельзя. */
export async function guard(ui, check) {
    try {
        return await check();
    } catch (error) {
        ui.handleError(error);
        return false;
    }
}
