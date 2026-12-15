import { describe, expect, it } from 'vitest'
import { appendTemplateVariable, maskSensitiveTemplateValues, resolveBackendProtocol, isValidProfile, isValidTemplateUrl, normalizeUrl, migrateLegacyTemplates, areStoredTemplatesValid, validateQuickTemplateIds, validateTemplates, renderTemplateUrl, resolveProfileName, detectTemplateVariableNames, reconcileTemplateVariables, type Profile, type PanelTemplate } from '../validation'
import { getDeviceGroupKey, groupProfiles } from '../deviceGroups'

const defaults: PanelTemplate[] = [
  { id: 'yacd', name: 'YACD', url: 'https://example.test/?host=%host&secret=%secret' },
  { id: 'zash', name: 'Zash', url: 'https://example.test/#/setup?host=%host' },
]
const profile: Profile = { id: 1, name: 'Router', controller: 'http://192.168.1.1:9090', panelUrl: 'https://dashboard.test', secret: 'abc' }

describe('backend protocol resolution', () => {
  it('preserves an explicitly saved protocol', () => {
    expect(resolveBackendProtocol('https', 'http://router.local:9090')).toBe('https')
    expect(resolveBackendProtocol('http', 'https://router.local:9090')).toBe('http')
  })
  it('infers the protocol from the controller when no valid setting exists', () => {
    expect(resolveBackendProtocol(undefined, 'https://router.local:9090')).toBe('https')
    expect(resolveBackendProtocol(undefined, 'http://router.local:9090')).toBe('http')
    expect(resolveBackendProtocol('invalid', 'https://router.local:9090')).toBe('https')
    expect(resolveBackendProtocol(undefined, 'not a URL')).toBe('http')
  })
})

describe('normalizeUrl', () => {
  it('adds http to bare hosts and trims trailing slash', () => { expect(normalizeUrl(' 192.168.1.1:9090/ ')).toBe('http://192.168.1.1:9090') })
  it('preserves trailing slash on non-root paths', () => { expect(normalizeUrl('https://example.test/dashboard/')).toBe('https://example.test/dashboard/') })
  it('accepts http and https, rejects other schemes and malformed values', () => {
    expect(normalizeUrl('https://example.test/')).toBe('https://example.test')
    expect(normalizeUrl('javascript:alert(1)')).toBe('')
    expect(normalizeUrl('not a url')).toBe('')
    expect(normalizeUrl('')).toBe('')
  })
})
describe('profile validation', () => {
  it('accepts a valid profile', () => { expect(isValidProfile(profile)).toBe(true) })
  it('rejects invalid IDs, urls, and optional field types', () => {
    expect(isValidProfile({ ...profile, id: 1.5 })).toBe(false)
    expect(isValidProfile({ ...profile, id: 0 })).toBe(false)
    expect(isValidProfile({ ...profile, id: -1 })).toBe(false)
    expect(isValidProfile({ ...profile, panelUrl: 'javascript:alert(1)' })).toBe(false)
    expect(isValidProfile({ ...profile, panelUrl: 'https://user:pass@dashboard.test' })).toBe(false)
    expect(isValidProfile({ ...profile, controller: 'https://user:pass@controller.test' })).toBe(false)
    expect(isValidProfile({ ...profile, mihomoUrl: 'https://user:pass@controller.test' })).toBe(false)
    expect(isValidProfile({ ...profile, secret: 5 })).toBe(false)
    expect(isValidProfile({ ...profile, mihomoUrl: 'ftp://example.test' })).toBe(false)
    expect(isValidProfile({ ...profile, backendProtocol: 'ftp' })).toBe(false)
    expect(isValidProfile({ ...profile, backendProtocol: 'https' })).toBe(true)
    expect(isValidProfile({ ...profile, showControllerIp: false })).toBe(true)
    expect(isValidProfile({ ...profile, showControllerIp: 'yes' })).toBe(false)
    expect(isValidProfile({ ...profile, httpCompatibilityEnabled: true })).toBe(true)
    expect(isValidProfile({ ...profile, httpCompatibilityEnabled: 'yes' })).toBe(false)
    expect(isValidProfile({ ...profile, templateValues: { token: 'abc' } })).toBe(true)
    expect(isValidProfile({ ...profile, templateValues: { token: 42 } })).toBe(false)
    expect(isValidProfile({ ...profile, sensitiveTemplateVariables: ['token'] })).toBe(true)
    expect(isValidProfile({ ...profile, sensitiveTemplateVariables: ['token', 42] })).toBe(false)
    expect(isValidProfile([])).toBe(false)
    expect(isValidProfile(null)).toBe(false)
  })
})
describe('dashboard template rendering', () => {
  const values = { host: 'router.local', port: '9090', secret: '', allowHttp: false }

  it('omits an empty secret parameter at the beginning, middle, and end', () => {
    expect(renderTemplateUrl('https://dash.test/?secret=%secret&hostname=%host', values)).toBe('https://dash.test/?hostname=router.local')
    expect(renderTemplateUrl('https://dash.test/?hostname=%host&secret=%secret&port=%port', values)).toBe('https://dash.test/?hostname=router.local&port=9090')
    expect(renderTemplateUrl('https://dash.test/?hostname=%host&secret=%secret', values)).toBe('https://dash.test/?hostname=router.local')
  })

  it('omits an empty secret in hash-router query strings without damaging the route', () => {
    expect(renderTemplateUrl('https://dash.test/#/setup?secret=%secret&hostname=%host', values)).toBe('https://dash.test/#/setup?hostname=router.local')
    expect(renderTemplateUrl('https://dash.test/#/setup?hostname=%host&secret=%secret', values)).toBe('https://dash.test/#/setup?hostname=router.local')
  })

  it('removes a lone empty secret parameter and dangling query separators', () => {
    expect(renderTemplateUrl('https://dash.test/?secret=%secret', values)).toBe('https://dash.test/')
    expect(renderTemplateUrl('https://dash.test/?secret=%secret&', values)).toBe('https://dash.test/')
    expect(renderTemplateUrl('https://dash.test/?hostname=%host&secret=%secret&', values)).toBe('https://dash.test/?hostname=router.local')
    expect(renderTemplateUrl('https://dash.test/#/setup?secret=%secret&', values)).toBe('https://dash.test/#/setup')
    expect(renderTemplateUrl('https://dash.test/#/setup?hostname=%host&secret=%secret&', values)).toBe('https://dash.test/#/setup?hostname=router.local')
  })

  it('preserves and URL-encodes a supplied secret', () => {
    expect(renderTemplateUrl('https://dash.test/?hostname=%host&secret=%secret', { ...values, secret: 'a b&c' })).toBe('https://dash.test/?hostname=router.local&secret=a%20b%26c')
  })

  it('does not alter templates that do not declare the HTTP compatibility placeholder', () => {
    const template = 'https://yacd.example/?hostname=%host&port=%port'
    expect(renderTemplateUrl(template, { ...values, allowHttp: true })).toBe('https://yacd.example/?hostname=router.local&port=9090')
    expect(renderTemplateUrl(template, { ...values, allowHttp: false })).toBe('https://yacd.example/?hostname=router.local&port=9090')
  })

  it('replaces custom placeholders with URL-encoded per-panel values', () => {
    const template = 'https://dash.test/?token=%token&region={{region}}&hostname=%hostname'
    expect(renderTemplateUrl(template, { ...values, custom: { token: 'a b&c', region: 'eu west', hostname: 'router.example' } })).toBe('https://dash.test/?token=a%20b%26c&region=eu%20west&hostname=router.example')
    expect(renderTemplateUrl(template, { ...values, custom: { token: '', region: 'eu', hostname: '' } })).toBe('https://dash.test/?token=&region=eu&hostname=')
  })

  it('adds the HTTP compatibility flag only when the preset setting enables it', () => {
    const template = 'https://dash.test/#/setup?%httphostname=%host&port=%port'
    expect(renderTemplateUrl(template, values)).toBe('https://dash.test/#/setup?hostname=router.local&port=9090')
    expect(renderTemplateUrl(template, { ...values, allowHttp: true })).toBe('https://dash.test/#/setup?http=true&hostname=router.local&port=9090')
  })

  it('updates the MetaCube setup URL when the backend protocol changes', () => {
    const template = 'https://metacubex.github.io/metacubexd/#/setup?%httphostname=%host&port=%port'
    const presetAllowsHttp = true
    const renderForProtocol = (protocol: 'http' | 'https') => renderTemplateUrl(template, {
      ...values,
      allowHttp: presetAllowsHttp && protocol === 'http',
    })
    expect(renderForProtocol('http')).toBe('https://metacubex.github.io/metacubexd/#/setup?http=true&hostname=router.local&port=9090')
    expect(renderForProtocol('https')).toBe('https://metacubex.github.io/metacubexd/#/setup?hostname=router.local&port=9090')
  })
})

describe('preset panel names', () => {
  it('uses the preset name when no custom name is entered', () => {
    expect(resolveProfileName('  ', 'MetaCubeXD', 'http://router.local:9090')).toBe('MetaCubeXD')
  })
  it('preserves a custom name and falls back to the controller without a preset', () => {
    expect(resolveProfileName('  Living room  ', 'YACD', 'http://router.local:9090')).toBe('Living room')
    expect(resolveProfileName('', undefined, 'http://router.local:9090')).toBe('http://router.local:9090')
  })
})

describe('template validation', () => {
  it('supports HTTP(S) templates and placeholders', () => {
    expect(isValidTemplateUrl('https://example.test/?host=%host&port=%port&secret=%secret')).toBe(true)
    expect(isValidTemplateUrl('http://example.test')).toBe(true)
    expect(isValidTemplateUrl('javascript:alert(1)')).toBe(false)
    expect(isValidTemplateUrl('not a url')).toBe(false)
  })
  it('filters malformed and duplicate templates and names', () => {
    expect(validateTemplates([
      defaults[0], { ...defaults[0], id: 'duplicate-id' }, { ...defaults[1], name: ' yAcD ' },
      { id: '', name: 'Invalid', url: 'https://example.test' }, { id: 'bad', name: 'Bad', url: 'javascript:alert(1)' },
    ], defaults)).toEqual([defaults[0]])
  })
  it('migrates the original built-in MetaCubeXD URL and enables its compatibility flag by default', () => {
    const oldMetaCube = { id: 'metacubexd', name: 'MetaCubeXD', url: 'https://metacubex.github.io/metacubexd/#/setup?hostname=%host&port=%port&secret=%secret' }
    const currentMetaCube = { id: 'metacubexd', name: 'MetaCubeXD', url: 'https://metacubex.github.io/metacubexd/#/setup?%httphostname=%host&port=%port&secret=%secret', httpCompatibilityEnabled: true }
    expect(migrateLegacyTemplates([...defaults, oldMetaCube], [...defaults, currentMetaCube])).toEqual([{ ...defaults[0], httpCompatibilityEnabled: false }, { ...defaults[1], httpCompatibilityEnabled: false }, currentMetaCube])
  })
  it('migrates missing per-preset compatibility settings without invalidating existing settings', () => {
    const legacy = [...defaults, { id: 'metacubexd', name: 'MetaCubeXD', url: 'https://metacubex.github.io/metacubexd/#/setup?%httphostname=%host&port=%port&secret=%secret' }]
    const migrated = migrateLegacyTemplates(legacy, [...defaults, { id: 'metacubexd', name: 'MetaCubeXD', url: 'https://metacubex.github.io/metacubexd/#/setup?%httphostname=%host&port=%port&secret=%secret', httpCompatibilityEnabled: true }])
    expect(migrated.find(item => item.id === 'metacubexd')?.httpCompatibilityEnabled).toBe(true)
    expect(migrated.find(item => item.id === 'yacd')?.httpCompatibilityEnabled).toBe(false)
    expect(areStoredTemplatesValid(legacy, [...defaults, { id: 'metacubexd', name: 'MetaCubeXD', url: 'https://metacubex.github.io/metacubexd/#/setup?%httphostname=%host&port=%port&secret=%secret', httpCompatibilityEnabled: true }])).toBe(true)
  })
  it('accepts a known legacy MetaCubeXD preset as safely migratable stored data', () => {
    const oldMetaCube = { id: 'metacubexd', name: 'MetaCubeXD', url: 'https://metacubex.github.io/metacubexd/#/setup?hostname=%host&port=%port&secret=%secret' }
    const currentMetaCube = { id: 'metacubexd', name: 'MetaCubeXD', url: 'https://metacubex.github.io/metacubexd/#/setup?%httphostname=%host&port=%port&secret=%secret' }
    expect(areStoredTemplatesValid([...defaults, oldMetaCube], [...defaults, currentMetaCube])).toBe(true)
    expect(areStoredTemplatesValid([...defaults, { id: '', name: 'Broken', url: 'javascript:alert(1)' }], [...defaults, currentMetaCube])).toBe(false)
  })
  it('accepts templates saved with an empty custom variables array', () => {
    const stored = [
      ...defaults.map(template => ({ ...template, variables: [] })),
      { id: 'custom-empty-vars', name: 'Custom panel', url: 'https://panel.example.test/?host=%host', httpCompatibilityEnabled: false, variables: [] },
    ]
    expect(areStoredTemplatesValid(stored, defaults)).toBe(true)
    expect(areStoredTemplatesValid([
      { id: 'custom-bad-vars', name: 'Broken panel', url: 'https://panel.example.test/?token=%token', variables: [{ name: 'token', label: 42 }] },
    ], defaults)).toBe(false)
  })
  it('does not overwrite a customized MetaCubeXD template', () => {
    const customMetaCube = { id: 'metacubexd', name: 'My MetaCubeXD', url: 'https://example.test/#/setup?hostname=%host' }
    expect(migrateLegacyTemplates([...defaults, customMetaCube], [...defaults, { id: 'metacubexd', name: 'MetaCubeXD', url: 'https://metacubex.github.io/metacubexd/#/setup?%httphostname=%host&port=%port&secret=%secret' }])).toEqual([{ ...defaults[0], httpCompatibilityEnabled: false }, { ...defaults[1], httpCompatibilityEnabled: false }, { ...customMetaCube, httpCompatibilityEnabled: false }])
  })
  it('uses defaults when persisted value is not an array', () => { expect(validateTemplates(null, defaults)).toBe(defaults) })
})
describe('quick shortcut validation', () => {
  it('filters unknown IDs and duplicates while preserving order', () => { expect(validateQuickTemplateIds(['zash', 'unknown', 'zash', 'yacd'], defaults, ['yacd'])).toEqual(['zash', 'yacd']) })
  it('falls back to available defaults', () => { expect(validateQuickTemplateIds(undefined, defaults, ['yacd', 'missing'])).toEqual(['yacd']) })
  it('allows intentionally empty shortcuts', () => { expect(validateQuickTemplateIds([], defaults, ['yacd'])).toEqual([]) })
})


