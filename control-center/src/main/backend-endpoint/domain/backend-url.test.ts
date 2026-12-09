import { describe, expect, it } from 'vitest'
import { BackendUrl } from './backend-url'

describe('BackendUrl.parse', () => {
  it('trims whitespace and trailing slashes', () => {
    expect(BackendUrl.parse('  https://api.example.com//  ')?.value).toBe('https://api.example.com')
  })

  it('accepts http and https', () => {
    expect(BackendUrl.parse('http://localhost:4000')?.value).toBe('http://localhost:4000')
    expect(BackendUrl.parse('https://a.ru:8443')?.value).toBe('https://a.ru:8443')
  })

  it.each(['test.example.ru', 'ftp://bad', '', '   ', 'not a url'])('returns null for %j', (raw) => {
    expect(BackendUrl.parse(raw)).toBeNull()
  })
})
