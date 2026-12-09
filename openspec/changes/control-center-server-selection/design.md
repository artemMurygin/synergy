## Context

Мотивация описана в proposal.md (раздел Why), требования — в `specs/desktop-server-selection` и дельте `specs/desktop-auth-session`.

Текущее устройство `control-center`:
- `main/backend-config.ts` читает `CC_BACKEND_URL` один раз в `app.whenReady()`. Если адрес некорректен, бросает исключение, и `index.ts` показывает `dialog.showErrorBox` и завершает приложение.
- Адрес передаётся строкой в три места, которые создаются один раз: `AuthApiClient(backendUrl, fetch)` (через `createAuthService`), `installCcApi(backendUrl, auth)` (`protocol.handle('cc-api', …)`), `createNotificationsConnection(backendUrl, auth)` (socket.io из main).
- Renderer к серверу напрямую не ходит: все запросы, включая загрузку файлов (`lib/backend/xhr-upload`), идут через `cc-api://backend/...`. Значит, смена адреса касается только main.
- Мосты main ↔ renderer устроены как `preload/*-bridge.ts` (контракт и каналы) + `*-bridge-impl.ts` + `main/<feature>/*-ipc.ts`.
- UI Kit (`@synergy/ui-kit`) уже содержит экраны авторизации со слотом `footer` (`LoginForm`, `RestoringScreen`, `ConnectionError`). В MH строка сервера сделана локальным `manager-helper/src/shared/auth/ui/ServerLine.tsx`.

## Goals / Non-Goals

**Goals:**
- Один источник истины об адресе в main, который можно менять во время работы. Все потребители читают адрес из него при каждом обращении.
- Смена сервера атомарна для пользователя: проверка → завершение старой сессии → сохранение → переключение потребителей → экран входа.
- Общий вид строки сервера и диалога в UI Kit, без дублирования между CC и MH.

**Non-Goals:**
- Список «избранных» серверов или выпадающий выбор из пресетов.
- Смена адреса портала (`CC_PORTAL_URL`) и смена сервера из рабочего интерфейса после входа.
- Изменение поведения MH, кроме перехода на общий `ServerLine` из UI Kit.

## Decisions

### D1. `BackendEndpoint` — изменяемый holder адреса в main
Новый модуль `main/backend-endpoint/` хранит текущий адрес и даёт `get(): string`, `set(url)` и `onChange(listener)`. Его получают потребители вместо строки:
- `AuthApiClient` принимает `getBaseUrl: () => string` и читает адрес при каждом запросе;
- `forward()` в `cc-api-protocol.ts` читает адрес на каждый запрос;
- соединение уведомлений подписывается на `onChange`, закрывает старый socket и создаёт новый (см. D4).

Альтернатива — `app.relaunch()` после сохранения. Она проще, но теряет окно и состояние, ощутимо медленнее и противоречит требованию «без перезапуска». Вторая альтернатива — пересоздавать `AuthService` и протокол целиком. Но `protocol.handle` нельзя повторно зарегистрировать без `unhandle`, а подписки IPC держат ссылку на старый `AuthService`, так что пришлось бы переподписывать всё. Getter решает задачу локально.

### D2. Разрешение адреса — чистая функция
`resolveBackendUrl({ stored, env })` из `backend-config.ts` возвращает первый корректный http(s)-адрес по приоритету stored → env → default и больше не бросает исключение. Пропуск некорректного источника пишется в `console.warn` без самого адреса из env. Ветку `dialog.showErrorBox` для плохого `CC_BACKEND_URL` из `index.ts` убираем. Нормализация (`trim` и обрезка завершающих `/`) — отдельная функция `normalizeBackendUrl`, такая же по семантике, как в MH.

### D3. Хранение — JSON-файл в `userData`
`BackendUrlStore` читает и пишет `app.getPath('userData')/backend-settings.json` вида `{ "backendUrl": "<url>" }`. Запись атомарна (временный файл + `rename`). Если файл повреждён или содержит не строку, это считается «адрес не сохранён». Адрес не секрет, поэтому `safeStorage` не нужен. `electron-store` не добавляем: для одного поля зависимость избыточна.

### D4. Уведомления пересоздаются при смене адреса
У `NotificationsSocket` нет смены адреса, а переписывать его внутреннюю state-машину ради этого нецелесообразно. Вводим обёртку `createSwitchableNotifications(endpoint, factory)`. Она реализует тот же интерфейс `NotificationsSocket`, держит текущий socket и при `endpoint.onChange` делает `dispose()` старого и создаёт новый. Слушатели `onEvent` и `onConnectionState` регистрируются в обёртке и переносятся на новый socket. Поэтому `notifications-ipc` не меняется.

### D5. Сценарий смены — use case `ChangeBackendServer`
Порядок в `main/backend-endpoint/application/change-backend-server.ts`:
1. `normalizeBackendUrl` и проверка схемы. При ошибке — `{ ok: false, code: 'INVALID_URL' }`.
2. Если адрес совпадает с текущим — `{ ok: true, changed: false }` без побочных эффектов.
3. Проверка `GET <url>/health` через `net.fetch` с `AbortSignal.timeout(5000)`. Ответ не 2xx — `SERVER_ERROR` со статусом, сетевая ошибка или таймаут — `UNREACHABLE`.
4. `session.endSessionForServerChange()`: вызывает существующий `logout()` на старом адресе (best-effort, ошибка отзыва игнорируется) и переводит сессию в `unauthenticated` без предупреждения `warning`. Переход идёт через уже существующие события смены сессии, так что renderer очищает данные пользователя штатно (`useSessionReset`).
5. `store.save(url)` и `endpoint.set(url)`. Подписчики (уведомления) переключаются.