describe('device grouping', () => {
  it('keeps profiles with the same persistent group ID together even if controller URLs differ', async () => {
    const grouped = groupProfiles([
      { ...profile, id: 1, deviceGroupId: 'home-router', controller: 'http://192.168.1.1:9090' },
      { ...profile, id: 2, deviceGroupId: 'home-router', controller: 'http://router.local:9090', name: 'YACD' },
    ])
    expect(grouped).toHaveLength(1)
    expect(grouped[0].groupKey).toBe('home-router')
    expect(grouped[0].dashboards.map(item => item.id)).toEqual([1, 2])
  })

  it('merges legacy profiles with equivalent controller URLs', async () => {
    const grouped = groupProfiles([
      { ...profile, id: 1, controller: 'HTTP://Example.COM:80/' },
      { ...profile, id: 2, controller: 'http://example.com' },
    ])
    expect(grouped).toHaveLength(1)
    expect(grouped[0].groupKey).toBe('http://example.com')
  })

  it('ignores blank group IDs and falls back to the normalized controller', async () => {
    expect(getDeviceGroupKey({ ...profile, deviceGroupId: '   ' })).toBe('http://192.168.1.1:9090')
    expect(getDeviceGroupKey({ ...profile, deviceGroupId: '  home  ' })).toBe('home')
  })

  it('preserves profile order and prefers an explicit device name from any dashboard', async () => {
    const grouped = groupProfiles([
      { ...profile, id: 1, deviceGroupId: 'home', name: 'First dashboard' },
      { ...profile, id: 2, deviceGroupId: 'home', name: 'Second dashboard', deviceName: 'Home router' },
    ])
    expect(grouped[0].dashboards.map(item => item.id)).toEqual([1, 2])
    expect(grouped[0].name).toBe('Home router')
  })
})


describe('custom template variables', () => {
  it('detects percent placeholders and excludes built-in variables and encoded bytes', () => {
    expect(detectTemplateVariableNames('https://dash.test/?token=%token&region=%region&again=%token&host=%host&port=%port&secret=%secret&flag=%http&path=%2F&customHost=%hostname&compat=%httphostname')).toEqual(['token', 'region', 'hostname'])
  })

  it('treats placeholders beginning with http as custom variables, not the HTTP flag', () => {
    const template = 'https://dash.test/#/setup?%httphostname=%host&token=%httpToken'
    expect(detectTemplateVariableNames(template)).toEqual(['httpToken'])
    expect(renderTemplateUrl(template, { host: 'router.local', port: '9090', secret: '', allowHttp: true, custom: { httpToken: 'secure value' } })).toBe('https://dash.test/#/setup?http=true&hostname=router.local&token=secure%20value')
    expect(isValidTemplateUrl(template)).toBe(true)
  })

  it('preserves custom placeholders that start with the MetaCube flag name', () => {
    const template = 'https://dash.test/?token=%httphostname2'
    const values = { host: 'router.local', port: '9090', secret: '', allowHttp: true, custom: { httphostname2: 'custom value' } }
    expect(detectTemplateVariableNames(template)).toEqual(['httphostname2'])
    expect(renderTemplateUrl(template, values)).toBe('https://dash.test/?token=custom%20value')
    expect(isValidTemplateUrl(template)).toBe(true)
  })

  it('detects unique placeholders while excluding reserved built-ins', () => {
    expect(detectTemplateVariableNames('https://dash.test/?token={{token}}&region={{region}}&again={{token}}&host={{host}}')).toEqual(['token', 'region'])
  })
  it('masks sensitive custom variable values in rendered URLs', () => {
    const variables = [
      { name: 'token', label: 'API token', sensitive: true },
      { name: 'region', label: 'Region', sensitive: false },
    ]
    expect(maskSensitiveTemplateValues(
      'https://dash.test/?credential=a%20b%26c&region=eu%20west#token=a%20b%26c',
      variables,
      { token: 'a b&c', region: 'eu west' },
    )).toBe('https://dash.test/?credential=••••••&region=eu%20west#token=••••••')
  })

  it('maps custom placeholder aliases to built-in controller values', () => {
    const template = 'https://dash.test/?address=%router&api={{auth}}&p=%apiPort'
    const values = { host: 'router.local', port: '9090', secret: '', allowHttp: false }
    const sources = { router: 'host' as const, auth: 'secret' as const, apiPort: 'port' as const }
    expect(renderTemplateUrl(template, { ...values, secret: 's3cr et', sources })).toBe('https://dash.test/?address=router.local&api=s3cr%20et&p=9090')
    expect(renderTemplateUrl(template, { ...values, sources })).toBe('https://dash.test/?address=router.local&p=9090')
  })

  it('preserves variable metadata and infers sensitive names', () => {
    const existing = [{ name: 'token', label: 'Access token', defaultValue: 'demo', sensitive: true, source: 'secret' as const }]
    expect(reconcileTemplateVariables('https://dash.test/?token={{token}}&api={{apiKey}}', existing)).toEqual([
      { name: 'token', label: 'Access token', defaultValue: 'demo', sensitive: true, source: 'secret' },
      { name: 'apiKey', label: 'Api Key', defaultValue: '', sensitive: true },
    ])
  })
  it('normalizes and stores only variables referenced by the template URL', () => {
    const templates = validateTemplates([{ id: 'custom', name: 'Custom', url: 'https://dash.test/?token={{token}}', variables: [{ name: 'token', label: 'API token', defaultValue: 'abc', sensitive: true, source: 'secret' }, { name: 'unused', label: 'Unused' }] }], defaults)
    expect(templates[0].variables).toEqual([{ name: 'token', label: 'API token', defaultValue: 'abc', sensitive: true, source: 'secret' }])
    expect(areStoredTemplatesValid([{ id: 'custom', name: 'Custom', url: 'https://dash.test/?token={{token}}', httpCompatibilityEnabled: false, variables: [{ name: 'token', label: 'API token', defaultValue: 'abc', sensitive: true, source: 'secret' }] }], defaults)).toBe(true)
  })
})

describe('template variable URL insertion', () => {
  it('appends a parameter without introducing doubled separators', () => {
    expect(appendTemplateVariable('https://dash.test/path', 'token')).toBe('https://dash.test/path?token=%token')
    expect(appendTemplateVariable('https://dash.test/path?', 'token')).toBe('https://dash.test/path?token=%token')
    expect(appendTemplateVariable('https://dash.test/path?host=%host&', 'token')).toBe('https://dash.test/path?host=%host&token=%token')
    expect(appendTemplateVariable('https://dash.test/#/setup?', 'token')).toBe('https://dash.test/#/setup?token=%token')
  })
})
