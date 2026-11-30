import { describe, expect, it } from 'vitest'
import { parseBackup, encodeSecret } from '../backup'
import type { Profile, PanelTemplate } from '../validation'

const templates: PanelTemplate[] = [{ id: 'yacd', name: 'YACD', url: 'https://example.test/?host=%host' }]
const profile: Profile = { id: 5, name: 'Test', controller: 'http://192.168.1.1:9090', panelUrl: 'https://dash.test', secret: 'секрет' }
const payload = { profiles: [profile], settings: { theme: 'dark', animations: false } }
function wrap(version: 2 | 3, inner: unknown) {
  return { app: 'mihomo-multipanel', version, secret: encodeSecret(JSON.stringify(inner)) }
}
describe('backup parsing', () => {
  it('accepts legacy v1 backups with plain secrets', () => {
    expect(parseBackup({ app: 'mihomo-multipanel', version: 1, ...payload }, templates, ['yacd']).profiles[0].secret).toBe('секрет')
  })
  it('decodes v3 profile secrets and normalizes settings', () => {
    const inner = { ...payload, profiles: [{ ...profile, secret: encodeSecret(profile.secret ?? '') }], profileSecretsEncoded: true }
    const result = parseBackup(wrap(3, inner), templates, ['yacd'])
    expect(result.profiles[0].secret).toBe('секрет')
    expect(result.settings.theme).toBe('dark')
    expect(result.settings.animations).toBe(false)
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
