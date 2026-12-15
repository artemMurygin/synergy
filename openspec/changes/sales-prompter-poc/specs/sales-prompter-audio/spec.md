## Purpose

Обеспечивает локальное воспроизведение стерео-аудиозаписей звонков, разделение каналов клиента и менеджера и определение границ реплик (VAD) в реальном времени.

## ADDED Requirements

### Requirement: Built-in stereo audio playback and channel routing
Система SHALL воспроизводить локальный стерео-аудиофайл (WAV/MP3) в реальном времени через аудиовыход пользователя и параллельно разделять его на два независимых моно-потока PCM 16 kHz (канал клиента и канал менеджера).

#### Scenario: Play stereo recording with default channel mapping
- **WHEN** пользователь выбирает локальный стерео-аудиофайл и запускает воспроизведение
- **THEN** звук проигрывается через динамики/наушники, левый канал (L) направляется в поток клиента, а правый канал (R) — в поток менеджера

#### Scenario: Swap client and manager channels
- **WHEN** пользователь включает опцию смены каналов (Swap L/R)
- **THEN** правый канал (R) направляется в поток клиента, а левый канал (L) — в поток менеджера

#### Scenario: Mono audio file warning
- **WHEN** пользователь загружает моно-аудиофайл вместо стерео
- **THEN** система отображает предупреждение о том, что файл одноканальный, и не гарантирует корректное разделение ролей

### Requirement: Two-channel local Voice Activity Detection
Система SHALL выполнять локальную детекцию речевой активности (VAD) независимо для канала клиента и канала менеджера без отправки аудио во внешние сервисы на этапе VAD.

#### Scenario: Detect speech start and end with configurable silence duration
- **WHEN** клиент начинает говорить (вероятность речи превышает `positiveSpeechThreshold`) и затем замолкает на время `redemptionMs`
- **THEN** система фиксирует событие начала речи, а по истечении `redemptionMs` фиксирует событие окончания реплики и передаёт накопленный фрагмент в пайплайн

#### Scenario: Ignore brief pauses within a single utterance
- **WHEN** клиент делает паузу короче `redemptionMs` и продолжает говорить
- **THEN** система не разрывает реплику и не запускает преждевременную генерацию подсказки

#### Scenario: Filter short non-speech noises
- **WHEN** всплеск звука длится меньше `minSpeechMs`
- **THEN** система отбрасывает сегмент как ложное срабатывание и не отправляет его в STT

### Requirement: Live VAD tuning
Система SHALL позволять пользователю изменять параметры VAD (`positiveSpeechThreshold`, `negativeSpeechThreshold`, `redemptionMs`, `minSpeechMs`) через UI настроек и применять их к последующим сессиям воспроизведения.

#### Scenario: Adjust silence threshold for latency tuning
- **WHEN** пользователь изменяет `redemptionMs` (например, с 600 мс на 400 мс) в настройках
- **THEN** новое значение сохраняется локально и используется при следующем запуске анализа звонка
