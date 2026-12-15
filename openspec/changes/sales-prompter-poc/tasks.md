# Tasks: sales-prompter-poc

## 1. sales-prompter: каркас пакета, общие контракты и управление окнами
> track: control-center
> depends: —
> specs: sales-prompter-pipeline → «Pluggable PrompterBackend contract»; sales-prompter-ui → «Two window modes — Studio and Always-on-Top Overlay»; sales-prompter-ui → «Prompt, funnel, and objections configuration»
> arch: Value Objects/PrompterConfig; Value Objects/VadConfig; Value Objects/LatencyMetric; Services/PrompterBackend; Services/ConfigStore; Services/WindowManager
> files: sales-prompter/package.json; sales-prompter/electron.vite.config.ts; sales-prompter/tsconfig.json; sales-prompter/src/shared/contracts.ts; sales-prompter/src/main/prompter/backend-port.ts; sales-prompter/src/main/storage/config-store.ts; sales-prompter/src/main/window-manager.ts
> frames: —

- [x] 1.1 Создать каркас пакета `sales-prompter/` (`electron-vite`, React, TypeScript, Tailwind CSS, Zustand, Zod, `@grpc/grpc-js`, `@ricky0123/vad-web`, `vitest`), без тестов: конфигурация сборки и зависимостей
- [x] 1.2 TDD: описать и провалидировать Zod-схемы `PrompterConfig`, `VadConfig`, `LatencyMetric` и события `PrompterBackend` в `src/shared/contracts.ts` и `src/main/prompter/backend-port.ts`. Тесты: `sales-prompter/src/shared/contracts.spec.ts`. Готово, когда тесты green и `typecheck` проходит
- [x] 1.3 TDD: `ConfigStore` читает, мигрирует дефолты и сохраняет `PrompterConfig` в JSON-файл `userData`. Тесты: `sales-prompter/src/main/storage/config-store.spec.ts`. Реализация: `sales-prompter/src/main/storage/config-store.ts`
- [x] 1.4 TDD: `WindowManager.setMode` переключает размер окна и `setAlwaysOnTop(true)` для режима `overlay` и `false` для `studio`. Тесты: `sales-prompter/src/main/window-manager.spec.ts`. Реализация: `sales-prompter/src/main/window-manager.ts`

## 2. sales-prompter: клиенты Yandex SpeechKit v3 (gRPC) и OpenRouter (SSE)
> track: control-center
> depends: 1
> specs: sales-prompter-pipeline → «Streaming Speech-to-Text per channel»; sales-prompter-pipeline → «Two-loop prompt suggestion and funnel tracking»
> arch: Services/YandexSttStream; Services/OpenRouterClient
> files: sales-prompter/src/main/stt/yandex-grpc-stream.ts; sales-prompter/src/main/llm/openrouter-client.ts
> frames: —

- [x] 2.1 TDD: `YandexSttStream` открывает gRPC `RecognizeStreaming`, отправляет `LINEAR16_PCM` 16 kHz, эмитит `partial`/`final` и бесшовно переоткрывает поток при приближении к лимиту 5 мин / 10 МБ. Тесты: `sales-prompter/src/main/stt/yandex-grpc-stream.spec.ts`. Реализация: `sales-prompter/src/main/stt/yandex-grpc-stream.ts`
- [x] 2.2 TDD: `OpenRouterClient.streamSuggestion` стримит токены через SSE с поддержкой `AbortController`, а `detectStage` классифицирует текущий этап воронки в фоне. Тесты: `sales-prompter/src/main/llm/openrouter-client.spec.ts`. Реализация: `sales-prompter/src/main/llm/openrouter-client.ts`

## 3. sales-prompter: оркестратор сессии, `TsCloudPrompterBackend` и IPC-мост
> track: control-center
> depends: 1, 2
> specs: sales-prompter-pipeline → «Pluggable PrompterBackend contract»; sales-prompter-pipeline → «Two-loop prompt suggestion and funnel tracking»; sales-prompter-pipeline → «End-to-end latency telemetry»
> arch: Entities/PrompterSession; Entities/UtteranceTurn; Services/TsCloudPrompterBackend
> files: sales-prompter/src/main/prompter/types.ts; sales-prompter/src/main/prompter/session.ts; sales-prompter/src/main/prompter/ts-cloud-backend.ts; sales-prompter/src/main/index.ts; sales-prompter/src/preload/index.ts
> frames: —

