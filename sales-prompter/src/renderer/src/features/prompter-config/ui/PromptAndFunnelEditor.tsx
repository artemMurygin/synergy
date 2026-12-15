import { useState } from 'react'
import type { FunnelStage, ObjectionRule, PrompterConfig } from '@shared/contracts'

export interface PromptAndFunnelEditorProps {
  config: PrompterConfig
  activeStageName?: string
  isSaving?: boolean
  error?: string | null
  onChange: (partial: Partial<PrompterConfig>) => void
  onSave: () => void | Promise<unknown>
}

type EditorTab = 'prompt' | 'objections' | 'api'

/**
 * Editor for system prompt, sales funnel stages, objection-handling matrix,
 * and OpenRouter / Yandex SpeechKit credentials.
 */
export function PromptAndFunnelEditor({
  config,
  activeStageName,
  isSaving = false,
  error = null,
  onChange,
  onSave
}: PromptAndFunnelEditorProps) {
  const [tab, setTab] = useState<EditorTab>('prompt')
  const [newStageName, setNewStageName] = useState('')
  const [newTrigger, setNewTrigger] = useState('')
  const [newResponse, setNewResponse] = useState('')

  const handleAddStage = () => {
    const trimmed = newStageName.trim()
    if (!trimmed) return
    const nextStage: FunnelStage = {
      id: `stage-${Date.now()}`,
      name: trimmed,
      description: ''
    }
    onChange({ funnelStages: [...config.funnelStages, nextStage] })
    setNewStageName('')
  }

  const handleRemoveStage = (id: string) => {
    onChange({
      funnelStages: config.funnelStages.filter((s) => s.id !== id)
    })
  }

  const handleAddObjection = () => {
    const trigger = newTrigger.trim()
    const response = newResponse.trim()
    if (!trigger || !response) return
    const nextRule: ObjectionRule = {
      id: `obj-${Date.now()}`,
      trigger,
      response
    }
    onChange({ objections: [...config.objections, nextRule] })
    setNewTrigger('')
    setNewResponse('')
  }

  const handleUpdateObjection = (id: string, field: 'trigger' | 'response', value: string) => {
    onChange({
      objections: config.objections.map((item) =>
        item.id === id ? { ...item, [field]: value } : item
      )
    })
  }

  const handleRemoveObjection = (id: string) => {
    onChange({
      objections: config.objections.filter((item) => item.id !== id)
    })
  }

  return (
    <section className="flex flex-col gap-2.5 rounded-[16px] border border-[var(--t-border)] bg-[var(--t-surface)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold leading-tight text-[var(--t-ink)]">
          Промпт, воронка и возражения
        </h2>

        <div className="flex items-center gap-1.5">
          <div className="flex rounded-full bg-[var(--t-surface-sunken)] p-0.5 text-[11px] font-semibold">
            {(
              [
                ['prompt', 'Промпт и этапы'],
                ['objections', `Возражения (${config.objections.length})`],
                ['api', 'API и модель']
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`cursor-pointer rounded-full px-2.5 py-1 transition-colors ${
                  tab === key
                    ? 'bg-[var(--t-surface)] text-[var(--t-ink)] shadow-xs'
                    : 'text-[var(--t-ink-60)] hover:text-[var(--t-ink-80)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void Promise.resolve(onSave()).catch(() => {})}
            disabled={isSaving}
            className="cursor-pointer rounded-full bg-[var(--t-brand-red)] px-3 py-1 text-[12px] font-semibold text-white transition-colors hover:bg-[var(--t-brand-red-hover)] disabled:opacity-50"
          >
            {isSaving ? 'Сохранение…' : 'Сохранить'}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-[8px] bg-[var(--t-brand-red-soft)] px-2.5 py-1.5 text-[12px] text-[var(--t-brand-red)]">
          {error}
        </div>
      )}

      {tab === 'prompt' && (
        <div className="flex flex-col gap-2.5">
          <textarea
            value={config.systemPrompt}
            onChange={(e) => onChange({ systemPrompt: e.target.value })}
            rows={3}
            placeholder="Системный промпт суфлёра…"
            className="w-full resize-y rounded-[12px] bg-[var(--t-surface-sunken)] p-3 text-[12px] leading-relaxed text-[var(--t-ink-80)] outline-none focus:ring-2 focus:ring-[var(--t-info)]"
          />

          <div className="flex flex-wrap items-center gap-1.5">
            {config.funnelStages.map((stage) => {
              const isActive =
                Boolean(activeStageName) &&
                stage.name.toLowerCase().includes(activeStageName!.toLowerCase())
              return (
                <span
                  key={stage.id}
                  title={stage.description || stage.name}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-semibold ${
                    isActive
                      ? 'bg-[var(--t-brand-red-soft)] text-[var(--t-brand-red)]'
                      : 'bg-[var(--t-surface-sunken)] text-[var(--t-ink-60)]'
                  }`}
                >
                  <span>{stage.name}</span>
                  {config.funnelStages.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveStage(stage.id)}
                      aria-label={`Удалить этап ${stage.name}`}
                      className="cursor-pointer opacity-60 hover:opacity-100"
                    >
                      ×
                    </button>
                  )}
                </span>
              )
            })}
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={newStageName}
              onChange={(e) => setNewStageName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  handleAddStage()
                }
              }}
              placeholder="Новый этап воронки…"
              className="min-w-0 flex-1 rounded-[8px] bg-[var(--t-surface-sunken)] px-2.5 py-1.5 text-[12px] text-[var(--t-ink)] outline-none focus:ring-2 focus:ring-[var(--t-info)]"
            />
            <button
              type="button"
              onClick={handleAddStage}
              className="cursor-pointer rounded-[8px] bg-[var(--t-surface-sunken)] px-3 py-1.5 text-[12px] font-semibold text-[var(--t-ink-80)] hover:bg-[var(--t-border)]"
            >
              + Этап
            </button>
          </div>
        </div>
      )}

      {tab === 'objections' && (
        <div className="flex flex-col gap-2">
          <div className="flex max-h-40 flex-col gap-1.5 overflow-y-auto pr-1">
            {config.objections.map((rule) => (
              <div
                key={rule.id}
                className="flex flex-col gap-1 rounded-[10px] bg-[var(--t-surface-sunken)] p-2"
              >
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={rule.trigger}
                    onChange={(e) => handleUpdateObjection(rule.id, 'trigger', e.target.value)}
                    placeholder="Возражение клиента"
                    className="min-w-0 flex-1 rounded-[6px] bg-[var(--t-surface)] px-2 py-1 text-[12px] font-semibold text-[var(--t-ink)] outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleRemoveObjection(rule.id)}
                    aria-label={`Удалить возражение ${rule.trigger}`}
                    className="cursor-pointer rounded-[6px] px-2 py-1 text-[12px] font-semibold text-[var(--t-ink-60)] hover:bg-[var(--t-brand-red-soft)] hover:text-[var(--t-brand-red)]"
                  >
                    Удалить
                  </button>
                </div>
                <input
                  type="text"
                  value={rule.response}
                  onChange={(e) => handleUpdateObjection(rule.id, 'response', e.target.value)}
                  placeholder="Рекомендованный ответ"
                  className="w-full rounded-[6px] bg-[var(--t-surface)] px-2 py-1 text-[12px] text-[var(--t-ink-80)] outline-none"
                />
              </div>
            ))}
          </div>

          <div className="grid grid-cols-[1fr_1.4fr_auto] gap-1.5">
            <input
              type="text"
              value={newTrigger}
              onChange={(e) => setNewTrigger(e.target.value)}
              placeholder="Триггер (напр. Нет времени)"
              className="min-w-0 rounded-[8px] bg-[var(--t-surface-sunken)] px-2.5 py-1.5 text-[12px] text-[var(--t-ink)] outline-none"
            />
            <input
              type="text"
              value={newResponse}
              onChange={(e) => setNewResponse(e.target.value)}
              placeholder="Речевой модуль ответа"
              className="min-w-0 rounded-[8px] bg-[var(--t-surface-sunken)] px-2.5 py-1.5 text-[12px] text-[var(--t-ink)] outline-none"
            />
            <button
              type="button"
              onClick={handleAddObjection}
              className="cursor-pointer rounded-[8px] bg-[var(--t-surface-sunken)] px-3 py-1.5 text-[12px] font-semibold text-[var(--t-ink-80)] hover:bg-[var(--t-border)]"
            >
              + Добавить
            </button>
          </div>
        </div>
      )}

      {tab === 'api' && (
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-[11px] font-semibold text-[var(--t-ink-60)]">
            Модель OpenRouter
            <input
              type="text"
              value={config.openRouterModel}
              onChange={(e) => onChange({ openRouterModel: e.target.value })}
              placeholder="google/gemini-2.5-flash"
              className="rounded-[8px] bg-[var(--t-surface-sunken)] px-2.5 py-1.5 text-[12px] font-normal text-[var(--t-ink)] outline-none focus:ring-2 focus:ring-[var(--t-info)]"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] font-semibold text-[var(--t-ink-60)]">
            OpenRouter API Key
            <input
              type="password"
              value={config.openRouterApiKey}
              onChange={(e) => onChange({ openRouterApiKey: e.target.value })}
              placeholder="sk-or-v1-..."
              className="rounded-[8px] bg-[var(--t-surface-sunken)] px-2.5 py-1.5 text-[12px] font-normal text-[var(--t-ink)] outline-none focus:ring-2 focus:ring-[var(--t-info)]"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] font-semibold text-[var(--t-ink-60)]">
            Yandex SpeechKit API Key
            <input
              type="password"
              value={config.yandexApiKey}
              onChange={(e) => onChange({ yandexApiKey: e.target.value })}
              placeholder="AQVN..."
              className="rounded-[8px] bg-[var(--t-surface-sunken)] px-2.5 py-1.5 text-[12px] font-normal text-[var(--t-ink)] outline-none focus:ring-2 focus:ring-[var(--t-info)]"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] font-semibold text-[var(--t-ink-60)]">
            Yandex Folder ID
            <input
              type="text"
              value={config.yandexFolderId}
              onChange={(e) => onChange({ yandexFolderId: e.target.value })}
              placeholder="b1g..."
              className="rounded-[8px] bg-[var(--t-surface-sunken)] px-2.5 py-1.5 text-[12px] font-normal text-[var(--t-ink)] outline-none focus:ring-2 focus:ring-[var(--t-info)]"
            />
          </label>
        </div>
      )}
    </section>
  )
}
