export type TemplateVariable = {
  name: string
  label: string
  defaultValue?: string
  sensitive?: boolean
  source?: 'custom' | 'host' | 'port' | 'secret'
}

export type Profile = {
  id: number
  name: string
  deviceName?: string
  showControllerIp?: boolean
  deviceGroupId?: string
  controller: string
  panelUrl: string
  panelTemplateId?: string
  host?: string
  port?: string
  secret?: string
  mihomoUrl?: string
  backendProtocol?: 'http' | 'https'
  httpCompatibilityEnabled?: boolean
  templateValues?: Record<string, string>
  sensitiveTemplateVariables?: string[]
}

export type PanelTemplate = {
  id: string
  name: string
  url: string
  httpCompatibilityEnabled?: boolean
  variables?: TemplateVariable[]
}

export function resolveBackendProtocol(saved: unknown, controller: string): 'http' | 'https' {
  if (saved === 'http' || saved === 'https') return saved
  try {
    return new URL(controller).protocol === 'https:' ? 'https' : 'http'
  } catch {
    return 'http'
  }
}

export function normalizeUrl(value: string) {
  const v = value.trim()
  if (!v) return ''
  try {
    const url = new URL(v.includes('://') ? v : 'http://' + v)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return ''
    if (url.pathname === '/' && !url.search && !url.hash) return url.origin
    return url.toString()
  } catch {
    return ''
  }
}
function isCredentialFreeUrl(value: string) {
  try {
    const raw = value.trim()
    const url = new URL(raw.includes('://') ? raw : 'http://' + raw)
    return ['http:', 'https:'].includes(url.protocol)
      && !!url.hostname
      && !url.username
      && !url.password
  } catch {
    return false
  }
}
export function isValidProfile(item: unknown): item is Profile {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false
  const p = item as Partial<Profile>
  if (
    !Number.isSafeInteger(p.id)
    || (p.id as number) <= 0
    || typeof p.name !== 'string'
    || typeof p.controller !== 'string'
    || typeof p.panelUrl !== 'string'
  ) return false
  if (!isCredentialFreeUrl(p.controller) || !isCredentialFreeUrl(p.panelUrl)) return false
  if (p.deviceGroupId !== undefined && typeof p.deviceGroupId !== 'string') return false
  if (p.deviceName !== undefined && typeof p.deviceName !== 'string') return false
  if (p.showControllerIp !== undefined && typeof p.showControllerIp !== 'boolean') return false
  if (p.panelTemplateId !== undefined && typeof p.panelTemplateId !== 'string') return false
  if (p.host !== undefined && typeof p.host !== 'string') return false
  if (p.port !== undefined && typeof p.port !== 'string') return false
  if (p.secret !== undefined && typeof p.secret !== 'string') return false
  if (p.mihomoUrl !== undefined && (typeof p.mihomoUrl !== 'string' || (p.mihomoUrl.trim() !== '' && !isCredentialFreeUrl(p.mihomoUrl)))) return false
  if (p.backendProtocol !== undefined && p.backendProtocol !== 'http' && p.backendProtocol !== 'https') return false
  if (p.httpCompatibilityEnabled !== undefined && typeof p.httpCompatibilityEnabled !== 'boolean') return false
  if (
    p.templateValues !== undefined
    && (
      !p.templateValues
      || typeof p.templateValues !== 'object'
      || Array.isArray(p.templateValues)
      || Object.values(p.templateValues).some(value => typeof value !== 'string')
    )
  ) return false
  if (
    p.sensitiveTemplateVariables !== undefined
    && (
      !Array.isArray(p.sensitiveTemplateVariables)
      || p.sensitiveTemplateVariables.some(name => typeof name !== 'string')
    )
  ) return false
  return true
}
export function isValidTemplateUrl(value: string) {
  const sample = value.trim()
    .replace(/%host(?![a-zA-Z0-9_])/g, '192.0.2.1')
    .replace(/%port(?![a-zA-Z0-9_])/g, '9090')
    .replace(/%secret(?![a-zA-Z0-9_])/g, 'sample-secret')
    .replace(/%httphostname(?![a-zA-Z0-9_])|%http(?![a-zA-Z0-9_])/g, '')
    .replace(/\{\{\s*[a-zA-Z][a-zA-Z0-9_]{0,31}\s*\}\}/g, 'sample-value')
    .replace(/%(?![0-9A-Fa-f]{2})([a-zA-Z][a-zA-Z0-9_]{0,31})/g, 'sample-value')
  try {
    const url = new URL(sample)
    return ['http:', 'https:'].includes(url.protocol)
      && !!url.hostname
      && !url.username
      && !url.password
  } catch {
    return false
  }
}
const VARIABLE_NAME = /^[a-zA-Z][a-zA-Z0-9_]{0,31}$/
const RESERVED_VARIABLE_NAMES = new Set(['host', 'port', 'secret', 'http'])

export function detectTemplateVariableNames(url: string): string[] {
  const names = new Set<string>()
  const normalizedUrl = url.replace(/%httphostname(?![a-zA-Z0-9_])|%http(?![a-zA-Z0-9_])/g, '')
  const patterns = [
    /\{\{\s*([a-zA-Z][a-zA-Z0-9_]{0,31})\s*\}\}/g,
    /%(?![0-9A-Fa-f]{2})([a-zA-Z][a-zA-Z0-9_]{0,31})/g,
  ]
  for (const pattern of patterns) {
    for (const match of normalizedUrl.matchAll(pattern)) {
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

/** Mask values of custom template variables marked as sensitive before displaying a rendered URL. */
export function maskSensitiveTemplateValues(
  value: string,
  variables: TemplateVariable[] | undefined,
  values: Record<string, string> | undefined,
): string {
  let safe = value
  for (const variable of variables || []) {
    if (!variable.sensitive) continue
    const raw = values?.[variable.name]
    if (typeof raw !== 'string' || !raw) continue
    const encoded = encodeURIComponent(raw)
    safe = safe.split(encoded).join('••••••')
    if (raw !== encoded) safe = safe.split(raw).join('••••••')
  }
  return safe
}

function normalizeTemplateVariable(value: unknown): TemplateVariable | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null

  const variable = value as Partial<TemplateVariable>
  if (
    typeof variable.name !== 'string'
    || !VARIABLE_NAME.test(variable.name)
    || RESERVED_VARIABLE_NAMES.has(variable.name.toLowerCase())
    || typeof variable.label !== 'string'
  ) return null

  return {
    name: variable.name,
    label: variable.label.trim() || variable.name,
    ...(typeof variable.defaultValue === 'string' ? { defaultValue: variable.defaultValue } : {}),
    ...(typeof variable.sensitive === 'boolean' ? { sensitive: variable.sensitive } : {}),
    ...(['custom', 'host', 'port', 'secret'].includes(String(variable.source))
      ? { source: variable.source as TemplateVariable['source'] }
      : {}),
  }
}

export function validateTemplates(value: unknown, defaults: PanelTemplate[]): PanelTemplate[] {
  if (!Array.isArray(value)) return defaults
  const ids = new Set<string>()
  const names = new Set<string>()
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
    const existingVariables = rawVariables
      .map(normalizeTemplateVariable)
      .filter((variable): variable is TemplateVariable => variable !== null)
    const variables = reconcileTemplateVariables(url, existingVariables)
    validated.push({
      id,
      name,
      url,
      ...(typeof t.httpCompatibilityEnabled === 'boolean'
        ? { httpCompatibilityEnabled: t.httpCompatibilityEnabled }
        : {}),
      ...(variables.length ? { variables } : {}),
    })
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
      : {
        ...template,
        httpCompatibilityEnabled: template.id === 'metacubexd'
          && (template.url === legacyMetaCubeUrl || template.url === currentMetaCube?.url),
      }
    return template.id === 'metacubexd' && template.url === legacyMetaCubeUrl && currentMetaCube
      ? {
        ...withCompatibility,
        url: currentMetaCube.url,
        httpCompatibilityEnabled: typeof template.httpCompatibilityEnabled === 'boolean'
          ? template.httpCompatibilityEnabled
          : true,
      }
      : withCompatibility
  })
  return migrated
}

export function migrateLegacyTemplates(value: unknown, defaults: PanelTemplate[]): PanelTemplate[] {
  const migrated = migrateLegacyTemplateEntries(value, defaults)
  return validateTemplates(migrated ?? value, defaults)
}

// Older app versions saved an empty variables array for templates without custom placeholders.
// Treat that as equivalent to an omitted optional field so one harmless shape difference
// cannot block persistence of every application setting.
export function areStoredTemplatesValid(value: unknown, defaults: PanelTemplate[]): boolean {
  const migrated = migrateLegacyTemplateEntries(value, defaults)
  if (!migrated) return false
  if (migrated.some(item => !!item && typeof item === 'object' && !Array.isArray(item)
    && 'variables' in item && !Array.isArray((item as Partial<PanelTemplate>).variables))) return false

  const normalized = validateTemplates(migrated, defaults)
  if (normalized.length !== migrated.length) return false
  const comparable = (templates: unknown[]) => templates.map(item => {
    const template = item as Partial<PanelTemplate>
    return {
      id: template.id,
      name: template.name,
      url: template.url,
      ...(typeof template.httpCompatibilityEnabled === 'boolean'
        ? { httpCompatibilityEnabled: template.httpCompatibilityEnabled }
        : {}),
      ...(Array.isArray(template.variables) && template.variables.length > 0
        ? { variables: template.variables }
        : {}),
    }
  })
  return JSON.stringify(comparable(normalized)) === JSON.stringify(comparable(migrated))
}

export function validateQuickTemplateIds(value: unknown, templates: PanelTemplate[], defaultIds: string[]): string[] {
  const validIds = new Set(templates.map(t => t.id))
  const candidate = Array.isArray(value)
    ? value.filter((id): id is string => typeof id === 'string' && validIds.has(id))
    : defaultIds.filter(id => validIds.has(id))
  // Recover defaults if a non-empty imported shortcut list contains no valid IDs.
  const recovered = Array.isArray(value) && value.length > 0 && candidate.length === 0
    ? defaultIds.filter(id => validIds.has(id))
    : candidate
  return Array.from(new Set(recovered))
}

/**
 * Resolve dashboard URL placeholders. An unset secret removes its complete
 * query parameter without leaving empty or doubled separators.
 */
export function renderTemplateUrl(
  template: string,
  values: {
    host: string
    port: string
    secret: string
    allowHttp: boolean
    custom?: Record<string, string>
    sources?: Record<string, 'custom' | 'host' | 'port' | 'secret'>
  },
) {
  let result = template
  const secretAliases = Object.entries(values.sources || {})
    .filter(([, source]) => source === 'secret')
    .map(([name]) => name)
  const emptySecretNames = ['secret', ...secretAliases].filter(name => {
    const isSecretAlias = name === 'secret' || values.sources?.[name] === 'secret'
    return !(isSecretAlias ? values.secret : values.custom?.[name])
  })
  result = result.replace(/([?&#])([^?&#=]+)=(%[a-zA-Z][a-zA-Z0-9_]{0,31}|\{\{\s*([a-zA-Z][a-zA-Z0-9_]{0,31})\s*\}\})(?=([&#]|$))/g,
    (match, separator: string, _key: string, placeholder: string, doubleName: string | undefined, next: string | undefined) => {
      const name = placeholder.startsWith('%') ? placeholder.slice(1) : doubleName
      if (!name || !emptySecretNames.includes(name)) return match
      return separator === '?' && next === '&' ? '?' : ''
    })
  if (emptySecretNames.length) {
    result = result
      .replace(/\?&(?=[^?&#=]+=)/g, '?')
      .replace(/\?&?(?=#|$)|&(?=#|$)/g, '')
  }
  const variableValue = (name: string) => {
    const source = values.sources?.[name] || 'custom'
    if (source === 'host') return values.host.trim()
    if (source === 'port') return values.port.trim()
    if (source === 'secret') return values.secret
    return values.custom?.[name] ?? ''
  }
  return result
    .replace(/%httphostname(?![a-zA-Z0-9_])/g, values.allowHttp ? 'http=true&hostname' : 'hostname')
    .replace(/%http(?![a-zA-Z0-9_])/g, values.allowHttp ? 'http=true&' : '')
    .replace(/%host(?![a-zA-Z0-9_])/g, encodeURIComponent(values.host.trim()))
    .replace(/%port(?![a-zA-Z0-9_])/g, encodeURIComponent(values.port.trim()))
    .replace(/%secret(?![a-zA-Z0-9_])/g, encodeURIComponent(values.secret))
    .replace(/\{\{\s*([a-zA-Z][a-zA-Z0-9_]{0,31})\s*\}\}/g, (_match, name: string) => encodeURIComponent(variableValue(name)))
    .replace(
      /%(?![0-9A-Fa-f]{2})([a-zA-Z][a-zA-Z0-9_]{0,31})/g,
      (match, name: string) => RESERVED_VARIABLE_NAMES.has(name.toLowerCase())
        ? match
        : encodeURIComponent(variableValue(name)),
    )
}
export function appendTemplateVariable(url: string, name: string) {
  const hasTrailingSeparator = /[?&]$/.test(url)
  const separator = hasTrailingSeparator ? '' : url.includes('?') ? '&' : '?'
  return `${url}${separator}${encodeURIComponent(name)}=%${name}`
}

export function resolveProfileName(
  name: string,
  presetName: string | undefined,
  fallback: string,
) {
  return name.trim() || presetName || fallback
}
