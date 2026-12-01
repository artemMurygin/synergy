export interface TagTone {
  /** soft background of an enabled chip and of the tag on a card */
  soft: string
  text: string
  dot: string
  border: string
}

const TONES: Record<string, TagTone> = {
  'новый контент': { soft: 'bg-success-soft', text: 'text-success', dot: 'bg-success', border: 'border-success-soft' },
  'удалён контент': { soft: 'bg-brand-red-soft', text: 'text-brand-red', dot: 'bg-brand-red', border: 'border-brand-red-soft' },
  'изменён текст': { soft: 'bg-info-soft', text: 'text-info', dot: 'bg-info', border: 'border-info-soft' },
  'исправление ссылок': { soft: 'bg-purple-soft', text: 'text-accent-purple', dot: 'bg-accent-purple', border: 'border-purple-soft' }
}

const NEUTRAL: TagTone = { soft: 'bg-surface-sunken', text: 'text-ink-60', dot: 'bg-ink-40', border: 'border-surface-sunken' }

export const tagTone = (tag: string): TagTone => TONES[tag] ?? NEUTRAL
