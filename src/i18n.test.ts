import { describe, expect, it } from 'vitest'
import en from './locales/en.json'
import ru from './locales/ru.json'

describe('locale dictionaries', () => {
  it('contain the same translation keys', () => {
    expect(Object.keys(ru).sort()).toEqual(Object.keys(en).sort())
  })

  it('provide non-empty English and Russian strings', () => {
    for (const [key, value] of Object.entries(en)) {
      expect(value.trim(), `English: ${key}`).not.toBe('')
      expect(ru[key as keyof typeof ru].trim(), `Russian: ${key}`).not.toBe('')
    }
  })
})
