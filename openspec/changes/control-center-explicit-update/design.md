## Context

Мотивация описана в proposal.md, требования — в `specs/desktop-app-update`.

Как устроено сейчас:
- `main/auto-update/auto-update.ts` — функция `installAutoUpdate`: `autoDownload = true` и `checkForUpdatesAndNotify()` один раз при старте. События только пишутся в лог (`auto-update-file-logger.ts` → `logs/auto-update.log`).
- `main/index.ts` вызывает `installAutoUpdateForApp()` только при `app.isPackaged`, после `createWindow()`.
- Публикация — GitHub Releases (`build.publish`). Сборка под mac подписана (`codesign` установленного приложения проходит), поэтому `quitAndInstall` через Squirrel.Mac работает. Журнал на машине пользователя подтверждает: проверка, загрузка и установка при выходе уже срабатывают.
- `electron-updater` 6.x: при `autoDownload = false` загрузку запускает `downloadUpdate()`. Прогресс приходит событием `download-progress` (`percent`, `transferred`, `total`, `bytesPerSecond`), окончание — `update-downloaded`, установка — `quitAndInstall()`. `autoInstallOnAppQuit` (по умолчанию `true`) ставит скачанное обновление при обычном выходе.
- Мосты main ↔ renderer устроены как `preload/*-bridge.ts` + `*-bridge-impl.ts` + `main/<feature>/*-ipc.ts`; события main → renderer рассылаются через `webContents.send` во все окна (как в `auth-ipc`).
- У тоста UI Kit (`ToastProvider`) нет прогресса и обновляемого содержимого, поэтому для загрузки нужен отдельный компонент.

## Goals / Non-Goals

**Goals:**
- Единственный источник состояния обновления — main. Renderer только показывает его и отправляет решения пользователя.
- Чистая, тестируемая без Electron логика переходов (state machine), отделённая от адаптера `electron-updater` и таймеров.

**Non-Goals:**
- Примечания к выпуску (release notes) в окне.
- Принудительные (обязательные) обновления и минимальная поддерживаемая версия.
- Пункт «Проверить обновления» в меню и ручной запуск проверки.
- Отмена начатой загрузки.

## Decisions

### D1. `UpdateController` — state machine в main
`main/auto-update/application/update-controller.ts` держит состояние и реагирует на события адаптера и команды пользователя:

| Состояние | Поля | Переходы |
|---|---|---|
| `idle` | — | `check()` → `checking` |
| `checking` | — | `available(v)` → `available`, если `v` не в `decided`; иначе (решение уже принято) → `downloading(background)`; `notAvailable` / `error` → `idle` |
| `available` | `version` | `accept()` → `downloading(foreground)`; `postpone()` → `downloading(background)` |
| `downloading` | `version`, `mode`, `percent`, `transferred`, `total` | `progress` — обновление полей; `downloaded` → `downloaded`; `error` → `failed` (foreground) или `idle` (background) |
| `downloaded` | `version`, `mode`, `restartAt?` | foreground: `restartAt = now + 5 с`, по таймеру или `restartNow()` → `installing`; background: ждёт выхода (`autoInstallOnAppQuit`) |
| `failed` | `version` | `retry()` → `downloading(foreground)`; `dismiss()` → `idle` с версией в `decided` (дальше как «Позже») |
| `installing` | `version` | вызывает `quitAndInstall()` |

`decided: Set<string>` — версии, по которым пользователь ответил в этом запуске (требование «окно не открывается повторно»). Проверка из `idle` разрешена только когда нет загрузки и нет скачанного обновления (требование «Проверка обновлений»).

Альтернатива — оставить логику в обработчиках событий `autoUpdater`, как сейчас. Но переходов стало много (фоновый и foreground-режимы, ошибки, повтор, повторные проверки), и без явной машины состояний их трудно протестировать и легко получить двойной `downloadUpdate()`.

### D2. Порт `UpdaterPort` и адаптер `electron-updater`
Контроллер зависит от узкого порта: `checkForUpdates()`, `downloadUpdate()`, `quitAndInstall()`, подписки `onAvailable(version)`, `onNotAvailable`, `onProgress(p)`, `onDownloaded(version)`, `onError(err)`. Адаптер `infrastructure/electron-updater-adapter.ts` настраивает `autoDownload = false`, `autoInstallOnAppQuit = true` и переводит события `autoUpdater`. `checkForUpdatesAndNotify` больше не используется: системное уведомление дублировало бы окно.

