import { isValidProfile, validateQuickTemplateIds, validateTemplates, type Profile, type PanelTemplate } from './validation'

export function encodeSecret(value: string) {
  return btoa(Array.from(new TextEncoder().encode(value), byte => String.fromCharCode(byte)).join(''))
}
function decodeSecret(value: string) {
  const bytes = Uint8Array.from(atob(value), char => char.charCodeAt(0))
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
}
export type BackupSettings = Record<string, unknown>
export function parseBackup(data: unknown, defaults: PanelTemplate[], defaultQuickIds: string[]): { profiles: Profile[]; settings: BackupSettings } {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid backup file.')
  const outer = data as { app?: unknown; version?: unknown; profiles?: unknown; settings?: unknown; secret?: unknown }
  if (outer.app !== 'mihomo-multipanel') throw new Error('Unsupported backup format.')
  let backup: { profiles?: unknown; settings?: unknown; profileSecretsEncoded?: unknown }
  if (outer.version === 1) backup = outer
  else if ((outer.version === 2 || outer.version === 3) && typeof outer.secret === 'string') {
    let decoded: string
    try { decoded = decodeSecret(outer.secret) } catch { throw new Error('Backup data is corrupted.') }
    try { backup = JSON.parse(decoded) } catch { throw new Error('Backup data is corrupted.') }
  } else throw new Error('Unsupported backup format.')
  if (!backup || typeof backup !== 'object' || !Array.isArray(backup.profiles)) throw new Error('Backup contains no valid connection list.')
  let profileData: unknown[] = backup.profiles
  if (outer.version === 3 || backup.profileSecretsEncoded === true) {
    try {
      profileData = profileData.map(item => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error()
        const p = item as Record<string, unknown>
        return { ...p, secret: typeof p.secret === 'string' ? decodeSecret(p.secret) : '' }
      })
    } catch { throw new Error('Backup contains invalid encoded secrets.') }
  }
  const profiles = profileData.filter(isValidProfile)
  if (profiles.length !== profileData.length) throw new Error('Backup contains invalid connection entries.')
  if (new Set(profiles.map(p => p.id)).size !== profiles.length) throw new Error('Backup contains duplicate connection IDs.')
  const settings = backup.settings && typeof backup.settings === 'object' && !Array.isArray(backup.settings) ? backup.settings as BackupSettings : {}
  // Validate settings before returning them so malformed custom template data cannot enter state.
  settings.panelTemplates = validateTemplates(settings.panelTemplates, defaults)
  settings.quickTemplateIds = validateQuickTemplateIds(settings.quickTemplateIds, settings.panelTemplates as PanelTemplate[], defaultQuickIds)
  settings.theme = ['system', 'light', 'dark'].includes(String(settings.theme)) ? settings.theme : 'system'
  settings.language = settings.language === 'en' || settings.language === 'ru' ? settings.language : undefined
  settings.animations = settings.animations !== false
  settings.hidePanelToolbar = settings.hidePanelToolbar === true
  settings.interceptPanelBack = settings.interceptPanelBack !== false
  return { profiles, settings }
}
