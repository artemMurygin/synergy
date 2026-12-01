const ID = /^(?:ПРГ|КРС)-\d{4,}$/
const ID_IN_TEXT = /(?<![\p{L}\d])(?:ПРГ|КРС)-\d{4,}(?!\d)/u

/** Идентификатор записи каталога: из поля `id` или из подзаголовка («ПРГ-0160, бакалавриат…»); иначе `null`. */
export function recordId(id?: string, subtitle?: string): string | null {
  const own = id?.trim()
  if (own && ID.test(own)) return own
  return subtitle?.match(ID_IN_TEXT)?.[0] ?? null
}