Если шаг 4 или 5 упал (не удалось удалить токен или записать файл), возвращается `{ ok: false, code: 'STORAGE_ERROR' }`. Причина пишется в лог main, адрес в `endpoint` не меняется. Если упал шаг 5, сессия уже завершена: это осознанная цена. Обратный порядок (сначала записать адрес) опаснее: при падении процесса между шагами следующий запуск отправил бы refresh-токен старого сервера на новый.

«По умолчанию» — метод `reset()`. Он вычисляет `resolveBackendUrl({ stored: null, env })`, при изменении адреса сначала завершает сессию, затем удаляет сохранённый адрес и применяет новый. Порядок и обработка `STORAGE_ERROR` такие же, как у `change`. Проверка `/health` для него не выполняется: адрес по умолчанию считается заведомо корректным, и пользователь должен иметь возможность вернуться к нему даже без сети.

Отзыв токена делается до переключения адреса (шаг 4 раньше шага 5), иначе refresh-токен ушёл бы на чужой сервер. Сам `/health` токены не получает.

### D6. IPC-контракт `server`
`preload/server-bridge.ts`:
- `getServer(): Promise<{ url: string; isDefault: boolean }>`
- `changeServer(url: string): Promise<ChangeServerResult>`
- `resetServer(): Promise<ChangeServerResult>`
- `ChangeServerResult = { ok: true; url: string; changed: boolean } | { ok: false; code: 'INVALID_URL' | 'UNREACHABLE' | 'SERVER_ERROR' | 'STORAGE_ERROR'; status?: number }`

Main проверяет аргумент: строка не длиннее 2048 символов. Тексты ошибок формирует renderer по `code` (`server-messages.ts`), как в `auth-messages.ts`. Отдельного события «адрес сменился» нет: renderer перечитывает `getServer()` после успешного `changeServer` или `resetServer`, а смену сессии получает существующим событием auth.

### D7. UI: `ServerLine` и `ServerAddressDialog` в UI Kit, контейнер в CC
- `ui-kit/src/auth/ServerLine.tsx` переносится из MH 1:1 (props `serverUrl` и `onChangeServer`), MH импортирует его из пакета.
- `ui-kit/src/auth/ServerAddressDialog.tsx` — презентационный диалог на `Dialog` из UI Kit. Props: `open`, `value`, `defaultUrl`, `pending`, `error`, `onChange`, `onSubmit`, `onReset`, `onOpenChange`. В нём поле «Адрес сервера», подсказка «При смене сервера нужно войти заново», кнопки «Сохранить» (основная), «По умолчанию», «Отмена».
- `control-center/src/renderer/src/features/server/` — фича-контейнер: `use-server.ts` (TanStack Query для `getServer`, mutation для `changeServer` и `resetServer`), `ServerSwitcher.tsx` (рендерит `ServerLine` и `ServerAddressDialog`), `server-messages.ts`. Фича экспортирует `ServerSwitcher` через `index.ts`.
- `AuthGate` передаёт `<ServerSwitcher />` в `footer` экранов `RestoringScreen`, `ConnectionError` и `LoginForm`. На экране входа footer состоит из `RateLimitBlock`, если есть лимит, и строки сервера. На экране обязательной смены пароля строки нет: сессия уже есть.

## Risks / Trade-offs

- [Запрос, начатый до смены, завершится на старом сервере и перепишет состояние] → `endSessionForServerChange` использует существующий `epoch` и `getSessionSignal()` в `AuthService`: обмены токенов старого epoch отбрасываются, сигнал сессии прерывает потоковые запросы. Тест на гонку restore ↔ смена сервера.
- [Пользователь указал сервер, который доступен, но не является нашим бэкендом (`/health` = 200)] → допустимо: вход вернёт ошибку, а адрес можно сменить на том же экране. Кнопка «По умолчанию» всегда доступна.
- [http-адрес передаёт пароль в открытом виде] → разрешено осознанно для локальной разработки, как в MH. В подсказке поля это не акцентируем, а прод-адрес по умолчанию — https.
- [Отзыв токена на недоступном старом сервере не выполнен] → токен удаляется локально. Сессия на сервере истечёт по сроку, как при выходе без связи.
- [`/health` исключён из метрик и логов бэкенда] → проверка не засоряет логи. Дополнительной нагрузки нет.

## Migration Plan

- Миграция данных не нужна. Без файла `backend-settings.json` поведение прежнее: `CC_BACKEND_URL` или прод.
- Единственное заметное изменение — некорректный `CC_BACKEND_URL` больше не останавливает приложение, вместо этого используется адрес по умолчанию. Отметить в README CC.
- Откат — возврат версии приложения. Оставшийся `backend-settings.json` старая версия игнорирует.
