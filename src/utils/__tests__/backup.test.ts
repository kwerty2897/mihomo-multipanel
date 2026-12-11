import { describe, expect, it } from 'vitest'
import { parseBackup, encodeSecret } from '../backup'
import type { Profile, PanelTemplate } from '../validation'

const templates: PanelTemplate[] = [{ id: 'yacd', name: 'YACD', url: 'https://example.test/?host=%host' }]
const profile: Profile = { id: 5, name: 'Test', controller: 'http://192.168.1.1:9090', panelUrl: 'https://dash.test', secret: 'секрет', templateValues: { token: 'private-value' } }
const payload = { profiles: [profile], settings: { theme: 'dark', animations: false } }
function wrap(version: 2 | 3, inner: unknown) {
  return { app: 'mihomo-multipanel', version, secret: encodeSecret(JSON.stringify(inner)) }
}
describe('backup parsing', () => {
  it('encodes Unicode text as UTF-8 before Base64 conversion', () => {
    const value = 'секрет 🔐 — 東京'
    expect(parseBackup(wrap(2, { ...payload, profiles: [{ ...profile, secret: encodeSecret(value) }], profileSecretsEncoded: true }), templates, ['yacd']).profiles[0].secret).toBe(value)
  })
  it('accepts legacy v1 backups with plain secrets', () => {
    const result = parseBackup({ app: 'mihomo-multipanel', version: 1, ...payload }, templates, ['yacd'])
    expect(result.profiles[0].secret).toBe('секрет')
    expect(result.settings.theme).toBe('dark')
    expect(result.settings.panelTemplates).toEqual(templates)
  })
  it('preserves custom templates and decodes profile secrets in a v3 backup', () => {
    const customTemplates: PanelTemplate[] = [
      ...templates,
      { id: 'custom-zash', name: 'Private Zash', url: 'https://dash.example.test/#/setup?hostname=%host&port=%port&secret=%secret&token={{token}}', variables: [{ name: 'token', label: 'API token', defaultValue: '', sensitive: true, source: 'secret' }] },
    ]
    const inner = { ...payload, profiles: [{ ...profile, secret: encodeSecret(profile.secret ?? '') }], profileSecretsEncoded: true, settings: { ...payload.settings, panelTemplates: customTemplates } }
    const result = parseBackup(wrap(3, inner), templates, ['yacd'])
    expect(result.settings.panelTemplates).toEqual(customTemplates)
    expect(result.profiles[0].secret).toBe('секрет')
    expect(result.profiles[0].templateValues).toEqual({ token: 'private-value' })
    expect((result.settings.panelTemplates as PanelTemplate[])[1].variables).toEqual([{ name: 'token', label: 'API token', defaultValue: '', sensitive: true, source: 'secret' }])
  })
  it('restores supported interface languages and ignores unsupported values', () => {
    const backupWithLanguage = (language?: string) => wrap(3, {
      ...payload,
      profiles: [{ ...profile, secret: encodeSecret(profile.secret ?? '') }],
      profileSecretsEncoded: true,
      settings: language === undefined ? {} : { language },
    })
    expect(parseBackup(backupWithLanguage('ru'), templates, ['yacd']).settings.language).toBe('ru')
    expect(parseBackup(backupWithLanguage('en'), templates, ['yacd']).settings.language).toBe('en')
    expect(parseBackup(backupWithLanguage('de'), templates, ['yacd']).settings.language).toBeUndefined()
    expect(parseBackup(backupWithLanguage(), templates, ['yacd']).settings.language).toBeUndefined()
  })
  it('preserves an intentionally empty dashboard template list', () => {
    const result = parseBackup(wrap(2, { ...payload, settings: { panelTemplates: [] } }), templates, ['yacd'])
    expect(result.settings.panelTemplates).toEqual([])
  })
  it('decodes v3 profile secrets and normalizes settings', () => {
    const inner = { ...payload, profiles: [{ ...profile, secret: encodeSecret(profile.secret ?? '') }], profileSecretsEncoded: true }
    const result = parseBackup(wrap(3, inner), templates, ['yacd'])
    expect(result.profiles[0].secret).toBe('секрет')
    expect(result.settings.theme).toBe('dark')
    expect(result.settings.animations).toBe(false)
  })
  it('preserves an explicitly selected backend protocol when restoring profiles', () => {
    const secureProfile = { ...profile, backendProtocol: 'https' as const }
    const result = parseBackup(wrap(2, { profiles: [secureProfile], settings: {} }), templates, ['yacd'])
    expect(result.profiles[0].backendProtocol).toBe('https')
  })
  it('accepts v2 envelopes with unencoded profile secrets', () => {
    const result = parseBackup(wrap(2, payload), templates, ['yacd'])
    expect(result.profiles[0].secret).toBe('секрет')
  })
  it('normalizes invalid settings without rejecting valid profiles', () => {
    const inner = { profiles: [profile], settings: { theme: 'invalid', animations: 'yes', hidePanelToolbar: 1, panelTemplates: [{ id: 'bad', name: 'Bad', url: 'javascript:alert(1)' }], quickTemplateIds: ['missing'] } }
    const result = parseBackup(wrap(2, inner), templates, ['yacd'])
    expect(result.settings.theme).toBe('system')
    expect(result.settings.animations).toBe(true)
    expect(result.settings.hidePanelToolbar).toBe(false)
    expect(result.settings.panelTemplates).toEqual(templates)
    expect(result.settings.quickTemplateIds).toEqual(['yacd'])
  })
  it('rejects duplicate profile IDs', () => {
    expect(() => parseBackup({ app: 'mihomo-multipanel', version: 1, profiles: [profile, profile] }, templates, ['yacd'])).toThrow('duplicate connection IDs')
  })
  it('rejects malformed entries and corrupt encoded secrets', () => {
    expect(() => parseBackup({ app: 'mihomo-multipanel', version: 1, profiles: [{ ...profile, id: -1 }] }, templates, ['yacd'])).toThrow('invalid connection entries')
    const corrupt = { ...payload, profiles: [{ ...profile, secret: '%%%bad%%%' }], profileSecretsEncoded: true }
    expect(() => parseBackup(wrap(3, corrupt), templates, ['yacd'])).toThrow('invalid encoded secrets')
  })
  it('rejects unknown format and corrupt envelope', () => {
    expect(() => parseBackup({ app: 'other', version: 1, profiles: [] }, templates, ['yacd'])).toThrow('Unsupported backup')
    expect(() => parseBackup({ app: 'mihomo-multipanel', version: 3, secret: '%%%bad%%%' }, templates, ['yacd'])).toThrow('corrupted')
  })
})
