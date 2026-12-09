## 1. control-center main: адрес сервера — домен, разрешение, хранение
> track: control-center
> depends: —
> specs: desktop-server-selection → «Источник адреса сервера»; desktop-server-selection → «Нормализация и проверка введённого адреса»; desktop-server-selection → «Сохранение адреса между запусками»
> arch: Value Objects/BackendUrl; Entities/BackendEndpoint; Aggregates/BackendEndpoint; Services/resolveBackendUrl; Services/BackendUrlStorePort / BackendUrlStore
> files: control-center/src/main/backend-endpoint/domain/**, control-center/src/main/backend-endpoint/application/backend-url-store.port.ts, control-center/src/main/backend-endpoint/infrastructure/backend-url-store.ts, control-center/src/main/backend-config.ts, control-center/src/main/backend-config.test.ts
> frames: —

- [ ] 1.1 TDD: `BackendUrl.parse` убирает пробелы по краям и завершающие `/`, принимает только http/https и возвращает `null` для `test.example.ru`, `ftp://bad` и пустой строки. Тесты: control-center/src/main/backend-endpoint/domain/backend-url.test.ts. Реализация: domain/backend-url.ts. Готово, когда тесты green и `npm run typecheck` проходит
- [ ] 1.2 TDD: `BackendEndpoint.get/set/onChange`: `set` того же адреса возвращает `false` и не оповещает, новый адрес оповещает всех подписчиков, отписка работает. Тесты: domain/backend-endpoint.test.ts. Реализация: domain/backend-endpoint.ts
- [ ] 1.3 TDD: `resolveBackendUrl({ stored, env })` соблюдает приоритет stored → env → default, пропускает некорректные источники, не бросает исключений и возвращает `source`. Сценарии из спеки «Источник адреса сервера». Тесты: control-center/src/main/backend-config.test.ts (переписать тесты `getBackendUrl`). Реализация: control-center/src/main/backend-config.ts (`getBackendUrl` удалить, `getPortalUrl` не трогать)
- [ ] 1.4 TDD: `BackendUrlStore` на временной директории: `load` без файла и с повреждённым JSON возвращает `null`, `save` пишет атомарно (tmp + rename) и переживает повторное создание стора, `clear` без файла не падает. Тесты: infrastructure/backend-url-store.test.ts. Реализация: application/backend-url-store.port.ts, infrastructure/backend-url-store.ts

## 2. control-center main: auth, cc-api и уведомления читают изменяемый адрес
> track: control-center
> depends: 1
> specs: desktop-server-selection → «Применение нового адреса без перезапуска»; desktop-server-selection → «Завершение сессии при смене сервера»
> arch: Services/AuthApiClient; Services/cc-api-protocol; Services/createSwitchableNotifications; Entities/AuthService; Method Signatures/AuthService.endSessionForServerChange
> files: control-center/src/main/auth/infrastructure/auth-api-client.ts, control-center/src/main/auth/infrastructure/auth-api-client.test.ts, control-center/src/main/auth/auth-composition.ts, control-center/src/main/auth/application/auth-service.ts, control-center/src/main/auth/application/auth-service.test.ts, control-center/src/main/cc-api-protocol.ts, control-center/src/main/cc-api-protocol.test.ts, control-center/src/main/notifications/switchable-notifications.ts, control-center/src/main/notifications/switchable-notifications.test.ts
> frames: —

- [ ] 2.1 TDD: `AuthApiClient` принимает `getBaseUrl: () => string` и шлёт каждый запрос `/auth/*` на текущий адрес: после смены getter следующий `login` уходит на новый хост. `createAuthService` принимает getter. Тесты: auth/infrastructure/auth-api-client.test.ts. Реализация: auth-api-client.ts, auth-composition.ts
- [ ] 2.2 TDD: `AuthService.endSessionForServerChange()` вызывает `logout` на текущем адресе, игнорирует ошибку отзыва и переводит состояние в `unauthenticated` без `warning`. Обмен токенов, начатый до вызова (restore в процессе), после завершения не меняет состояние. Тесты: auth/application/auth-service.test.ts. Реализация: auth-service.ts
- [ ] 2.3 TDD: `forward`/`install` в `cc-api-protocol.ts` принимают `getBackendUrl: () => string` и читают адрес на каждый запрос: два запроса до и после смены getter уходят на разные хосты. Тесты: cc-api-protocol.test.ts (и при необходимости поправить cc-api-auth.integration.test.ts). Реализация: cc-api-protocol.ts
- [ ] 2.4 TDD: `createSwitchableNotifications({ endpoint, create })` реализует `NotificationsSocket`. На `endpoint.onChange` выполняет `dispose()` старого socket и `create(newUrl)` нового, слушатели `onEvent`/`onConnectionState` продолжают получать события от нового socket, `dispose()` обёртки отписывается от endpoint. Тесты: notifications/switchable-notifications.test.ts. Реализация: notifications/switchable-notifications.ts

## 3. control-center main: use case смены сервера, IPC и сборка
> track: control-center
> depends: 1, 2
> specs: desktop-server-selection → «Нормализация и проверка введённого адреса»; desktop-server-selection → «Сохранение адреса между запусками»; desktop-server-selection → «Завершение сессии при смене сервера»; desktop-server-selection → «Источник адреса сервера»
> arch: Services/ChangeBackendServer; Services/ServerHealthPort / ServerHealthClient; Services/SessionTerminatorPort; Services/server-ipc; Services/backend-endpoint-composition; Value Objects/ChangeServerResult; Method Signatures/ChangeBackendServer.change; Method Signatures/ChangeBackendServer.reset; Method Signatures/ChangeBackendServer.getCurrent; Method Signatures/registerServerIpc
> files: control-center/src/main/backend-endpoint/application/**, control-center/src/main/backend-endpoint/infrastructure/server-health-client.ts, control-center/src/main/backend-endpoint/infrastructure/server-health-client.test.ts, control-center/src/main/backend-endpoint/interface/**, control-center/src/main/backend-endpoint/backend-endpoint-composition.ts, control-center/src/main/index.ts, control-center/src/preload/server-bridge.ts
> frames: —

- [ ] 3.1 TDD: `ServerHealthClient.check(url)` выполняет `GET <url>/health` с таймаутом 5 с: 2xx → `{ ok: true }`, 503 → `SERVER_ERROR` со `status: 503`, сетевая ошибка или таймаут → `UNREACHABLE`. Тесты: infrastructure/server-health-client.test.ts (fake fetch, fake timers). Реализация: application/server-health.port.ts, infrastructure/server-health-client.ts
- [ ] 3.2 TDD: `ChangeBackendServer.change(raw)` и `reset()` по design D5. Некорректный адрес → `INVALID_URL` без запроса к серверу. Тот же адрес → `changed: false` без побочных эффектов. Неудачная проверка → ошибка, store и endpoint не тронуты, сессия не завершена. Успех проходит порядок endSession → save → set (проверить порядок вызовов). `reset` очищает store, применяет `resolveBackendUrl(null, env)` без health и завершает сессию только при изменении. `getCurrent().isDefault` верен. Тесты: application/change-backend-server.test.ts. Реализация: application/change-backend-server.ts, application/session-terminator.port.ts
- [ ] 3.3 TDD: `registerServerIpc` регистрирует `server:get`/`server:change`/`server:reset`, отклоняет не-строку и строку длиннее 2048 символов как `INVALID_URL`, возвращает сериализуемый `ChangeServerResult`. Контракт и каналы — в `preload/server-bridge.ts`. Тесты: interface/server-ipc.test.ts. Реализация: interface/server-ipc.ts, preload/server-bridge.ts
- [ ] 3.4 Сборка в `main/index.ts`: `createBackendEndpointModule` (store в `userData`, `resolveBackendUrl` при старте, `net.fetch`) → getter в auth, `installCcApi`, `createSwitchableNotifications`. Убрать ветку `dialog.showErrorBox` для плохого `CC_BACKEND_URL`. Без тестов: composition root без логики, поведение покрыто 1.x–3.3. Проверка: `npm run typecheck`, приложение запускается с `CC_BACKEND_URL=ftp://bad` и открывает экран входа

## 4. ui-kit: `ServerLine` и `ServerAddressDialog`
> track: ui-kit
> depends: —
> specs: desktop-auth-session → «Экран входа»; desktop-server-selection → «Нормализация и проверка введённого адреса»
> arch: UI-компоненты/ServerLine; UI-компоненты/ServerAddressDialog
> files: ui-kit/src/auth/ServerLine.tsx, ui-kit/src/auth/ServerLine.test.tsx, ui-kit/src/auth/ServerAddressDialog.tsx, ui-kit/src/auth/ServerAddressDialog.test.tsx, ui-kit/src/index.ts
> frames: RApj2, Q7wn7A, hlXSJ

- [ ] 4.1 TDD: `ServerLine` перенесён из MH в `ui-kit/src/auth/` и экспортирован из `index.ts`: показывает адрес без схемы и вызывает `onChangeServer` по «Изменить». Тесты: ui-kit/src/auth/ServerLine.test.tsx. Сверка со слотом `Server Line` во фрейме `RApj2`
- [ ] 4.2 TDD: `ServerAddressDialog` на `Dialog` из UI Kit: заголовок «Сервер», поясняющий текст, поле «Адрес сервера» с подсказкой «При смене сервера нужно войти заново. По умолчанию — <defaultUrl без схемы>», кнопки «По умолчанию», «Отмена», «Сохранить». Enter и «Сохранить» вызывают `onSubmit`. При `error` показывается `AuthAlert` над полем и поле получает красную обводку. При `pending` «Сохранить» показывает «Проверяем…», а поле и кнопки недоступны. Тесты: ui-kit/src/auth/ServerAddressDialog.test.tsx. Вёрстка по фреймам `Q7wn7A` (ввод) и `hlXSJ` (ошибка), сверка с макетом в этой же задаче

## 5. manager-helper: переход на `ServerLine` из UI Kit
> track: manager-helper
> depends: 4
> specs: desktop-auth-session → «Экран входа»
> arch: UI-компоненты/ServerLine
> files: manager-helper/src/shared/auth/ui/ServerLine.tsx, manager-helper/src/shared/auth/ui/AuthGate.tsx
> frames: —

- [ ] 5.1 `AuthGate` MH импортирует `ServerLine` из `@synergy/ui-kit`, локальный `ServerLine.tsx` удалён. Без новых тестов: поведение не меняется, его покрывают существующие тесты. Проверка: `npx vitest run src/shared/auth`, `npm run typecheck` и `npm run lint` в manager-helper зелёные

## 6. control-center renderer: фича `server` и подключение в `AuthGate`
> track: control-center
> depends: 3, 4
> specs: desktop-auth-session → «Экран входа»; desktop-server-selection → «Нормализация и проверка введённого адреса»; desktop-server-selection → «Смена адреса только до входа»; desktop-server-selection → «Завершение сессии при смене сервера»
> arch: Features/features/server; Pages/Экраны авторизации (AuthGate, existing); Pages/Диалог смены сервера; UI-компоненты/ServerSwitcher; Hooks/serverQueryOptions; Hooks/useServer; Hooks/serverErrorText
> files: control-center/src/preload/server-bridge-impl.ts, control-center/src/preload/server-bridge-impl.test.ts, control-center/src/preload/index.ts, control-center/src/preload/index.d.ts, control-center/src/renderer/src/features/server/**, control-center/src/renderer/src/features/auth/AuthGate.tsx, control-center/src/renderer/src/features/auth/AuthGate.test.tsx
> frames: t9kvO, hbscS, NrJRG, Ve1Q7

- [ ] 6.1 TDD: `createServerBridge(ipcRenderer)` вызывает каналы `server:*` и подключается в `window.api.server`, типы в `index.d.ts`. Тесты: preload/server-bridge-impl.test.ts. Реализация: preload/server-bridge-impl.ts, preload/index.ts, preload/index.d.ts
- [ ] 6.2 TDD: `serverQueryOptions`, `useServer` и `serverErrorText`: тексты ошибок по коду точно как в спеке («Адрес должен начинаться с http:// или https://», «Сервер ответил ошибкой 503», «Не удалось подключиться к серверу»), после успеха `['server']` инвалидируется. Тесты: features/server/use-server.test.tsx, features/server/server-messages.test.ts. Реализация: server.api.ts, use-server.ts, server-messages.ts
- [ ] 6.3 TDD: `ServerSwitcher`: строка показывает текущий адрес, «Изменить» открывает диалог с текущим адресом в поле. Успешное сохранение закрывает диалог, ошибка оставляет его открытым с текстом. «По умолчанию» вызывает `reset`, «Отмена» закрывает без изменений. Публичный API — `index.ts`. Тесты: features/server/ServerSwitcher.test.tsx. Вёрстка по фреймам `NrJRG` и `Ve1Q7`, сверка с макетом в этой же задаче
- [ ] 6.4 TDD: `AuthGate` передаёт `ServerSwitcher` в `footer` `RestoringScreen`, `ConnectionError` и `LoginForm` (на входе — вместе с `RateLimitBlock`, если есть лимит). На `ChangePasswordDialog` и в рабочем интерфейсе строки нет. Тесты: features/auth/AuthGate.test.tsx. Вёрстка по фреймам `t9kvO` и `hbscS`, сверка с макетом через `electron-stagewright` в этой же задаче

## 7. Интеграционная проверка и документация
> track: integration
> depends: 3, 5, 6
> specs: desktop-server-selection → «Применение нового адреса без перезапуска»; desktop-server-selection → «Завершение сессии при смене сервера»; desktop-server-selection → «Сохранение адреса между запусками»
> arch: Services/backend-endpoint-composition
> files: control-center/src/main/backend-endpoint/server-switch.integration.test.ts, control-center/README.md, control-center/CLAUDE.md
> frames: —

- [ ] 7.1 TDD: интеграционный тест main на двух локальных `node:http` серверах (по образцу `cc-api-auth.integration.test.ts`). Вход на сервере A, затем `server:change(B)`: на A пришёл `POST /auth/logout`, состояние `unauthenticated`, следующий `login` и запрос `cc-api://backend/...` уходят на B, файл `backend-settings.json` содержит B. Тесты: control-center/src/main/backend-endpoint/server-switch.integration.test.ts
- [ ] 7.2 Документация, без тестов: раздел «Сервер» в `control-center/README.md` (приоритет stored → `CC_BACKEND_URL` → прод, где лежит `backend-settings.json`, некорректный `CC_BACKEND_URL` больше не останавливает запуск) и строка про `main/backend-endpoint/` в `control-center/CLAUDE.md`
- [ ] 7.3 Сквозная проверка вручную через `electron-stagewright`: запуск с локальным бэкендом, смена на `http://localhost:3000` с экрана входа, вход, перезапуск (адрес сохранился), «По умолчанию». Затем полный `npm test` и `npm run typecheck` в control-center, ui-kit и manager-helper

## 8. Code review
> track: review
> depends: 1, 2, 3, 4, 5, 6, 7

- [ ] 8.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [ ] 8.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная
