export type TemplateVariable = { name: string; label: string; defaultValue?: string; sensitive?: boolean }
export type Profile = { id: number; name: string; deviceName?: string; deviceGroupId?: string; controller: string; panelUrl: string; panelTemplateId?: string; host?: string; port?: string; secret?: string; mihomoUrl?: string; backendProtocol?: 'http' | 'https'; httpCompatibilityEnabled?: boolean; templateValues?: Record<string, string> }
export type PanelTemplate = { id: string; name: string; url: string; httpCompatibilityEnabled?: boolean; variables?: TemplateVariable[] }

export function normalizeUrl(value: string) {
  const v = value.trim()
  if (!v) return ''
  try { const u = new URL(v.includes('://') ? v : 'http://' + v); if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return ''; if (u.pathname === '/' && !u.search && !u.hash) return u.origin; return u.toString() } catch { return '' }
}
function isCredentialFreeUrl(value: string) {
  try { const raw = value.trim(); const u = new URL(raw.includes('://') ? raw : 'http://' + raw); return ['http:', 'https:'].includes(u.protocol) && !!u.hostname && !u.username && !u.password } catch { return false }
}
export function isValidProfile(item: unknown): item is Profile {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false
  const p = item as Partial<Profile>
  if (!Number.isSafeInteger(p.id) || (p.id as number) <= 0 || typeof p.name !== 'string' || typeof p.controller !== 'string' || typeof p.panelUrl !== 'string') return false
  if (!isCredentialFreeUrl(p.controller) || !isCredentialFreeUrl(p.panelUrl)) return false
  if (p.deviceGroupId !== undefined && typeof p.deviceGroupId !== 'string') return false
  if (p.deviceName !== undefined && typeof p.deviceName !== 'string') return false
  if (p.panelTemplateId !== undefined && typeof p.panelTemplateId !== 'string') return false
  if (p.host !== undefined && typeof p.host !== 'string') return false
  if (p.port !== undefined && typeof p.port !== 'string') return false
  if (p.secret !== undefined && typeof p.secret !== 'string') return false
  if (p.mihomoUrl !== undefined && (typeof p.mihomoUrl !== 'string' || (p.mihomoUrl.trim() !== '' && !isCredentialFreeUrl(p.mihomoUrl)))) return false
  if (p.backendProtocol !== undefined && p.backendProtocol !== 'http' && p.backendProtocol !== 'https') return false
  if (p.httpCompatibilityEnabled !== undefined && typeof p.httpCompatibilityEnabled !== 'boolean') return false
  if (p.templateValues !== undefined && (!p.templateValues || typeof p.templateValues !== 'object' || Array.isArray(p.templateValues) || Object.values(p.templateValues).some(value => typeof value !== 'string'))) return false
  return true
}
export function isValidTemplateUrl(value: string) {
  const sample = value.trim().replace(/%host/g, '192.0.2.1').replace(/%port/g, '9090').replace(/%secret/g, 'sample-secret').replace(/%http/g, '').replace(/\{\{\s*[a-zA-Z][a-zA-Z0-9_]{0,31}\s*\}\}/g, 'sample-value').replace(/%(?![0-9A-Fa-f]{2})([a-zA-Z][a-zA-Z0-9_]{0,31})/g, 'sample-value')
  try { const u = new URL(sample); return ['http:', 'https:'].includes(u.protocol) && !!u.hostname && !u.username && !u.password } catch { return false }
}
const VARIABLE_NAME = /^[a-zA-Z][a-zA-Z0-9_]{0,31}$/
const RESERVED_VARIABLE_NAMES = new Set(['host', 'port', 'secret', 'http'])

export function detectTemplateVariableNames(url: string): string[] {
  const names = new Set<string>()
  for (const match of url.matchAll(/\{\{\s*([a-zA-Z][a-zA-Z0-9_]{0,31})\s*\}\}/g)) {
    const name = match[1]
    if (!RESERVED_VARIABLE_NAMES.has(name.toLowerCase())) names.add(name)
  }
  return [...names]
}

export function reconcileTemplateVariables(url: string, existing: TemplateVariable[] = []): TemplateVariable[] {
  const previous = new Map(existing.map(variable => [variable.name, variable]))
  return detectTemplateVariableNames(url).map(name => previous.get(name) || {
    name,
    label: name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/^./, char => char.toUpperCase()),
    defaultValue: '',
    sensitive: /secret|token|password|credential|api.?key|auth/i.test(name),
  })
}

export function validateTemplates(value: unknown, defaults: PanelTemplate[]): PanelTemplate[] {
  if (!Array.isArray(value)) return defaults
  const ids = new Set<string>(), names = new Set<string>()
  const validated: PanelTemplate[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const t = item as Partial<PanelTemplate>
    const id = typeof t.id === 'string' ? t.id.trim() : ''
    const name = typeof t.name === 'string' ? t.name.trim() : ''
    const url = typeof t.url === 'string' ? t.url.trim() : ''
    const normalizedName = name.toLowerCase()
    if (!id || !name || !url || !isValidTemplateUrl(url) || ids.has(id) || names.has(normalizedName)) continue
    ids.add(id)
    names.add(normalizedName)
    const rawVariables = Array.isArray(t.variables) ? t.variables : []
    const variables = reconcileTemplateVariables(url, rawVariables.filter((variable): variable is TemplateVariable => !!variable && typeof variable === 'object' && typeof (variable as TemplateVariable).name === 'string').filter(variable => VARIABLE_NAME.test(variable.name) && !RESERVED_VARIABLE_NAMES.has(variable.name.toLowerCase()) && typeof variable.label === 'string').map(variable => ({ name: variable.name, label: variable.label.trim() || variable.name, ...(typeof variable.defaultValue === 'string' ? { defaultValue: variable.defaultValue } : {}), ...(typeof variable.sensitive === 'boolean' ? { sensitive: variable.sensitive } : {}) })))
    validated.push({ id, name, url, ...(typeof t.httpCompatibilityEnabled === 'boolean' ? { httpCompatibilityEnabled: t.httpCompatibilityEnabled } : {}), ...(variables.length ? { variables } : {}) })
  }
  // If a non-empty template list is entirely invalid, recover with known-safe defaults.
  return value.length > 0 && validated.length === 0 ? defaults : validated
}
// Upgrade the original built-in MetaCubeXD preset without overwriting user-customized templates.
function migrateLegacyTemplateEntries(value: unknown, defaults: PanelTemplate[]): unknown[] | null {
  if (!Array.isArray(value)) return null
  const currentMetaCube = defaults.find(template => template.id === 'metacubexd')
  const legacyMetaCubeUrl = 'https://metacubex.github.io/metacubexd/#/setup?hostname=%host&port=%port&secret=%secret'
  const migrated = value.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item
    const template = item as Partial<PanelTemplate>
    const withCompatibility = typeof template.httpCompatibilityEnabled === 'boolean'
      ? template
      : { ...template, httpCompatibilityEnabled: template.id === 'metacubexd' && (template.url === legacyMetaCubeUrl || template.url === currentMetaCube?.url) }
    return template.id === 'metacubexd' && template.url === legacyMetaCubeUrl && currentMetaCube
      ? { ...withCompatibility, url: currentMetaCube.url, httpCompatibilityEnabled: typeof template.httpCompatibilityEnabled === 'boolean' ? template.httpCompatibilityEnabled : true }
      : withCompatibility
  })
  return migrated
}

export function migrateLegacyTemplates(value: unknown, defaults: PanelTemplate[]): PanelTemplate[] {
  const migrated = migrateLegacyTemplateEntries(value, defaults)
  return validateTemplates(migrated ?? value, defaults)
}

// Stored templates are valid when normalization changes nothing except the known legacy preset migration.
export function areStoredTemplatesValid(value: unknown, defaults: PanelTemplate[]): boolean {
  const migrated = migrateLegacyTemplateEntries(value, defaults)
  if (!migrated) return false
  return JSON.stringify(validateTemplates(migrated, defaults)) === JSON.stringify(migrated)
}

export function validateQuickTemplateIds(value: unknown, templates: PanelTemplate[], defaultIds: string[]): string[] {
  const validIds = new Set(templates.map(t => t.id))
  const candidate = Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string' && validIds.has(id)) : defaultIds.filter(id => validIds.has(id))
  // Recover defaults if a non-empty imported shortcut list contains no valid IDs.
  const recovered = Array.isArray(value) && value.length > 0 && candidate.length === 0 ? defaultIds.filter(id => validIds.has(id)) : candidate
  return Array.from(new Set(recovered))
}

/**
 * Resolve dashboard URL placeholders. An unset secret removes its complete
 * query parameter without leaving empty or doubled separators.
 */
export function renderTemplateUrl(
  template: string,
  values: { host: string; port: string; secret: string; allowHttp: boolean; custom?: Record<string, string> },
) {
  let result = template
  if (!values.secret) {
    result = result
      .replace(/([?&#])([^?&#=]+)=%secret(?=([&#]|$))/g,
        (_match, separator: string, _key: string, next: string | undefined) =>
          separator === '?' && next === '&' ? '?' : '')
      .replace(/\?&(?=[^?&#=]+=)/g, '?')
      // Remove a leftover query separator when the empty secret was the final parameter.
      .replace(/\?&?(?=#|$)|&(?=#|$)/g, '')
  }
  return result
    .replace(/%http/g, values.allowHttp ? 'http=true&' : '')
    .replace(/%host/g, encodeURIComponent(values.host.trim()))
    .replace(/%port/g, encodeURIComponent(values.port.trim()))
    .replace(/%secret/g, encodeURIComponent(values.secret))
    .replace(/\{\{\s*([a-zA-Z][a-zA-Z0-9_]{0,31})\s*\}\}/g, (_match, name: string) => encodeURIComponent(values.custom?.[name] ?? ''))\n    .replace(/%(?![0-9A-Fa-f]{2})([a-zA-Z][a-zA-Z0-9_]{0,31})/g, (match, name: string) => RESERVED_VARIABLE_NAMES.has(name.toLowerCase()) ? match : encodeURIComponent(values.custom?.[name] ?? ''))
}

export function resolveProfileName(name: string, presetName: string | undefined, fallback: string) {
  return name.trim() || presetName || fallback
}export function detectTemplateVariableNames(url: string): string[] {
  const names = new Set<string>()
  const patterns = [
    /\{\{\s*([a-zA-Z][a-zA-Z0-9_]{0,31})\s*\}\}/g,
    /%(?![0-9A-Fa-f]{2})([a-zA-Z][a-zA-Z0-9_]{0,31})/g,
  ]
  for (const pattern of patterns) {
    for (const match of url.matchAll(pattern)) {
      const name = match[1]
      if (!RESERVED_VARIABLE_NAMES.has(name.toLowerCase())) names.add(name)
    }
  }
  return [...names]
}

export function reconcileTemplateVariables(url: string, existing: TemplateVariable[] = []): TemplateVariable[] {
  const previous = new Map(existing.map(variable => [variable.name, variable]))
  return detectTemplateVariableNames(url).map(name => previous.get(name) || {
    name,
    label: name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/^./, char => char.toUpperCase()),
    defaultValue: '',
    sensitive: /secret|token|password|credential|api.?key|auth/i.test(name),
  })
}

export function validateTemplates(value: unknown, defaults: PanelTemplate[]): PanelTemplate[] {
  if (!Array.isArray(value)) return defaults
  const ids = new Set<string>(), names = new Set<string>()
  const validated: PanelTemplate[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const t = item as Partial<PanelTemplate>
    const id = typeof t.id === 'string' ? t.id.trim() : ''
    const name = typeof t.name === 'string' ? t.name.trim() : ''
    const url = typeof t.url === 'string' ? t.url.trim() : ''
    const normalizedName = name.toLowerCase()
    if (!id || !name || !url || !isValidTemplateUrl(url) || ids.has(id) || names.has(normalizedName)) continue
    ids.add(id)
    names.add(normalizedName)
    const rawVariables = Array.isArray(t.variables) ? t.variables : []
    const variables = reconcileTemplateVariables(url, rawVariables.filter((variable): variable is TemplateVariable => !!variable && typeof variable === 'object' && typeof (variable as TemplateVariable).name === 'string').filter(variable => VARIABLE_NAME.test(variable.name) && !RESERVED_VARIABLE_NAMES.has(variable.name.toLowerCase()) && typeof variable.label === 'string').map(variable => ({ name: variable.name, label: variable.label.trim() || variable.name, ...(typeof variable.defaultValue === 'string' ? { defaultValue: variable.defaultValue } : {}), ...(typeof variable.sensitive === 'boolean' ? { sensitive: variable.sensitive } : {}) })))
    validated.push({ id, name, url, ...(typeof t.httpCompatibilityEnabled === 'boolean' ? { httpCompatibilityEnabled: t.httpCompatibilityEnabled } : {}), ...(variables.length ? { variables } : {}) })
  }
  // If a non-empty template list is entirely invalid, recover with known-safe defaults.
  return value.length > 0 && validated.length === 0 ? defaults : validated
}
// Upgrade the original built-in MetaCubeXD preset without overwriting user-customized templates.
function migrateLegacyTemplateEntries(value: unknown, defaults: PanelTemplate[]): unknown[] | null {
  if (!Array.isArray(value)) return null
  const currentMetaCube = defaults.find(template => template.id === 'metacubexd')
  const legacyMetaCubeUrl = 'https://metacubex.github.io/metacubexd/#/setup?hostname=%host&port=%port&secret=%secret'
  const migrated = value.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item
    const template = item as Partial<PanelTemplate>
    const withCompatibility = typeof template.httpCompatibilityEnabled === 'boolean'
      ? template
      : { ...template, httpCompatibilityEnabled: template.id === 'metacubexd' && (template.url === legacyMetaCubeUrl || template.url === currentMetaCube?.url) }
    return template.id === 'metacubexd' && template.url === legacyMetaCubeUrl && currentMetaCube
      ? { ...withCompatibility, url: currentMetaCube.url, httpCompatibilityEnabled: typeof template.httpCompatibilityEnabled === 'boolean' ? template.httpCompatibilityEnabled : true }
      : withCompatibility
  })
  return migrated
}

export function migrateLegacyTemplates(value: unknown, defaults: PanelTemplate[]): PanelTemplate[] {
  const migrated = migrateLegacyTemplateEntries(value, defaults)
  return validateTemplates(migrated ?? value, defaults)
}

// Stored templates are valid when normalization changes nothing except the known legacy preset migration.
export function areStoredTemplatesValid(value: unknown, defaults: PanelTemplate[]): boolean {
  const migrated = migrateLegacyTemplateEntries(value, defaults)
  if (!migrated) return false
  return JSON.stringify(validateTemplates(migrated, defaults)) === JSON.stringify(migrated)
}

export function validateQuickTemplateIds(value: unknown, templates: PanelTemplate[], defaultIds: string[]): string[] {
  const validIds = new Set(templates.map(t => t.id))
  const candidate = Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string' && validIds.has(id)) : defaultIds.filter(id => validIds.has(id))
  // Recover defaults if a non-empty imported shortcut list contains no valid IDs.
  const recovered = Array.isArray(value) && value.length > 0 && candidate.length === 0 ? defaultIds.filter(id => validIds.has(id)) : candidate
  return Array.from(new Set(recovered))
}

/**
 * Resolve dashboard URL placeholders. An unset secret removes its complete
 * query parameter without leaving empty or doubled separators.
 */
export function renderTemplateUrl(
  template: string,
  values: { host: string; port: string; secret: string; allowHttp: boolean; custom?: Record<string, string> },
) {
  let result = template
  if (!values.secret) {
    result = result
      .replace(/([?&#])([^?&#=]+)=%secret(?=([&#]|$))/g,
        (_match, separator: string, _key: string, next: string | undefined) =>
          separator === '?' && next === '&' ? '?' : '')
      .replace(/\?&(?=[^?&#=]+=)/g, '?')
      // Remove a leftover query separator when the empty secret was the final parameter.
      .replace(/\?&?(?=#|$)|&(?=#|$)/g, '')
  }
  return result
    .replace(/%http/g, values.allowHttp ? 'http=true&' : '')
    .replace(/%host/g, encodeURIComponent(values.host.trim()))
    .replace(/%port/g, encodeURIComponent(values.port.trim()))
    .replace(/%secret/g, encodeURIComponent(values.secret))
    .replace(/\{\{\s*([a-zA-Z][a-zA-Z0-9_]{0,31})\s*\}\}/g, (_match, name: string) => encodeURIComponent(values.custom?.[name] ?? ''))\n    .replace(/%(?![0-9A-Fa-f]{2})([a-zA-Z][a-zA-Z0-9_]{0,31})/g, (match, name: string) => RESERVED_VARIABLE_NAMES.has(name.toLowerCase()) ? match : encodeURIComponent(values.custom?.[name] ?? ''))
}

export function resolveProfileName(name: string, presetName: string | undefined, fallback: string) {
  return name.trim() || presetName || fallback
}export function detectTemplateVariableNames(url: string): string[] {
  const names = new Set<string>()
  const patterns = [
    /\{\{\s*([a-zA-Z][a-zA-Z0-9_]{0,31})\s*\}\}/g,
    /%(?![0-9A-Fa-f]{2})([a-zA-Z][a-zA-Z0-9_]{0,31})/g,
  ]
  for (const pattern of patterns) {
    for (const match of url.matchAll(pattern)) {
      const name = match[1]
      if (!RESERVED_VARIABLE_NAMES.has(name.toLowerCase())) names.add(name)
    }
  }
  return [...names]
}

export function reconcileTemplateVariables(url: string, existing: TemplateVariable[] = []): TemplateVariable[] {
  const previous = new Map(existing.map(variable => [variable.name, variable]))
  return detectTemplateVariableNames(url).map(name => previous.get(name) || {
    name,
    label: name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/^./, char => char.toUpperCase()),
    defaultValue: '',
    sensitive: /secret|token|password|credential|api.?key|auth/i.test(name),
  })
}

export function validateTemplates(value: unknown, defaults: PanelTemplate[]): PanelTemplate[] {
  if (!Array.isArray(value)) return defaults
  const ids = new Set<string>(), names = new Set<string>()
  const validated: PanelTemplate[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const t = item as Partial<PanelTemplate>
    const id = typeof t.id === 'string' ? t.id.trim() : ''
    const name = typeof t.name === 'string' ? t.name.trim() : ''
    const url = typeof t.url === 'string' ? t.url.trim() : ''
    const normalizedName = name.toLowerCase()
    if (!id || !name || !url || !isValidTemplateUrl(url) || ids.has(id) || names.has(normalizedName)) continue
    ids.add(id)
    names.add(normalizedName)
    const rawVariables = Array.isArray(t.variables) ? t.variables : []
    const variables = reconcileTemplateVariables(url, rawVariables.filter((variable): variable is TemplateVariable => !!variable && typeof variable === 'object' && typeof (variable as TemplateVariable).name === 'string').filter(variable => VARIABLE_NAME.test(variable.name) && !RESERVED_VARIABLE_NAMES.has(variable.name.toLowerCase()) && typeof variable.label === 'string').map(variable => ({ name: variable.name, label: variable.label.trim() || variable.name, ...(typeof variable.defaultValue === 'string' ? { defaultValue: variable.defaultValue } : {}), ...(typeof variable.sensitive === 'boolean' ? { sensitive: variable.sensitive } : {}) })))
    validated.push({ id, name, url, ...(typeof t.httpCompatibilityEnabled === 'boolean' ? { httpCompatibilityEnabled: t.httpCompatibilityEnabled } : {}), ...(variables.length ? { variables } : {}) })
  }
  // If a non-empty template list is entirely invalid, recover with known-safe defaults.
  return value.length > 0 && validated.length === 0 ? defaults : validated
}
// Upgrade the original built-in MetaCubeXD preset without overwriting user-customized templates.
function migrateLegacyTemplateEntries(value: unknown, defaults: PanelTemplate[]): unknown[] | null {
  if (!Array.isArray(value)) return null
  const currentMetaCube = defaults.find(template => template.id === 'metacubexd')
  const legacyMetaCubeUrl = 'https://metacubex.github.io/metacubexd/#/setup?hostname=%host&port=%port&secret=%secret'
  const migrated = value.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item
    const template = item as Partial<PanelTemplate>
    const withCompatibility = typeof template.httpCompatibilityEnabled === 'boolean'
      ? template
      : { ...template, httpCompatibilityEnabled: template.id === 'metacubexd' && (template.url === legacyMetaCubeUrl || template.url === currentMetaCube?.url) }
    return template.id === 'metacubexd' && template.url === legacyMetaCubeUrl && currentMetaCube
      ? { ...withCompatibility, url: currentMetaCube.url, httpCompatibilityEnabled: typeof template.httpCompatibilityEnabled === 'boolean' ? template.httpCompatibilityEnabled : true }
      : withCompatibility
  })
  return migrated
}

export function migrateLegacyTemplates(value: unknown, defaults: PanelTemplate[]): PanelTemplate[] {
  const migrated = migrateLegacyTemplateEntries(value, defaults)
  return validateTemplates(migrated ?? value, defaults)
}

// Stored templates are valid when normalization changes nothing except the known legacy preset migration.
export function areStoredTemplatesValid(value: unknown, defaults: PanelTemplate[]): boolean {
  const migrated = migrateLegacyTemplateEntries(value, defaults)
  if (!migrated) return false
  return JSON.stringify(validateTemplates(migrated, defaults)) === JSON.stringify(migrated)
}

export function validateQuickTemplateIds(value: unknown, templates: PanelTemplate[], defaultIds: string[]): string[] {
  const validIds = new Set(templates.map(t => t.id))
  const candidate = Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string' && validIds.has(id)) : defaultIds.filter(id => validIds.has(id))
  // Recover defaults if a non-empty imported shortcut list contains no valid IDs.
  const recovered = Array.isArray(value) && value.length > 0 && candidate.length === 0 ? defaultIds.filter(id => validIds.has(id)) : candidate
  return Array.from(new Set(recovered))
}

/**
 * Resolve dashboard URL placeholders. An unset secret removes its complete
 * query parameter without leaving empty or doubled separators.
 */
export function renderTemplateUrl(
  template: string,
  values: { host: string; port: string; secret: string; allowHttp: boolean; custom?: Record<string, string> },
) {
  let result = template
  if (!values.secret) {
    result = result
      .replace(/([?&#])([^?&#=]+)=%secret(?=([&#]|$))/g,
        (_match, separator: string, _key: string, next: string | undefined) =>
          separator === '?' && next === '&' ? '?' : '')
      .replace(/\?&(?=[^?&#=]+=)/g, '?')
      // Remove a leftover query separator when the empty secret was the final parameter.
      .replace(/\?&?(?=#|$)|&(?=#|$)/g, '')
  }
  return result
    .replace(/%http/g, values.allowHttp ? 'http=true&' : '')
    .replace(/%host/g, encodeURIComponent(values.host.trim()))
    .replace(/%port/g, encodeURIComponent(values.port.trim()))
    .replace(/%secret/g, encodeURIComponent(values.secret))
    .replace(/\{\{\s*([a-zA-Z][a-zA-Z0-9_]{0,31})\s*\}\}/g, (_match, name: string) => encodeURIComponent(values.custom?.[name] ?? ''))\n    .replace(/%(?![0-9A-Fa-f]{2})([a-zA-Z][a-zA-Z0-9_]{0,31})/g, (match, name: string) => RESERVED_VARIABLE_NAMES.has(name.toLowerCase()) ? match : encodeURIComponent(values.custom?.[name] ?? ''))
}

export function resolveProfileName(name: string, presetName: string | undefined, fallback: string) {
  return name.trim() || presetName || fallback
}export function detectTemplateVariableNames(url: string): string[] {
  const names = new Set<string>()
  const patterns = [
    /\{\{\s*([a-zA-Z][a-zA-Z0-9_]{0,31})\s*\}\}/g,
    /%(?![0-9A-Fa-f]{2})([a-zA-Z][a-zA-Z0-9_]{0,31})/g,
  ]
  for (const pattern of patterns) {
    for (const match of url.matchAll(pattern)) {
      const name = match[1]
      if (!RESERVED_VARIABLE_NAMES.has(name.toLowerCase())) names.add(name)
    }
  }
  return [...names]
}

export function reconcileTemplateVariables(url: string, existing: TemplateVariable[] = []): TemplateVariable[] {
  const previous = new Map(existing.map(variable => [variable.name, variable]))
  return detectTemplateVariableNames(url).map(name => previous.get(name) || {
    name,
    label: name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/^./, char => char.toUpperCase()),
    defaultValue: '',
    sensitive: /secret|token|password|credential|api.?key|auth/i.test(name),
  })
}

export function validateTemplates(value: unknown, defaults: PanelTemplate[]): PanelTemplate[] {
  if (!Array.isArray(value)) return defaults
  const ids = new Set<string>(), names = new Set<string>()
  const validated: PanelTemplate[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const t = item as Partial<PanelTemplate>
    const id = typeof t.id === 'string' ? t.id.trim() : ''
    const name = typeof t.name === 'string' ? t.name.trim() : ''
    const url = typeof t.url === 'string' ? t.url.trim() : ''
    const normalizedName = name.toLowerCase()
    if (!id || !name || !url || !isValidTemplateUrl(url) || ids.has(id) || names.has(normalizedName)) continue
    ids.add(id)
    names.add(normalizedName)
    const rawVariables = Array.isArray(t.variables) ? t.variables : []
    const variables = reconcileTemplateVariables(url, rawVariables.filter((variable): variable is TemplateVariable => !!variable && typeof variable === 'object' && typeof (variable as TemplateVariable).name === 'string').filter(variable => VARIABLE_NAME.test(variable.name) && !RESERVED_VARIABLE_NAMES.has(variable.name.toLowerCase()) && typeof variable.label === 'string').map(variable => ({ name: variable.name, label: variable.label.trim() || variable.name, ...(typeof variable.defaultValue === 'string' ? { defaultValue: variable.defaultValue } : {}), ...(typeof variable.sensitive === 'boolean' ? { sensitive: variable.sensitive } : {}) })))
    validated.push({ id, name, url, ...(typeof t.httpCompatibilityEnabled === 'boolean' ? { httpCompatibilityEnabled: t.httpCompatibilityEnabled } : {}), ...(variables.length ? { variables } : {}) })
  }
  // If a non-empty template list is entirely invalid, recover with known-safe defaults.
  return value.length > 0 && validated.length === 0 ? defaults : validated
}
// Upgrade the original built-in MetaCubeXD preset without overwriting user-customized templates.
function migrateLegacyTemplateEntries(value: unknown, defaults: PanelTemplate[]): unknown[] | null {
  if (!Array.isArray(value)) return null
  const currentMetaCube = defaults.find(template => template.id === 'metacubexd')
  const legacyMetaCubeUrl = 'https://metacubex.github.io/metacubexd/#/setup?hostname=%host&port=%port&secret=%secret'
  const migrated = value.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item
    const template = item as Partial<PanelTemplate>
    const withCompatibility = typeof template.httpCompatibilityEnabled === 'boolean'
      ? template
      : { ...template, httpCompatibilityEnabled: template.id === 'metacubexd' && (template.url === legacyMetaCubeUrl || template.url === currentMetaCube?.url) }
    return template.id === 'metacubexd' && template.url === legacyMetaCubeUrl && currentMetaCube
      ? { ...withCompatibility, url: currentMetaCube.url, httpCompatibilityEnabled: typeof template.httpCompatibilityEnabled === 'boolean' ? template.httpCompatibilityEnabled : true }
      : withCompatibility
  })
  return migrated
}

export function migrateLegacyTemplates(value: unknown, defaults: PanelTemplate[]): PanelTemplate[] {
  const migrated = migrateLegacyTemplateEntries(value, defaults)
  return validateTemplates(migrated ?? value, defaults)
}

// Stored templates are valid when normalization changes nothing except the known legacy preset migration.
export function areStoredTemplatesValid(value: unknown, defaults: PanelTemplate[]): boolean {
  const migrated = migrateLegacyTemplateEntries(value, defaults)
  if (!migrated) return false
  return JSON.stringify(validateTemplates(migrated, defaults)) === JSON.stringify(migrated)
}

export function validateQuickTemplateIds(value: unknown, templates: PanelTemplate[], defaultIds: string[]): string[] {
  const validIds = new Set(templates.map(t => t.id))
  const candidate = Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string' && validIds.has(id)) : defaultIds.filter(id => validIds.has(id))
  // Recover defaults if a non-empty imported shortcut list contains no valid IDs.
  const recovered = Array.isArray(value) && value.length > 0 && candidate.length === 0 ? defaultIds.filter(id => validIds.has(id)) : candidate
  return Array.from(new Set(recovered))
}

/**
 * Resolve dashboard URL placeholders. An unset secret removes its complete
 * query parameter without leaving empty or doubled separators.
 */
export function renderTemplateUrl(
  template: string,
  values: { host: string; port: string; secret: string; allowHttp: boolean; custom?: Record<string, string> },
) {
  let result = template
  if (!values.secret) {
    result = result
      .replace(/([?&#])([^?&#=]+)=%secret(?=([&#]|$))/g,
        (_match, separator: string, _key: string, next: string | undefined) =>
          separator === '?' && next === '&' ? '?' : '')
      .replace(/\?&(?=[^?&#=]+=)/g, '?')
      // Remove a leftover query separator when the empty secret was the final parameter.
      .replace(/\?&?(?=#|$)|&(?=#|$)/g, '')
  }
  return result
    .replace(/%http/g, values.allowHttp ? 'http=true&' : '')
    .replace(/%host/g, encodeURIComponent(values.host.trim()))
    .replace(/%port/g, encodeURIComponent(values.port.trim()))
    .replace(/%secret/g, encodeURIComponent(values.secret))
    .replace(/\{\{\s*([a-zA-Z][a-zA-Z0-9_]{0,31})\s*\}\}/g, (_match, name: string) => encodeURIComponent(values.custom?.[name] ?? ''))\n    .replace(/%(?![0-9A-Fa-f]{2})([a-zA-Z][a-zA-Z0-9_]{0,31})/g, (match, name: string) => RESERVED_VARIABLE_NAMES.has(name.toLowerCase()) ? match : encodeURIComponent(values.custom?.[name] ?? ''))
}

export function resolveProfileName(name: string, presetName: string | undefined, fallback: string) {
  return name.trim() || presetName || fallback
}
