# Диаграммы vocal-ai-full-call-sync (исходники для Miro)

Временное хранилище исходников, пока Miro MCP недоступен. После переноса на доску https://miro.com/app/board/uXjVENAqLog=/ ссылки в architecture.md заменяются ссылками на фреймы.

## 1. Domain Entity Interaction

```mermaid
flowchart LR
    subgraph call_agg [Агрегат Call]
        Call[Call]
        MS[CallMetricScore]
        GS[CallGroupScore]
        CT[CallTag]
        CS[CallSummary]
        VO1([CallFileInfo / CallSpeechStats / CallCustomFields / CallDetailVersion])
        Call --> MS & GS & CT & CS
        Call --- VO1
    end
    subgraph tr_agg [Агрегат CallTranscript]
        TR[CallTranscript] --> TL[CallTranscriptLine]
    end
    subgraph hier [ReferenceHierarchy]
        CA[ReferenceCampaign] --> SP[ReferenceSpace] --> PR[ReferenceProject]
    end
    subgraph ref_agg [Агрегат ProjectReferenceSnapshot]
        PR --> MG[MetricGroup]
        PR --> ME[Metric] --> GR([MetricGrade])
        ME -.group_id.-> MG
        PR --> TG[Tag] --> TV[TagValue]
        PR --> ST[SummaryType]
    end
    Call -.project_id.-> PR
    MS -.metric_id.-> ME
    GS -.group_id.-> MG
    CT -.tag_value_id.-> TV
    CS -.summary_type_id.-> ST
    MS -.citations.-> TL
    TR -.call_id.-> Call
```

## 2. External Modules Interaction

```mermaid
flowchart LR
    subgraph vocal_ai_module [backend: модуль vocal-ai]
        SCH[Schedulers: sync / reference]
        P1[VocalAiSyncProcessor]
        P2[VocalAiCallDetailProcessor]
        P3[VocalAiReferenceProcessor]
        UC[Use cases]
        GW[VocalAiGateway]
        REPO[Slonik repositories]
        TOOLS[VocalAiTools]
    end
    REDIS[(Redis / BullMQ: vocal-ai-sync, vocal-ai-call-detail, vocal-ai-reference)]
    PG[(PostgreSQL)]
    VAPI[VocalAI API app.vocal-ai.ru]
    SSO[SSO Синергии / Keycloak]
    ASSIST[модуль assistant]

    SCH -->|repeatable jobs| REDIS
    REDIS -->|async| P1 & P2 & P3
    P1 & P2 & P3 --> UC
    UC -->|enqueue detail| REDIS
    UC --> GW
    GW -->|HTTPS, Bearer| VAPI
    GW -->|login| SSO
    UC --> REPO --> PG
    ASSIST -->|tool call, sync| TOOLS --> UC
```

## 3. Layer Interaction

```mermaid
sequenceDiagram
    participant S as Scheduler (BullMQ)
    participant SP as VocalAiSyncProcessor
    participant SU as SyncProjectCallsUseCase
    participant RU as SyncReferenceDataUseCase
    participant GW as VocalAiGateway
    participant CR as CallRepository
    participant Q as CallDetailQueue
    participant DP as VocalAiCallDetailProcessor
    participant DU as FetchCallDetailUseCase
    participant DB as PostgreSQL

    S->>SP: sync-project-calls(projectId)
    SP->>SU: execute(projectId, now)
    alt справочники проекта не загружались
        SU->>RU: execute([projectId])
        RU->>GW: getProjectReference(projectId)
        RU->>DB: saveProjectSnapshot
    end
    SU->>GW: listCalls(callWindow) + listCalls(scoreWindow)
    GW-->>SU: полные карточки
    SU->>CR: findDetailVersions(ids)
    SU->>CR: saveFromList(calls) (транзакция на звонок + ensure справочников)
    CR->>DB: upsert
    SU->>Q: enqueue(needsDetail + findPendingDetail)
    SU->>DB: cursor = now
    Q-->>DP: job(callId) с limiter
    DP->>DU: execute(callId, projectId)
    DU->>GW: getCallDetail(callId)
    alt 200
        DU->>CR: saveDetail(call, transcript) (одна транзакция)
    else 404
        DU->>CR: markDetailSynced(callId) + warn
    else ошибка
        DU-->>DP: throw → повтор job с backoff
    end
```