- [x] 3.1 TDD: `PrompterSession` хранит реплики `UtteranceTurn`, сортирует историю по `startedAtMs` при перебиваниях и вычисляет `LatencyMetric` (`T0..T4`). Тесты: `sales-prompter/src/main/prompter/session.spec.ts`. Реализация: `sales-prompter/src/main/prompter/session.ts`
- [x] 3.2 TDD: `TsCloudPrompterBackend` реализует `PrompterBackend`, маршрутизирует `L`/`R` чанки в 2× `YandexSttStream`, запускает реактивный стрим подсказки по `final` клиента (с отменой устаревшего стрима при новой речи) и фоновый трекинг воронки. Тесты: `sales-prompter/src/main/prompter/ts-cloud-backend.spec.ts`. Реализация: `sales-prompter/src/main/prompter/ts-cloud-backend.ts`
- [x] 3.3 Подключить IPC-обработчики в `src/main/index.ts` и типизированный `window.api.prompter` / `window.api.window` / `window.api.config` в `src/preload/index.ts`, без тестов: тонкая IPC-обвязка

## 4. sales-prompter: встроенный стерео-плеер, двухканальный Silero VAD и сторы UI
> track: control-center
> depends: 1
> specs: sales-prompter-audio → «Built-in stereo audio playback and channel routing»; sales-prompter-audio → «Two-channel local Voice Activity Detection»; sales-prompter-audio → «Live VAD tuning»
> arch: Features/audio-player; Features/prompter-config; Features/live-prompter
> files: sales-prompter/src/renderer/src/features/audio-player/**; sales-prompter/src/renderer/src/features/prompter-config/model/useConfigStore.ts; sales-prompter/src/renderer/src/features/live-prompter/model/usePrompterStore.ts
> frames: —

- [x] 4.1 TDD: `useStereoPlayer` декодирует локальный стерео-файл через Web Audio API, отдаёт PCM 16 kHz потоки `L` и `R` синхронно с воспроизведением, поддерживает `swapChannels` и предупреждает о моно-файле. Тесты: `sales-prompter/src/renderer/src/features/audio-player/model/useStereoPlayer.spec.ts`
- [x] 4.2 TDD: `useDualSileroVad` прогоняет фреймы `L` и `R` через два независимых инстанса Silero VAD с настраиваемыми `positiveSpeechThreshold`, `negativeSpeechThreshold`, `redemptionMs`, `minSpeechMs` и фиксирует `T0`/`T1`. Тесты: `sales-prompter/src/renderer/src/features/audio-player/model/useDualSileroVad.spec.ts`
- [x] 4.3 TDD: реализовать Zustand-сторы `useConfigStore` и `usePrompterStore` (подписка на события `PrompterBackend`, накопление `LatencyMetric[]` и стриминг текста подсказки). Тесты: `sales-prompter/src/renderer/src/features/live-prompter/model/usePrompterStore.spec.ts`

## 5. sales-prompter: UI экранов `StudioView` и `OverlayView`
> track: control-center
> depends: 3, 4
> specs: sales-prompter-ui → «Two window modes — Studio and Always-on-Top Overlay»; sales-prompter-ui → «Prompt, funnel, and objections configuration»; sales-prompter-ui → «Live prompter overlay display»
> arch: Pages/StudioView; Pages/OverlayView; UI-компоненты/StereoPlayerControls; UI-компоненты/VadSettingsPanel; UI-компоненты/PromptAndFunnelEditor; UI-компоненты/LatencyTelemetryTable; UI-компоненты/OverlaySuggestionCard
> files: sales-prompter/src/renderer/src/pages/StudioView.tsx; sales-prompter/src/renderer/src/pages/OverlayView.tsx; sales-prompter/src/renderer/src/features/**/ui/*.tsx; sales-prompter/src/renderer/src/App.tsx
> frames: f3Os1x; diXGV

- [x] 5.1 Реализовать `StudioView` (`StereoPlayerControls`, `VadSettingsPanel`, `PromptAndFunnelEditor`, живой транскрипт, `LatencyTelemetryTable`) по фрейму `f3Os1x`, сверка вёрстки с макетом в этой же задаче, без тестов: презентационный UI поверх протестированных сторов
- [x] 5.2 Реализовать `OverlayView` (`OverlaySuggestionCard`, быстрые кнопки возражений, бейдж задержки, кнопка возврата в Студию) по фрейму `diXGV`, сверка вёрстки с макетом в этой же задаче, без тестов: презентационный UI поверх протестированных сторов

## 6. Интеграционная проверка PoC
> track: integration
> depends: 5
> specs: sales-prompter-audio → «Built-in stereo audio playback and channel routing»; sales-prompter-pipeline → «End-to-end latency telemetry»
> arch: —
> files: sales-prompter/README.md
> frames: —

- [x] 6.1 Запустить полный `npm test` и `npm run typecheck` в `sales-prompter/`, проверить проигрывание тестовой стерео-записи с замером `T0..T4` и переключением `StudioView` ↔ `OverlayView`, добавить `sales-prompter/README.md` с инструкцией запуска и настройки ключей Yandex/OpenRouter

## 7. Code review
> track: review
> depends: 1, 2, 3, 4, 5, 6

- [x] 7.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность
- [x] 7.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная
