# Architecture: sales-prompter-poc

## Scope

Изолированный Electron-пакет `sales-prompter/` (`electron-vite` + React + TypeScript): локальный «бэкенд» в Electron Main-процессе (`PrompterBackend`, `YandexSttStream`, `OpenRouterClient`, `ConfigStore`) и двухрежимный UI в Renderer (Студия настройки + компактный `alwaysOnTop` оверлей, встроенный стерео-плеер и двухканальный Silero VAD).

---

## Backend — Domain Model (Electron Main Process)

### Entities
| Name | Status | Aggregate root? | Ключевые поля | Файл | Назначение |
|---|---|---|---|---|---|
| `PrompterSession` | new | Yes | `sessionId`, `config`, `turns: UtteranceTurn[]`, `currentStage`, `startedAt` | `sales-prompter/src/main/prompter/session.ts` | Состояние активного прослушивания звонка: история реплик, текущий этап воронки и активные потоки. |
| `UtteranceTurn` | new | No | `id`, `speaker` (`client` \| `manager`), `text`, `isFinal`, `startedAtMs`, `timestamps` (`T0..T4`) | `sales-prompter/src/main/prompter/types.ts` | Отдельная реплика участника с временными метками для сортировки и расчёта задержки. |

### Aggregates
| Aggregate | Root entity | Входит в состав | Инварианты, которые защищает |
|---|---|---|---|
| `PrompterSession` | `PrompterSession` | `UtteranceTurn[]`, `LatencyMetric[]`, `FunnelStage` | Реплики отсортированы по `startedAtMs`; реактивный LLM-запрос стартует только по финальному тексту `client`; лимит 5 мин / 10 МБ на STT-поток отслеживается с переоткрытием. |

### Value Objects
| Name | Поля | Файл | Почему VO |
|---|---|---|---|
| `PrompterConfig` | `systemPrompt`, `funnelStages[]`, `objections[]`, `openRouterModel`, `openRouterApiKey`, `yandexApiKey`, `yandexFolderId`, `vadConfig`, `swapChannels` | `sales-prompter/src/shared/contracts.ts` | Неизменяемый снимок настроек, валидируемый Zod при загрузке/сохранении. |
| `VadConfig` | `positiveSpeechThreshold`, `negativeSpeechThreshold`, `redemptionMs`, `minSpeechMs`, `preSpeechPadMs` | `sales-prompter/src/shared/contracts.ts` | Самовалидируемая конфигурация порогов Silero VAD. |
| `LatencyMetric` | `turnId`, `t0SilenceStartMs`, `t1VadEndMs`, `t2SttFinalMs`, `t3LlmFirstTokenMs`, `t4LlmDoneMs` | `sales-prompter/src/shared/contracts.ts` | Неизменяемая запись телеметрии задержек для одной реплики клиента. |

### Services
| Service | Слой | Файл | Ответственность |
|---|---|---|---|
| `PrompterBackend` (interface) | domain / port | `sales-prompter/src/main/prompter/backend-port.ts` | Единый контракт бэкенда (`start`, `stop`, `pushAudioChunk`, `updateConfig`, `onEvent`) — точка замены на локальный/Python-бэкенд во 2-й итерации. |
| `TsCloudPrompterBackend` | application | `sales-prompter/src/main/prompter/ts-cloud-backend.ts` | Оркестратор 1-й итерации: маршрутизирует чанки в 2 потока `YandexSttStream`, запускает реактивный и фоновый контуры `OpenRouterClient`, эмитит события и `LatencyMetric`. |
| `YandexSttStream` | infrastructure | `sales-prompter/src/main/stt/yandex-grpc-stream.ts` | gRPC-клиент (`@grpc/grpc-js`) к `stt.api.cloud.yandex.net:443` (`RecognizeStreaming`), отдача `partial`/`final`, переоткрытие сессии при приближении к лимиту 5 мин / 10 МБ. |
| `OpenRouterClient` | infrastructure | `sales-prompter/src/main/llm/openrouter-client.ts` | HTTPS SSE-клиент к `openrouter.ai/api/v1/chat/completions` для стриминга подсказок и фонового определения этапа воронки. |
| `ConfigStore` | infrastructure | `sales-prompter/src/main/storage/config-store.ts` | Чтение/запись `PrompterConfig` в JSON-файл в `app.getPath('userData')`. |
| `WindowManager` | infrastructure | `sales-prompter/src/main/window-manager.ts` | Управление `BrowserWindow`: переключение геометрии и флага `alwaysOnTop` между режимами `studio` и `overlay`. |

### Method Signatures (ключевые)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| `PrompterBackend.start` | `config: PrompterConfig` | `Promise<void>` | Инициализирует `PrompterSession` и открывает потоки STT для обоих каналов. |
| `PrompterBackend.pushAudioChunk` | `channel: 'client' \| 'manager', pcm16: Uint8Array, vadEvent?: 'speech_start' \| 'speech_end', t0Ms?: number` | `void` | Передаёт аудио-чанк в соответствующий STT-поток и фиксирует VAD-метки `T0`/`T1`. |
| `PrompterBackend.stop` | `—` | `Promise<void>` | Закрывает активные gRPC/SSE потоки и завершает сессию. |
| `YandexSttStream.writeChunk` | `pcm16: Uint8Array` | `void` | Отправляет очередной PCM-фрейм в gRPC `RecognizeStreaming` и контролирует счётчик байт/времени. |
| `OpenRouterClient.streamSuggestion` | `params: { config, turns, signal }` | `AsyncIterable<string>` | Стримит токены подсказки для последней реплики клиента. |
| `OpenRouterClient.detectStage` | `params: { config, turns }` | `Promise<string>` | Фоновый запрос на классификацию текущего этапа воронки. |
| `WindowManager.setMode` | `mode: 'studio' \| 'overlay'` | `void` | Меняет размер окна и `setAlwaysOnTop(mode === 'overlay')`. |

---

## Frontend — UI Model (Electron Renderer + Preload)

### Pages / Window Views
| Page | Mode | Файл | Назначение |
|---|---|---|---|
| `StudioView` | `studio` | `sales-prompter/src/renderer/src/pages/StudioView.tsx` | Полноразмерный экран: редактор промпта/воронки/возражений, настройки API и VAD, встроенный стерео-плеер, таблица телеметрии `T0..T4`. |
| `OverlayView` | `overlay` | `sales-prompter/src/renderer/src/pages/OverlayView.tsx` | Компактная панель `alwaysOnTop`: текущий этап воронки, последние реплики, стримящаяся подсказка, бейдж задержки. |

### Features
| Feature | Статус | Публичный API (`index.ts`) | `model/` | Назначение |
|---|---|---|---|---|
| `audio-player` | new | `sales-prompter/src/renderer/src/features/audio-player/index.ts` | `useStereoPlayer.ts`, `useDualSileroVad.ts` | Декодирование стерео-файла через Web Audio API, воспроизведение, разделение L/R (с Swap), прогон через 2 инстанса Silero VAD и отправка в IPC. |
| `prompter-config` | new | `sales-prompter/src/renderer/src/features/prompter-config/index.ts` | `useConfigStore.ts` | Редактирование и сохранение `PrompterConfig` (промпт, этапы, возражения, ключи, параметры VAD). |
| `live-prompter` | new | `sales-prompter/src/renderer/src/features/live-prompter/index.ts` | `usePrompterStore.ts` | Подписка на события `PrompterBackend` через `window.api.prompter`: транскрипты, стрим подсказки, этап воронки, метрики `T0..T4`. |

### UI-компоненты
| Component | Расположение | Props (основные) | Назначение |
|---|---|---|---|
| `StereoPlayerControls` | `features/audio-player/ui/StereoPlayerControls.tsx` | `onFileSelect, isPlaying, swapChannels` | Выбор файла, Play/Pause/Seek, индикатор уровня L/R и тумблер Swap L/R. |
| `VadSettingsPanel` | `features/prompter-config/ui/VadSettingsPanel.tsx` | `vadConfig, onChange` | Слайдеры `positiveSpeechThreshold`, `negativeSpeechThreshold`, `redemptionMs`, `minSpeechMs`. |
| `PromptAndFunnelEditor` | `features/prompter-config/ui/PromptAndFunnelEditor.tsx` | `config, onChange` | Редактирование системного промпта, этапов воронки и базы возражений. |
| `LatencyTelemetryTable` | `features/live-prompter/ui/LatencyTelemetryTable.tsx` | `metrics: LatencyMetric[]` | Таблица замеров `VAD`, `STT`, `TTFT`, `Total` по каждой реплике клиента. |
| `OverlaySuggestionCard` | `features/live-prompter/ui/OverlaySuggestionCard.tsx` | `stage, suggestion, isStreaming, lastLatencyMs` | Карточка активной подсказки в компактном оверлее. |

### Паттерны, которые нужно учесть при проектировании
- [x] Публичный API фичи только через `index.ts`
- [x] Preload-мост (`sales-prompter/src/preload/index.ts`) строго типизирован через `sales-prompter/src/shared/contracts.ts`
- [x] Разделение `PrompterBackend` (Main) и аудио-плеера/VAD (Renderer) через IPC, чтобы UI не зависел от реализации STT/LLM

---

## Diagrams

> Примечание: Miro MCP в текущей сессии не подключён, поэтому ссылки на доску не сгенерированы. Ниже зафиксировано взаимодействие сущностей и слоёв в текстовом виде.

### 1. Domain Entity Interaction
`PrompterSession` (Aggregate Root) владеет списком `UtteranceTurn[]`, текущим `FunnelStage` и `LatencyMetric[]`, опираясь на неизменяемый `PrompterConfig`.

### 2. External Modules Interaction
`Renderer (Web Audio + Silero VAD)` → по IPC передаёт PCM-чанки и VAD-события в `TsCloudPrompterBackend` → `YandexSttStream` (двунаправленный gRPC к Yandex SpeechKit v3) → после `final` текста `OpenRouterClient` (HTTPS SSE к OpenRouter API) стримит подсказку и параллельно обновляет этап воронки.

### 3. Layer Interaction — от аудио-чанка до подсказки в Overlay
`StereoPlayer` (L/R) → `DualSileroVad` (фиксация `T0`/`T1`) → IPC `prompter:push-audio` → `TsCloudPrompterBackend` → `YandexSttStream` (`T2`) → `OpenRouterClient.streamSuggestion` (`T3`..`T4`) → IPC `prompter:event` → `usePrompterStore` → `OverlayView`.

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы
- [x] Названия и сигнатуры ключевых методов сервисов согласованы
- [x] Слои (pages/features/components) и IPC-контракт согласованы
- [x] Схема взаимодействия отражает ожидаемую реализацию
- [x] Пользователь подтвердил переход к `ui-design.md` и `tasks.md`