### D3. Время — через порт `ClockPort`
Интервал 4 часа (`setInterval`) и обратный отсчёт 5 секунд (`setTimeout`) идут через `ClockPort` (`now`, `setTimeout`, `setInterval`, `clear`), чтобы контроллер тестировался на fake timers без Electron. `restartAt` в состоянии — абсолютное время. Renderer считает оставшиеся секунды сам, поэтому main не рассылает событие каждую секунду.

### D4. IPC-мост `update`
`preload/update-bridge.ts`:
- `getState(): Promise<UpdateStateView>`, `onStateChanged(listener): () => void`;
- `accept()`, `postpone()`, `retry()`, `dismissError()`, `restartNow()` — все `Promise<void>`. Команда, недопустимая в текущем состоянии, — no-op (защита от двойных нажатий и гонок окон).

`UpdateStateView` — сериализуемая проекция состояния. Для `downloading(background)` renderer получает `{ status: 'idle' }`: фоновая загрузка по требованию не индицируется, и контракт не протекает в UI. Прогресс рассылается не чаще раза в 250 мс (throttle в main): `download-progress` может приходить десятки раз в секунду.

### D5. UI: окно и тост в UI Kit, контейнер в CC
- `ui-kit/src/update/UpdateAvailableDialog.tsx` — на `Dialog`: заголовок «Доступно обновление», текст с версиями, кнопки «Позже» (вторичная) и «Обновить» (основная). Закрытие крестиком или Esc = «Позже».
- `ui-kit/src/update/UpdateProgressToast.tsx` — карточка в стиле тоста UI Kit (иконка, заголовок, пояснение, действие, закрытие), фиксирована у нижнего правого угла над областью ввода чата, `role="status"`, `aria-live="polite"`. Варианты: `downloading` (полоса прогресса, «34% · 29 из 85 МБ»), `ready` («Перезапуск через N с», «Перезапустить сейчас»), `error` («Не удалось загрузить обновление», «Проверьте подключение к интернету.», «Повторить», закрыть). Компонент получает готовые строки и число процентов. Форматирование размеров (`formatSize`) — в контейнере CC.
- `control-center/src/renderer/src/features/app-update/` — `UpdateGate` (подписка на состояние через `useUpdateState`, рендер окна и тоста, обратный отсчёт по `restartAt`), `update.api.ts`. Подключается в `App.tsx` рядом с `AuthGate` (вне его), чтобы окно было и на экранах входа.

### D6. Журнал
Существующий `createFileLogger` сохраняется. Контроллер пишет события из требования «Журнал обновлений»: проверка, версия, решение, начало и конец загрузки, ошибки, установка. Прогресс в журнал не пишется.

## Risks / Trade-offs

- [Автоперезапуск через 5 секунд оборвёт набранный, но не отправленный текст в чате] → отсчёт виден в тосте. Пользователь сам нажал «Обновить» и согласился на перезапуск, поэтому отменять отсчёт отдельной кнопкой не будем (Non-Goal). При необходимости это добавляется позже без изменения контракта.
- [`quitAndInstall` на mac требует подписанной сборки] → сборка уже подписана. Если подпись пропадёт, установка не сработает, ошибка попадёт в журнал и тост ошибки.
- [Пока скачанное обновление ждёт выхода, проверки не идут, и версия 0.1.8 не будет предложена до перезапуска] → допустимо: при выходе встанет 0.1.7, а следующий запуск найдёт 0.1.8.
- [Несколько окон CC] → состояние в main, рассылка во все окна, команды идемпотентны.
- [Частые события прогресса нагружают IPC] → throttle 250 мс (D4).

## Migration Plan

- Миграция данных не нужна. Пользователи текущей версии получат новую привычным способом (фоновая загрузка + установка при выходе). Явное окно появится начиная с версии, в которую войдёт этот change.
- Откат — выпуск предыдущей версии. Старая логика (`checkForUpdatesAndNotify`) возвращается вместе с ней.
