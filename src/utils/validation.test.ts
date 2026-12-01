import { describe, expect, it } from 'vitest'
import { isValidProfile, isValidTemplateUrl, normalizeUrl, validateQuickTemplateIds, validateTemplates } from './validation'

const defaults = [{ id: 'yacd', name: 'YACD', url: 'https://yacd.example/?host=%host&port=%port' }]
describe('URL validation', () => {
  it('normalizes bare controller addresses and rejects unsafe protocols', () => {
    expect(normalizeUrl('127.0.0.1:9090')).toBe('http://127.0.0.1:9090')
    expect(normalizeUrl('javascript:alert(1)')).toBe('')
    expect(normalizeUrl('https://user:pass@controller.example')).toBe('')
    expect(normalizeUrl('http://user@127.0.0.1:9090')).toBe('')
    expect(normalizeUrl('')).toBe('')
  })
  it('validates dashboard templates with placeholders', () => {
    expect(isValidTemplateUrl('https://panel.example/?host=%host&port=%port&secret=%secret')).toBe(true)
    expect(isValidTemplateUrl('javascript:alert(1)')).toBe(false)
    expect(isValidTemplateUrl('not a url')).toBe(false)
    expect(isValidTemplateUrl('https://user:pass@panel.example')).toBe(false)
  })
})
describe('profile validation', () => {
  it('rejects malformed entries and accepts a valid profile', () => {
    const valid = { id: 1, name: 'Panel', controller: '127.0.0.1:9090', panelUrl: 'https://panel.example' }
    expect(isValidProfile(valid)).toBe(true)
    expect(isValidProfile({ ...valid, id: 0 })).toBe(false)
    expect(isValidProfile({ ...valid, mihomoUrl: 'javascript:alert(1)' })).toBe(false)
    expect(isValidProfile({ ...valid, panelUrl: 'https://user:pass@panel.example' })).toBe(false)
    expect(isValidProfile({ ...valid, controller: 'https://user:pass@controller.example' })).toBe(false)
    expect(isValidProfile({ ...valid, mihomoUrl: 'https://user:pass@controller.example' })).toBe(false)
    expect(isValidProfile(null)).toBe(false)
  })
})
describe('template and shortcut validation', () => {
  it('trims fields and rejects duplicate IDs/names', () => {
    const input = [
      { id: ' custom ', name: ' Custom ', url: ' https://a.example/?host=%host ' },
      { id: 'custom', name: 'Another', url: 'https://b.example' },
      { id: 'other', name: 'custom', url: 'https://c.example' },
    ]
    const original = structuredClone(input)
    const result = validateTemplates(input, defaults)
    expect(result).toHaveLength(1)
    expect(result[0]).toEqual({ id: 'custom', name: 'Custom', url: 'https://a.example/?host=%host' })
    expect(input).toEqual(original) // validation must not mutate stored/imported data
  })
  it('recovers defaults when every provided template is invalid', () => {
    expect(validateTemplates([{ id: '', name: '', url: 'javascript:bad' }], defaults)).toEqual(defaults)
  })
  it('filters duplicate and unknown shortcut IDs', () => {
    expect(validateQuickTemplateIds(['yacd', 'yacd', 'unknown'], defaults, ['yacd'])).toEqual(['yacd'])
    expect(validateQuickTemplateIds(['unknown'], defaults, ['yacd'])).toEqual(['yacd'])
    expect(validateQuickTemplateIds([], defaults, ['yacd'])).toEqual([])
  })
})
