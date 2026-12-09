## 1. control-center main: состояние обновления и `UpdateController`
> track: control-center
> depends: —
> specs: desktop-app-update → «Проверка обновлений»; desktop-app-update → «Предложение обновиться»; desktop-app-update → «Загрузка с прогрессом и перезапуск»; desktop-app-update → «Отложенное обновление»; desktop-app-update → «Ошибка загрузки после согласия»; desktop-app-update → «Журнал обновлений»
> arch: Entities/UpdateController; Aggregates/AppUpdate; Value Objects/UpdateState; Value Objects/DownloadProgress; Value Objects/UpdateStateView; Services/UpdaterPort; Services/ClockPort; Services/AutoUpdateLoggerPort; Method Signatures/UpdateController.start; Method Signatures/UpdateController.check; Method Signatures/UpdateController.accept; Method Signatures/UpdateController.postpone; Method Signatures/UpdateController.retry; Method Signatures/UpdateController.dismissError; Method Signatures/UpdateController.restartNow; Method Signatures/toView
> files: control-center/src/main/auto-update/domain/**, control-center/src/main/auto-update/application/**, control-center/src/preload/update-bridge.ts
> frames: —

- [x] 1.1 TDD: `DownloadProgress` ограничивает процент диапазоном 0–100 и округляет его. `toView(state, currentVersion)` даёт `available{version, currentVersion}`, `downloading{…}` только для foreground, `ready{version, restartAt}` для `downloaded(foreground)`, `failed{version}`; фоновые режимы, `checking`, `installing` → `idle`. Тип `UpdateStateView` — в `preload/update-bridge.ts`. Тесты: control-center/src/main/auto-update/domain/update-state.test.ts. Реализация: domain/update-state.ts. Готово, когда тесты green и `npm run typecheck` проходит
- [x] 1.2 TDD: проверка в `UpdateController` с fake `UpdaterPort` и fake `ClockPort`: `start()` сразу запускает проверку и ставит интервал 4 ч. `check()` из не-`idle` (загрузка, скачано) — no-op. Найдена версия → `available`. Версия из `decided` → сразу `downloading(background)` без окна. Новая версия после «Позже» → снова `available`. `notAvailable` и ошибка проверки → `idle` с записью в лог. Тесты: application/update-controller.check.test.ts. Реализация: application/update-controller.ts, application/updater.port.ts, application/clock.port.ts, application/logger.port.ts
- [x] 1.3 TDD: решения пользователя. `accept()` → `downloading(foreground)` и один вызов `downloadUpdate()`, повторный `accept()` — no-op. Прогресс обновляет состояние. `downloaded` в foreground → `restartAt = now + 5 с`, по таймеру `quitAndInstall()` ровно один раз, `restartNow()` вызывает его сразу и снимает таймер. `postpone()` → `downloading(background)`, после `downloaded` установки нет (ждём выхода). Решения пишутся в лог. Тесты: application/update-controller.flow.test.ts. Реализация: application/update-controller.ts
- [x] 1.4 TDD: ошибки загрузки. В foreground → `failed`; `retry()` → снова `downloading(foreground)` + `downloadUpdate()`; `dismissError()` → `idle`, версия в `decided`, следующая проверка качает в фоне без окна. В background → `idle` и лог, без `failed`. `dispose()` снимает интервал и таймер. Тесты: application/update-controller.errors.test.ts. Реализация: application/update-controller.ts

## 2. control-center main: адаптер `electron-updater`, IPC и сборка
> track: control-center
> depends: 1
> specs: desktop-app-update → «Проверка обновлений»; desktop-app-update → «Загрузка с прогрессом и перезапуск»; desktop-app-update → «Журнал обновлений»
> arch: Services/ElectronUpdaterAdapter; Services/update-ipc; Services/auto-update-composition; Services/auto-update.ts; Method Signatures/registerUpdateIpc; Method Signatures/UpdaterPort.on*
> files: control-center/src/main/auto-update/infrastructure/**, control-center/src/main/auto-update/interface/**, control-center/src/main/auto-update/auto-update-composition.ts, control-center/src/main/auto-update/auto-update.ts, control-center/src/main/auto-update/auto-update.test.ts, control-center/src/main/index.ts, control-center/src/preload/update-bridge.ts
> frames: —

- [x] 2.1 TDD: `ElectronUpdaterAdapter` на fake `autoUpdater` ставит `autoDownload = false` и `autoInstallOnAppQuit = true`, переводит `update-available`/`update-not-available`/`download-progress`/`update-downloaded`/`error` в события `UpdaterPort` (версия из `info.version`, прогресс из `percent/transferred/total`), `checkForUpdates`/`downloadUpdate` проводит ошибки в `onError`, а не в unhandled rejection. Тесты: infrastructure/electron-updater-adapter.test.ts. Реализация: infrastructure/electron-updater-adapter.ts
- [x] 2.2 TDD: `registerUpdateIpc` регистрирует `update:getState/accept/postpone/retry/dismissError/restartNow` и вызывает методы контроллера. Смена состояния рассылается `update:stateChanged` во все окна как `toView(…)`. Прогресс — не чаще раза в 250 мс (fake timers), смена статуса уходит сразу. Отписка снимает подписку. Каналы — в `preload/update-bridge.ts`. Тесты: interface/update-ipc.test.ts. Реализация: interface/update-ipc.ts
- [x] 2.3 Сборка: `installAutoUpdateForApp({ ipcMain, getWindows })` в `auto-update-composition.ts` создаёт адаптер, `systemClock`, `createFileLogger`, контроллер и IPC, вызывает `start()`, `dispose()` в `before-quit`. В `index.ts` IPC регистрируется всегда (в dev контроллер не стартует, `getState` → `idle`), проверка — только при `app.isPackaged`. Старые `auto-update.ts` и `auto-update.test.ts` удалить. Без тестов: composition root без логики, поведение покрыто 1.x и 2.1–2.2. Проверка: `npm run typecheck`, `npx vitest run src/main`

## 3. ui-kit: `UpdateAvailableDialog` и `UpdateProgressToast`
> track: ui-kit
> depends: —
> specs: desktop-app-update → «Предложение обновиться»; desktop-app-update → «Загрузка с прогрессом и перезапуск»; desktop-app-update → «Ошибка загрузки после согласия»
> arch: UI-компоненты/UpdateAvailableDialog; UI-компоненты/UpdateProgressToast
> files: ui-kit/src/update/**, ui-kit/src/index.ts
> frames: U8I6G, k4cQh, m8dgPR, RnE84

- [x] 3.1 TDD: `UpdateAvailableDialog` на `Dialog` UI Kit: заголовок «Доступно обновление», текст «Вышла версия {version}. У вас {currentVersion}.» и пояснение про перезапуск и «Позже», кнопки «Позже» и «Обновить». Esc и крестик вызывают `onPostpone`. Тесты: ui-kit/src/update/UpdateAvailableDialog.test.tsx. Вёрстка по фрейму `U8I6G`, сверка с макетом в этой же задаче
- [x] 3.2 TDD: `UpdateProgressToast` в вариантах `downloading` (полоса прогресса с `role="progressbar"` и `aria-valuenow`, строка пояснения, без закрытия), `ready` (пояснение, действие), `error` (пояснение, действие, закрытие). Карточка фиксирована у нижнего правого угла, `role="status"`, `aria-live="polite"`. Экспорт обоих компонентов из `index.ts`. Тесты: ui-kit/src/update/UpdateProgressToast.test.tsx. Вёрстка по фреймам `k4cQh`, `m8dgPR`, `RnE84`, сверка с макетом в этой же задаче

## 4. control-center renderer: фича `app-update`
> track: control-center
> depends: 2, 3
> specs: desktop-app-update → «Предложение обновиться»; desktop-app-update → «Загрузка с прогрессом и перезапуск»; desktop-app-update → «Ошибка загрузки после согласия»
> arch: Features/features/app-update; Pages/Окно «Доступно обновление»; Pages/Тост загрузки обновления; UI-компоненты/UpdateGate; Hooks/useUpdateState; Hooks/useCountdown
> files: control-center/src/preload/update-bridge-impl.ts, control-center/src/preload/update-bridge-impl.test.ts, control-center/src/preload/index.ts, control-center/src/preload/index.d.ts, control-center/tsconfig.web.json, control-center/src/renderer/src/features/app-update/**, control-center/src/renderer/src/App.tsx, control-center/src/renderer/src/App.test.tsx
> frames: B5RFv, U8I6G, D1FD4x, h9S3h, k4cQh, m8dgPR, RnE84

- [x] 4.1 TDD: `createUpdateBridge(ipcRenderer)` вызывает каналы `update:*`, `onStateChanged` подписывается на `update:stateChanged` и возвращает отписку. Подключение в `window.api.update`, типы в `index.d.ts` (при необходимости — файлы в `tsconfig.web.json`). Тесты: preload/update-bridge-impl.test.ts. Реализация: preload/update-bridge-impl.ts, preload/index.ts, preload/index.d.ts
- [x] 4.2 TDD: `useUpdateState` читает `getState()` при монтировании и обновляется по `onStateChanged`, отписывается при размонтировании. `useCountdown(restartAt)` возвращает целые секунды до `restartAt` (не меньше 0), тикает раз в секунду (fake timers). Тесты: features/app-update/use-update-state.test.tsx, features/app-update/use-countdown.test.ts. Реализация: use-update-state.ts, use-countdown.ts, update.api.ts
- [x] 4.3 TDD: `UpdateGate` по состоянию: `available` → окно с версиями, «Обновить» и «Позже» вызывают `accept`/`postpone`; `downloading` → тост «Загрузка обновления {version}» с «{percent}% · {transferred} из {total}» (`formatSize`); `ready` → «Обновление загружено», «Перезапуск через N с», «Перезапустить сейчас» → `restartNow`; `failed` → тост ошибки, «Повторить» → `retry`, закрытие → `dismissError`; `idle` → ничего. Тесты: features/app-update/UpdateGate.test.tsx. Вёрстка по фреймам `U8I6G` и `h9S3h`, сверка с макетом в этой же задаче
- [x] 4.4 TDD: `App.tsx` рендерит `UpdateGate` внутри `ToastProvider` рядом с `AuthGate`: окно видно и на экране входа. Тесты: control-center/src/renderer/src/App.test.tsx (состояние `available` при `unauthenticated` → окно есть). Сверка через `electron-stagewright` по фрейму `B5RFv` в этой же задаче (состояние подставляется моком моста)

## 5. Интеграционная проверка и документация
> track: integration
> depends: 2, 4
> specs: desktop-app-update → «Загрузка с прогрессом и перезапуск»; desktop-app-update → «Отложенное обновление»; desktop-app-update → «Журнал обновлений»
> arch: Services/auto-update-composition
> files: control-center/README.md, control-center/CLAUDE.md
> frames: —

- [x] 5.1 Документация, без тестов: раздел «Обновления» в `control-center/README.md` (проверка при запуске и раз в 4 часа, окно, «Позже» = установка при выходе, где журнал `auto-update.log`, как проверить обновление локально: собрать версию N, опубликовать N+1, запустить N) и строка про `main/auto-update/` и `features/app-update` в `control-center/CLAUDE.md`
- [ ] 5.2 Сквозная проверка: полный `npm test` и `npm run typecheck` в control-center и ui-kit, `npm run lint` в ui-kit. Ручная проверка на собранном приложении (версия N, опубликованная N+1): окно → «Обновить» → прогресс → отсчёт → перезапуск новой версией; отдельно «Позже» → закрыть → открыть новой версией. Если опубликовать тестовый релиз нельзя, зафиксировать это в отчёте как непроверенное. Статус на 2026-12-09: автоматическая часть зелёная, ручная проверка на собранном релизе не выполнена

## 6. Code review
> track: review
> depends: 1, 2, 3, 4, 5

- [x] 6.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [x] 6.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная
