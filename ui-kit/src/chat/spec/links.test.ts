import { describe, expect, it } from 'vitest'
import { splitLinks } from './links'

describe('splitLinks', () => {
  it('текст без адресов — одна текстовая часть', () => {
    expect(splitLinks('Просто текст')).toEqual([{ kind: 'text', value: 'Просто текст' }])
  })

  it('пустая строка — пустой список', () => {
    expect(splitLinks('')).toEqual([])
  })

  it('делит текст и ссылку', () => {
    const parts = splitLinks('Предпринимательство: https://drive.google.com/drive/folders/18cG?ths=true')
    expect(parts).toHaveLength(2)
    expect(parts[0]).toEqual({ kind: 'text', value: 'Предпринимательство: ' })
    expect(parts[1]).toMatchObject({ kind: 'link', href: 'https://drive.google.com/drive/folders/18cG?ths=true' })
  })

  it('хвостовая пунктуация уходит в текст', () => {
    for (const tail of ['.', ',', ';', ':', ')', '»']) {
      const parts = splitLinks(`см. https://a.ru/x${tail}`)
      expect(parts[1]).toMatchObject({ kind: 'link', href: 'https://a.ru/x' })
      expect(parts[2]).toEqual({ kind: 'text', value: tail })
    }
  })

  it('подпись без протокола, длинная сокращается до 40 символов с «…»', () => {
    const short = splitLinks('http://a.ru/x')[0]
    expect(short).toMatchObject({ kind: 'link', label: 'a.ru/x' })
    const long = splitLinks(`https://drive.google.com/drive/folders/${'a'.repeat(60)}`)[0]
    expect(long?.label?.length).toBe(41)
    expect(long?.label?.endsWith('…')).toBe(true)
    expect(long?.label?.startsWith('drive.google.com')).toBe(true)
  })

  it('несколько ссылок', () => {
    const parts = splitLinks('a https://x.ru b https://y.ru')
    expect(parts.filter((p) => p.kind === 'link')).toHaveLength(2)
  })

  it('javascript:, data:, ftp: и адреса без схемы остаются текстом', () => {
    for (const text of ['javascript:alert(1)', 'data:text/html,hi', 'ftp://x.ru/f', 'www.site.ru', 'site.ru/path']) {
      expect(splitLinks(text)).toEqual([{ kind: 'text', value: text }])
    }
  })
})
