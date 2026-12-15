<script setup lang="ts">
import { computed, ref, watch, onMounted, onUnmounted } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  isValidProfile,
  isValidTemplateUrl,
  normalizeUrl,
  migrateLegacyTemplates,
  areStoredTemplatesValid,
  renderTemplateUrl,
  resolveProfileName,
  detectTemplateVariableNames,
  reconcileTemplateVariables,
  maskSensitiveTemplateValues,
  resolveBackendProtocol,
  appendTemplateVariable,
  type Profile,
  type PanelTemplate,
  type TemplateVariable,
} from './utils/validation'
import { getControllerIp, getDeviceGroupKey, groupProfiles } from './utils/deviceGroups'
import { reorderDeviceProfiles, reorderDashboardProfiles } from './utils/reordering'
import { parseBackup, encodeSecret } from './utils/backup'
import { formatDashboardCount } from './utils/formatting'

const DEFAULT_TEMPLATES: PanelTemplate[] = [{ id: 'yacd', name: 'YACD', url: 'https://yacd.metacubex.one/?hostname=%host&port=%port&secret=%secret' }, { id: 'zash', name: 'Zash', url: 'https://board.zash.run.place/#/setup?hostname=%host&port=%port&secret=%secret' }, { id: 'metacubexd', name: 'MetaCubeXD', url: 'https://metacubex.github.io/metacubexd/#/setup?%httphostname=%host&port=%port&secret=%secret', httpCompatibilityEnabled: true }]
const defaultQuickTemplateIds = ['yacd', 'zash', 'metacubexd']
const STORAGE_KEY = 'mihomo-multipanel-profiles-v1'
const SETTINGS_KEY = 'mihomo-multipanel-settings-v1'
const settingsStorageBlocked = ref(false)
type Theme = 'system' | 'light' | 'dark'
type Language = 'en' | 'ru'
const savedSettings = (() => {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
    settingsStorageBlocked.value = true
    return {}
  } catch { settingsStorageBlocked.value = true; return {} }
})()
const language = ref<Language>(savedSettings.language === 'en' || savedSettings.language === 'ru' ? savedSettings.language : (navigator.language.toLowerCase().startsWith('ru') ? 'ru' : 'en'))
const { t: translate, locale } = useI18n()
locale.value = language.value
const languageMenuOpen = ref(false)
const theme = ref<Theme>(typeof savedSettings.theme === 'string' && ['system', 'light', 'dark'].includes(savedSettings.theme) ? savedSettings.theme as Theme : 'system')
const animationsEnabled = ref(savedSettings.animations !== false)
const hidePanelToolbar = ref(savedSettings.hidePanelToolbar === true)
const interceptPanelBack = ref(savedSettings.interceptPanelBack !== false)
const panelTemplates = ref<PanelTemplate[]>(migrateLegacyTemplates(savedSettings.panelTemplates, DEFAULT_TEMPLATES))
// Protect against silently replacing partially corrupted settings with normalized defaults.
const knownSettingsAreValid = (() => {
  if ('theme' in savedSettings && !['system', 'light', 'dark'].includes(String(savedSettings.theme))) return false
  if ('language' in savedSettings && !['en', 'ru'].includes(String(savedSettings.language))) return false
  for (const key of ['animations', 'hidePanelToolbar', 'interceptPanelBack']) if (key in savedSettings && typeof savedSettings[key] !== 'boolean') return false
  if ('panelTemplates' in savedSettings) {
    if (!Array.isArray(savedSettings.panelTemplates)) return false
    if (!areStoredTemplatesValid(savedSettings.panelTemplates, DEFAULT_TEMPLATES)) return false
  }
  return true
})()
if (!knownSettingsAreValid) settingsStorageBlocked.value = true

const selectedTemplateId = ref('')
const templatePickerOpen = ref(false)
const revealSecret = ref(false)
const templateName = ref('')
const templateUrl = ref('')
const templateHttpCompatibilityEnabled = ref(false)
const editingTemplateId = ref('')
const templateVariableEditorOpen = ref(false)
const templateVariableDrafts = ref<TemplateVariable[]>([])
const currentTemplateVariables = computed(() => reconcileTemplateVariables(templateUrl.value, templateVariableDrafts.value))
const hasHttpCompatibilityPlaceholder = (value: string) => /%httphostname(?![a-zA-Z0-9_])|%http(?![a-zA-Z0-9_])/.test(value)
const newTemplateVariableName = ref('')
const templateValues = ref<Record<string, string>>({})

const panelOpen = ref(false)
const panelLoading = ref(false)
let panelLoadingTimer: number | undefined
function clearPanelLoadingTimer() { if (panelLoadingTimer !== undefined) window.clearTimeout(panelLoadingTimer); panelLoadingTimer = undefined }
function startPanelLoading() { clearPanelLoadingTimer(); panelLoading.value = true; panelLoadingTimer = window.setTimeout(() => { panelLoading.value = false; panelLoadingTimer = undefined }, 15000) }
function finishPanelLoading() { clearPanelLoadingTimer(); panelLoading.value = false }
const showSettings = ref(false)
const showAbout = ref(false)
const showTemplateSettings = ref(false)
const localNetworkPermissionStatus = ref<'unknown' | 'granted' | 'denied' | 'not_required' | 'error'>('unknown')
const showLocalNetworkPermissionSetting = computed(() => localNetworkPermissionStatus.value === 'granted' || localNetworkPermissionStatus.value === 'denied')
watch(showSettings, value => {
  document.body.style.overflow = value ? 'hidden' : ''
  document.body.style.touchAction = value ? 'none' : ''
})

const themeMenuOpen = ref(false)
const themeLabels = computed<Record<Theme, string>>(() => ({ system: translate('Use system theme'), light: translate('Light'), dark: translate('Dark') }))
const greetingTime = ref(Date.now())
const greeting = computed(() => { const hour = new Date(greetingTime.value).getHours(); return hour < 5 ? translate('Good night') : hour < 12 ? translate('Good morning') : hour < 18 ? translate('Good afternoon') : hour < 22 ? translate('Good evening') : translate('Good night') })
let greetingTimer: number | undefined
function scheduleGreetingRefresh() {
  if (greetingTimer !== undefined) window.clearTimeout(greetingTimer)
  const now = new Date()
  greetingTime.value = now.getTime()
  const nextBoundary = new Date(now)
  const nextHour = [5, 12, 18, 22].find(hour => hour > now.getHours())
  if (nextHour === undefined) nextBoundary.setDate(nextBoundary.getDate() + 1)
  nextBoundary.setHours(nextHour ?? 5, 0, 0, 0)
  greetingTimer = window.setTimeout(scheduleGreetingRefresh, Math.max(0, nextBoundary.getTime() - now.getTime() + 50))
}
function handleGreetingVisibilityChange() {
  if (document.visibilityState === 'visible') scheduleGreetingRefresh()
}
const importInput = ref<HTMLInputElement | null>(null)
const importMessage = ref('')
const backupExportPending = ref(false)
const profileStorageWarning = ref('')
const settingsStorageWarning = ref(settingsStorageBlocked.value ? translate('Stored settings could not be read. They will not be overwritten automatically; import a backup.') : '')
const profileStorageBlocked = ref(false)
type NativeBridgeResponse = { id?: string; palette?: string; status?: 'success' | 'cancelled' | 'error'; permissionStatus?: 'granted' | 'denied' | 'not_required' | 'error'; error?: string }
const nativeBridge = (() => {
  const bridge = (window as Window & { MultiPanelNative?: { postMessage: (message: string) => void; onmessage?: ((event: MessageEvent) => void) | null } }).MultiPanelNative
  const pending = new Map<string, { callback: (response: NativeBridgeResponse) => void; timeout: number }>()
  if (bridge) bridge.onmessage = event => {
    try {
      const response = JSON.parse(String(event.data)) as NativeBridgeResponse
      if (!response.id) return
      const request = pending.get(response.id)
      if (!request) return
      window.clearTimeout(request.timeout)
      pending.delete(response.id)
      request.callback(response)
    } catch { /* ignore malformed native responses */ }
  }
  function request(message: Record<string, unknown>, callback: (response: NativeBridgeResponse) => void, timeoutMs = 30000) {
    if (!bridge) {
      callback({ status: 'error' })
      return false
    }
    const id = 'native-' + Date.now() + '-' + Math.random().toString(36).slice(2)
    const timeout = window.setTimeout(() => {
      pending.delete(id)
      callback({ id, status: 'error' })
    }, timeoutMs)
    pending.set(id, { callback, timeout })
    try {
      bridge.postMessage(JSON.stringify({ ...message, id }))
      return true
    } catch {
      window.clearTimeout(timeout)
      pending.delete(id)
      callback({ id, status: 'error' })
      return false
    }
  }
  return {
    send(message: Record<string, unknown>) {
      if (!bridge) return false
      try {
        bridge.postMessage(JSON.stringify(message))
        return true
      } catch {
        return false
      }
    },
    getPalette(callback: (raw: string) => void) {
      if (!bridge) return
      request({ action: 'getPalette' }, response => callback(response.palette || ''), 10000)
    },
    getLocalNetworkPermission(callback: (status: NonNullable<NativeBridgeResponse['permissionStatus']>) => void) {
      if (!bridge) { callback('not_required'); return }
      request({ action: 'getLocalNetworkPermission' }, response => callback(response.permissionStatus || 'error'), 10000)
    },
    requestLocalNetworkPermission(callback: (status: NonNullable<NativeBridgeResponse['permissionStatus']>) => void) {
      if (!bridge) { callback('not_required'); return }
      request({ action: 'requestLocalNetworkPermission' }, response => callback(response.permissionStatus || 'error'), 120000)
    },
    saveBackup(fileName: string, contents: string, callback: (status: 'success' | 'cancelled' | 'error') => void) {
      return request({ action: 'saveBackup', fileName, contents }, response => {
        callback(response.status === 'success' ? 'success' : response.status === 'cancelled' ? 'cancelled' : 'error')
      }, 300000)
    }
  }
})()

function refreshLocalNetworkPermissionStatus() {
  nativeBridge.getLocalNetworkPermission(status => { localNetworkPermissionStatus.value = status })
}
function requestLocalNetworkAccess() {
  nativeBridge.requestLocalNetworkPermission(status => { localNetworkPermissionStatus.value = status })
}
watch(showSettings, open => { if (open) refreshLocalNetworkPermissionStatus() })

// Persist settings synchronously so a quick app close cannot outrun Vue's queued watcher.
function persistSettings() {
  if (settingsStorageBlocked.value) return
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({
      theme: theme.value,
      animations: animationsEnabled.value,
      hidePanelToolbar: hidePanelToolbar.value,
      interceptPanelBack: interceptPanelBack.value,
      panelTemplates: panelTemplates.value,
      language: language.value,
    }))
    settingsStorageWarning.value = ''
  } catch {
    settingsStorageWarning.value = translate('Settings could not be saved locally. Storage may be full or unavailable.')
  }
}

function handleSettingsVisibilityChange() {
  if (document.visibilityState === 'hidden') persistSettings()
}

watch([theme, animationsEnabled, hidePanelToolbar, interceptPanelBack, panelTemplates, language], persistSettings, {
  immediate: true,
  flush: 'sync',
})

watch(theme, themeValue => {
  const root = document.documentElement
  root.setAttribute('data-theme', themeValue === 'system' ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : themeValue)
  nativeBridge.send({ action: 'setTheme', theme: themeValue })
  applyAndroidPalette()
}, { immediate: true })

watch(animationsEnabled, enabled => {
  const root = document.documentElement
  root.setAttribute('data-animations', enabled ? 'on' : 'off')
  root.setAttribute('data-low-performance', enabled ? 'false' : 'true')
}, { immediate: true })

watch(interceptPanelBack, enabled => {
  nativeBridge.send({ action: 'setBackInterceptEnabled', enabled })
}, { immediate: true })

watch(language, languageValue => {
  locale.value = languageValue
  document.documentElement.lang = languageValue
}, { immediate: true })
function applyAndroidPalette() {
  nativeBridge.getPalette(raw => {
    try {
      if (!raw) return
      const palette = JSON.parse(raw) as Record<string, string>
      for (const [key, value] of Object.entries(palette)) {
        if (/^#[0-9A-Fa-f]{6,8}$/.test(value)) document.documentElement.style.setProperty('--monet-' + key + '-palette', value)
      }
      document.documentElement.setAttribute('data-monet', 'on')
    } catch { /* unavailable on older Android versions */ }
  })
}
const systemThemeQuery = window.matchMedia('(prefers-color-scheme: dark)')
function handleSystemThemeChange() {
  if (theme.value === 'system') {
    document.documentElement.setAttribute('data-theme', systemThemeQuery.matches ? 'dark' : 'light')
    nativeBridge.send({ action: 'setTheme', theme: 'system' })
    applyAndroidPalette()
  }
}
systemThemeQuery.addEventListener('change', handleSystemThemeChange)
function loadSavedProfiles(): Profile[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) { profileStorageBlocked.value = true; profileStorageWarning.value = translate('Stored connections data is invalid. It will not be overwritten automatically; import a backup.'); return [] }
    const ids = new Set<number>()
    const valid = parsed.filter((item): item is Profile => {
      if (!isValidProfile(item) || ids.has(item.id)) return false
      ids.add(item.id)
      return true
    })
    if (valid.length !== parsed.length) { profileStorageBlocked.value = true; profileStorageWarning.value = translate('Some stored connections are invalid. They will not be overwritten automatically; import a backup.') }
    return valid
  } catch { profileStorageBlocked.value = true; profileStorageWarning.value = translate('Stored connections could not be read. They will not be overwritten automatically; import a backup.'); return [] }
}
const profiles = ref<Profile[]>(loadSavedProfiles())
const activeId = ref<number | null>(profiles.value[0]?.id ?? null)
function persistProfiles() {
  if (profileStorageBlocked.value) return
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profiles.value))
    profileStorageWarning.value = ''
  } catch {
    profileStorageWarning.value = translate('Connections could not be saved locally. Storage may be full or unavailable.')
  }
}
watch(profiles, persistProfiles, { flush: 'sync' })
const showAdd = ref(false)
const showEdit = ref(false)
const editingId = ref<number | null>(null)
const name = ref('')
const deviceName = ref('')
const addingNewDevice = ref(false)
const nameManuallyEdited = ref(false)
const host = ref('')
const port = ref('9090')
const secret = ref('')
const mihomoUrl = ref('')
const backendProtocol = ref<'http' | 'https'>('http')
const manualPanelUrl = ref('')
const editTemplatePickerOpen = ref(false)
function scrollInputIntoView(event: FocusEvent) { window.setTimeout(() => (event.target as HTMLElement)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 250) }
const livePanelUrl = computed(() => { const t = panelTemplates.value.find(t => t.id === selectedTemplateId.value); return t ? renderTemplate(t.url) : '' })
const selectedTemplate = computed(() => panelTemplates.value.find(t => t.id === selectedTemplateId.value) || null)
function selectTemplate(id: string) {
  const previousTemplate = selectedTemplate.value
  const shouldUsePresetName = !nameManuallyEdited.value || !name.value.trim() || name.value.trim() === previousTemplate?.name
  selectedTemplateId.value = id
  const nextTemplate = panelTemplates.value.find(template => template.id === id)
  templateValues.value = Object.fromEntries((nextTemplate?.variables || []).filter(variable => !variable.source || variable.source === 'custom').map(variable => [variable.name, templateValues.value[variable.name] ?? variable.defaultValue ?? '']))
  if (shouldUsePresetName) name.value = nextTemplate?.name || ''
}
const editSaveDisabled = computed(() => selectedTemplate.value ? !controllerFromFields() : !normalizeUrl(manualPanelUrl.value))
const addSaveDisabled = computed(() => selectedTemplate.value ? !controllerFromFields() : !normalizeUrl(manualPanelUrl.value))
function safeDisplayUrl(value: string) {
  const sensitiveKey = /secret|token|password|api[_-]?key|auth|credential|access[_-]?key/i
  const maskQuery = (query: string) => query.replace(/([?&#;][^=&#;]*(?:secret|token|password|api[_-]?key|auth|credential|access[_-]?key)[^=&#;]*=)[^&#;]*/gi, '$1••••••')
  try {
    const url = new URL(value)
    if (url.username || url.password) { url.username = '••••'; url.password = '••••' }
    for (const key of Array.from(url.searchParams.keys())) {
      if (sensitiveKey.test(key)) url.searchParams.set(key, '••••••')
    }
    if (url.hash.includes('?')) {
      const hashQueryIndex = url.hash.indexOf('?')
      url.hash = url.hash.slice(0, hashQueryIndex) + maskQuery(url.hash.slice(hashQueryIndex))
    }
    return url.toString().replace(/%E2%80%A2/gi, '•')
  } catch {
    return maskQuery(value).replace(/(#[^?]*\?[^#]*)/g, match => maskQuery(match))
  }
}
function normalizedSecret() { return /^•+$/u.test(secret.value) ? '' : secret.value }
function safeTemplatePreviewUrl(value: string) {
  const variables = (selectedTemplate.value?.variables || []).map(variable => variable.source === 'secret' ? { ...variable, sensitive: true } : variable)
  const values = { ...templateValues.value }
  for (const variable of variables) if (variable.source === 'secret') values[variable.name] = normalizedSecret()
  return safeDisplayUrl(maskSensitiveTemplateValues(value, variables, values))
}
function safeProfilePanelUrl(profile: Profile) {
  const template = panelTemplates.value.find(item => item.id === profile.panelTemplateId)
  const templateVariables = template?.variables || []
  const storedSensitiveVariables = (profile.sensitiveTemplateVariables || []).filter(name => !templateVariables.some(variable => variable.name === name)).map(name => ({ name, label: name, sensitive: true }))
  const variables = [...templateVariables.map(variable => variable.source === 'secret' || profile.sensitiveTemplateVariables?.includes(variable.name) ? { ...variable, sensitive: true } : variable), ...storedSensitiveVariables]
  const sensitiveValues = { ...(profile.templateValues || {}) }
  for (const variable of templateVariables) if (variable.source === 'secret') sensitiveValues[variable.name] = profile.secret || ''
  for (const name of profile.sensitiveTemplateVariables || []) if (!(name in sensitiveValues)) sensitiveValues[name] = profile.secret || profile.templateValues?.[name] || ''
  return safeDisplayUrl(maskSensitiveTemplateValues(profile.panelUrl, variables, sensitiveValues))
}
function renderTemplate(template: string) {
  return renderTemplateUrl(template, {
    host: host.value,
    port: port.value,
    secret: normalizedSecret(),
    allowHttp: selectedTemplate.value?.id === 'metacubexd'
      ? selectedTemplate.value.httpCompatibilityEnabled === true && backendProtocol.value === 'http'
      : selectedTemplate.value?.httpCompatibilityEnabled === true,
    custom: templateValues.value,
    sources: Object.fromEntries((selectedTemplate.value?.variables || []).map(variable => [variable.name, variable.source || 'custom'])),
  })
}
function controllerFromFields() { const raw = host.value.trim().replace(/^https?:\/\//, '').trim(); const pt = port.value.trim(); if (!raw || /[\s/?#@]/.test(raw) || !/^\d{1,5}$/.test(pt) || Number(pt) < 1 || Number(pt) > 65535) return ''; const address = raw.includes(':') && !raw.startsWith('[') ? '[' + raw + ']' : raw; try { const u = new URL(backendProtocol.value + '://' + address + ':' + pt); if (!u.hostname || u.pathname !== '/' || u.search || u.hash) return ''; return u.origin } catch { return '' } }
const current = computed(() => profiles.value.find(p => p.id === activeId.value) ?? null)
const deviceKey = getDeviceGroupKey
const devices = computed(() => groupProfiles(profiles.value))
const deviceSearch = ref('')
const searchableItemCount = computed(() => devices.value.reduce((n, d) => n + d.dashboards.length, 0))
const showDeviceSearch = computed(() => devices.value.length >= 3 || searchableItemCount.value >= 6)
const filteredDevices = computed(() => {
  const q = deviceSearch.value.trim().toLowerCase()
  if (!q) return devices.value
  return devices.value.flatMap(device => {
    const deviceMatch = [device.name, device.controller].some(value => value.toLowerCase().includes(q))
    const dashboards = deviceMatch ? device.dashboards : device.dashboards.filter(d => d.name.toLowerCase().includes(q) || d.panelUrl.toLowerCase().includes(q))
    return dashboards.length ? [{ ...device, dashboards }] : []
  })
})
const expandedDevices = ref<string[]>(devices.value.map(d => d.groupKey))
const pendingDeviceGroupId = ref<string | null>(null)

const suppressDashboardClick = ref(false)
type ReorderDrag = { kind: 'device' | 'dashboard'; key: string; groupKey: string; pointerId: number; startX: number; startY: number; active: boolean }
const reorderDrag = ref<ReorderDrag | null>(null)
const reorderTargetKey = ref('')
function startReorderDrag(kind: ReorderDrag['kind'], key: string, groupKey: string, event: PointerEvent) {
  if (event.pointerType === 'mouse' && event.button !== 0) return
  reorderDrag.value = { kind, key, groupKey, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, active: false }
}
function handleReorderPointerMove(event: PointerEvent) {
  const drag = reorderDrag.value
  if (!drag || drag.pointerId !== event.pointerId) return
  if (!drag.active && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 8) return
  drag.active = true
  const target = document.elementFromPoint(event.clientX, event.clientY)
  if (drag.kind === 'device') {
    const card = target?.closest<HTMLElement>('[data-device-key]')
    reorderTargetKey.value = card?.dataset.deviceKey ? 'device:' + card.dataset.deviceKey : ''
  } else {
    const tile = target?.closest<HTMLElement>('[data-dashboard-id]')
    reorderTargetKey.value = tile?.dataset.deviceKey === drag.groupKey && tile.dataset.dashboardId
      ? 'dashboard:' + tile.dataset.dashboardId
      : ''
  }
}
function finishReorderDrag(event: PointerEvent) {
  const drag = reorderDrag.value
  if (!drag || drag.pointerId !== event.pointerId) return
  if (drag.active) {
    const target = document.elementFromPoint(event.clientX, event.clientY)
    if (drag.kind === 'device') {
      const targetKey = target?.closest<HTMLElement>('[data-device-key]')?.dataset.deviceKey
      if (targetKey && targetKey !== drag.key) profiles.value = reorderDeviceProfiles(profiles.value, drag.key, targetKey)
    } else {
      const tile = target?.closest<HTMLElement>('[data-dashboard-id]')
      const targetId = Number(tile?.dataset.dashboardId)
      if (tile?.dataset.deviceKey === drag.groupKey && Number.isSafeInteger(targetId) && targetId !== Number(drag.key)) {
        profiles.value = reorderDashboardProfiles(profiles.value, Number(drag.key), targetId)
      }
    }
    if (drag.kind === 'dashboard') {
      suppressDashboardClick.value = true
      if (dashboardClickResetTimer !== undefined) window.clearTimeout(dashboardClickResetTimer)
      dashboardClickResetTimer = window.setTimeout(() => {
        suppressDashboardClick.value = false
        dashboardClickResetTimer = undefined
      }, 800)
    }
  }
  reorderDrag.value = null
  reorderTargetKey.value = ''
}
function cancelReorderDrag(event: PointerEvent) {
  if (reorderDrag.value?.pointerId === event.pointerId) {
    reorderDrag.value = null
    reorderTargetKey.value = ''
  }
}
let dashboardLongPressTimer: number | undefined
let dashboardClickResetTimer: number | undefined
function startDashboardLongPress(profile: Profile, event: PointerEvent) {
  if (event.pointerType === 'mouse' && event.button !== 0) return
  if (dashboardLongPressTimer !== undefined) window.clearTimeout(dashboardLongPressTimer)
  dashboardLongPressTimer = window.setTimeout(() => {
    dashboardLongPressTimer = undefined
    suppressDashboardClick.value = true
    prepareEditDashboard(profile)
    if (dashboardClickResetTimer !== undefined) window.clearTimeout(dashboardClickResetTimer)
    dashboardClickResetTimer = window.setTimeout(() => {
      suppressDashboardClick.value = false
      dashboardClickResetTimer = undefined
    }, 1000)
  }, 550)
}
function cancelDashboardLongPress() {
  if (dashboardLongPressTimer !== undefined) window.clearTimeout(dashboardLongPressTimer)
  dashboardLongPressTimer = undefined
}
function openDashboardFromTile(profile: Profile) {
  if (suppressDashboardClick.value) {
    suppressDashboardClick.value = false
    if (dashboardClickResetTimer !== undefined) window.clearTimeout(dashboardClickResetTimer)
    dashboardClickResetTimer = undefined
    return
  }
  openDashboard(profile)
}

function toggleDevice(groupKey: string) { expandedDevices.value = expandedDevices.value.includes(groupKey) ? expandedDevices.value.filter(x => x !== groupKey) : [...expandedDevices.value, groupKey] }
const showDeviceEdit = ref(false)
const editingDeviceController = ref('')
const deviceEditName = ref('')
const deviceShowIp = ref(true)
const appOverlayOpen = computed(() => showSettings.value || showAbout.value || showTemplateSettings.value || showDeviceEdit.value || showEdit.value || showAdd.value)
function prepareEditDevice(device: {groupKey:string;name:string}) { editingDeviceController.value=device.groupKey; deviceEditName.value=device.name; deviceShowIp.value=profiles.value.find(profile=>deviceKey(profile)===device.groupKey)?.showControllerIp!==false; showDeviceEdit.value=true }
function setDeviceIpVisibility(visible: boolean) { deviceShowIp.value=visible; profiles.value=profiles.value.map(p=>deviceKey(p)===editingDeviceController.value?{...p,showControllerIp:visible}:p) }
function saveDeviceName() { const n=deviceEditName.value.trim(); if(!n) return; profiles.value=profiles.value.map(p=>deviceKey(p)===editingDeviceController.value?{...p,deviceName:n,showControllerIp:deviceShowIp.value}:p); showDeviceEdit.value=false }
function prepareEditDashboard(profile: Profile) { addingNewDevice.value = false; backendProtocol.value = resolveBackendProtocol(profile.backendProtocol, profile.controller); editTemplatePickerOpen.value = false; templatePickerOpen.value = false; pendingDeviceGroupId.value = deviceKey(profile); editingId.value=profile.id; name.value=profile.name; nameManuallyEdited.value = !panelTemplates.value.some(template => template.id === profile.panelTemplateId && template.name === profile.name); host.value=profile.host || (() => { try { return new URL(profile.controller).hostname } catch { return profile.controller } })(); port.value=profile.port || (() => { try { return new URL(profile.controller).port || '9090' } catch { return '9090' } })(); secret.value=profile.secret || ''; mihomoUrl.value=profile.mihomoUrl || ''; manualPanelUrl.value=profile.panelUrl; selectedTemplateId.value=profile.panelTemplateId || ''; templateValues.value = { ...Object.fromEntries((panelTemplates.value.find(template => template.id === profile.panelTemplateId)?.variables || []).filter(variable => !variable.source || variable.source === 'custom').map(variable => [variable.name, variable.defaultValue || ''])), ...(profile.templateValues || {}) }; showDeviceEdit.value=false; showEdit.value=true }
function deleteDevice(groupKey:string) { if(!window.confirm(translate('Delete this device and all its dashboards?'))) return; const removed=profiles.value.filter(p=>deviceKey(p)===groupKey); profiles.value=profiles.value.filter(p=>deviceKey(p)!==groupKey); if(removed.some(p=>p.id===activeId.value)){closePanel();activeId.value=profiles.value[0]?.id??null} expandedDevices.value=expandedDevices.value.filter(x=>x!==groupKey) }
function openDashboard(profile: Profile) { activeId.value = profile.id; startPanelLoading(); panelOpen.value = true }
function prepareAddDevice() { deviceName.value = ''; addingNewDevice.value = true; backendProtocol.value = 'http'; templatePickerOpen.value = false; editTemplatePickerOpen.value = false; pendingDeviceGroupId.value = "device-" + Date.now() + "-" + Math.random().toString(36).slice(2,8); selectedTemplateId.value = panelTemplates.value[0]?.id || ""; name.value = panelTemplates.value.find(template => template.id === selectedTemplateId.value)?.name || ""; nameManuallyEdited.value = false; host.value = "127.0.0.1"; port.value = "9090"; secret.value = ""; mihomoUrl.value = ""; manualPanelUrl.value = ""; templateValues.value = Object.fromEntries((panelTemplates.value.find(template => template.id === selectedTemplateId.value)?.variables || []).filter(variable => !variable.source || variable.source === 'custom').map(variable => [variable.name, variable.defaultValue || ''])); showAdd.value = true }
function prepareAddDashboard(device: { groupKey:string; name: string; dashboards: Profile[] }) { deviceName.value = device.name; addingNewDevice.value = false; const sourceProfile = device.dashboards[0]; backendProtocol.value = resolveBackendProtocol(sourceProfile?.backendProtocol, sourceProfile?.controller || ''); templatePickerOpen.value = false; editTemplatePickerOpen.value = false; pendingDeviceGroupId.value = device.groupKey; selectedTemplateId.value = panelTemplates.value[0]?.id || ""; name.value = panelTemplates.value.find(template => template.id === selectedTemplateId.value)?.name || ""; nameManuallyEdited.value = false; host.value = device.dashboards[0]?.host || ""; port.value = device.dashboards[0]?.port || "9090"; secret.value = device.dashboards[0]?.secret || ""; mihomoUrl.value = device.dashboards[0]?.mihomoUrl || ""; manualPanelUrl.value = ""; templateValues.value = Object.fromEntries((panelTemplates.value.find(template => template.id === selectedTemplateId.value)?.variables || []).filter(variable => !variable.source || variable.source === 'custom').map(variable => [variable.name, variable.defaultValue || ''])); showAdd.value = true }

function saveEdit() {
  const selected = panelTemplates.value.find(t => t.id === selectedTemplateId.value)
  const panel = normalizeUrl(selected ? renderTemplate(selected.url) : manualPanelUrl.value)
  const baseController = selected ? controllerFromFields() : (() => { try { return new URL(panel || '').origin } catch { return '' } })()
  if (!baseController || !panel || editingId.value === null) return
  const index = profiles.value.findIndex(p => p.id === editingId.value)
  if (index < 0) return
  const controller = normalizeUrl(mihomoUrl.value) || baseController
  let parsed: URL
  try { parsed = new URL(baseController) } catch { return }
  const updatedProfile = { ...profiles.value[index], deviceGroupId: profiles.value[index].deviceGroupId || pendingDeviceGroupId.value || undefined, name: resolveProfileName(name.value, selected?.name, controller), controller, panelUrl: panel, panelTemplateId: selected?.id || '', host: selected ? (host.value.trim() || parsed.hostname) : parsed.hostname, port: selected ? (port.value.trim() || parsed.port || '9090') : (parsed.port || '9090'), secret: normalizedSecret(), mihomoUrl: normalizeUrl(mihomoUrl.value) || '', templateValues: { ...templateValues.value }, sensitiveTemplateVariables: (selected?.variables || []).filter(variable => variable.sensitive || variable.source === 'secret').map(variable => variable.name), backendProtocol: resolveBackendProtocol(undefined, baseController) }
  profiles.value = profiles.value.map((profile, profileIndex) => profileIndex === index ? updatedProfile : profile)
  showEdit.value = false
  editingId.value = null
  pendingDeviceGroupId.value = null
}
function nextProfileId() { const used = new Set(profiles.value.map(p => p.id)); let id = Date.now(); while (used.has(id) || !Number.isSafeInteger(id)) id++; return id }
function addProfile() {
  const selected = panelTemplates.value.find(t => t.id === selectedTemplateId.value)
  const p = normalizeUrl(selected ? renderTemplate(selected.url) : manualPanelUrl.value)
  const baseController = selected ? controllerFromFields() : (() => { try { return new URL(p || '').origin } catch { return '' } })()
  if (!baseController || !p) return
  const controller = normalizeUrl(mihomoUrl.value) || baseController
  const parsed = (() => { try { return new URL(baseController) } catch { return null } })()
  const item: Profile = { id: nextProfileId(), deviceGroupId: pendingDeviceGroupId.value || ('device-' + Date.now()), showControllerIp: profiles.value.find(profile => deviceKey(profile) === pendingDeviceGroupId.value)?.showControllerIp !== false, deviceName: deviceName.value.trim() || parsed?.hostname || controller, name: resolveProfileName(name.value, selected?.name, controller), controller, panelUrl: p, panelTemplateId: selected?.id || '', host: selected ? (host.value.trim() || parsed?.hostname || '') : (parsed?.hostname || ''), port: selected ? (port.value.trim() || parsed?.port || '9090') : (parsed?.port || '9090'), secret: normalizedSecret(), mihomoUrl: normalizeUrl(mihomoUrl.value) || '', templateValues: { ...templateValues.value }, sensitiveTemplateVariables: (selected?.variables || []).filter(variable => variable.sensitive || variable.source === 'secret').map(variable => variable.name), backendProtocol: resolveBackendProtocol(undefined, baseController) }
  profiles.value = [...profiles.value, item]; activeId.value = item.id; if (!expandedDevices.value.includes(item.deviceGroupId!)) expandedDevices.value.push(item.deviceGroupId!); pendingDeviceGroupId.value = null
  name.value = ''; deviceName.value = ''; addingNewDevice.value = false; nameManuallyEdited.value = false; host.value = ''; port.value = '9090'; mihomoUrl.value = ''; manualPanelUrl.value = ''; selectedTemplateId.value = ''; showAdd.value = false
}
function exportSettings() {
  if (backupExportPending.value) return
  if (profileStorageBlocked.value || settingsStorageBlocked.value) {
    importMessage.value = translate('Backup export is disabled because stored data is damaged or incomplete. Import a valid backup first to avoid exporting partial data.')
    return
  }
  const payload = { settings: { theme: theme.value, animations: animationsEnabled.value, hidePanelToolbar: hidePanelToolbar.value, interceptPanelBack: interceptPanelBack.value, panelTemplates: panelTemplates.value, language: language.value }, profiles: profiles.value.map(p => ({ ...p, secret: encodeSecret(p.secret || '') })), profileSecretsEncoded: true }
  const encoded = encodeSecret(JSON.stringify(payload))
  const backup = { app: 'mihomo-multipanel', version: 3, exportedAt: new Date().toISOString(), secret: encoded }
  const contents = JSON.stringify(backup, null, 2)
  if (new Blob([contents]).size > 10 * 1024 * 1024) {
    importMessage.value = translate('Backup is too large to restore in this app (10 MB limit). Remove some connections or templates and try again.')
    return
  }
  const fileName = 'mihomo-multipanel-backup-' + new Date().toISOString().slice(0, 10) + '.json'
  if ((window as Window & { MultiPanelNative?: { postMessage: (message: string) => void } }).MultiPanelNative) {
    backupExportPending.value = true
    importMessage.value = translate('Choose where to save the backup.')
    const started = nativeBridge.saveBackup(fileName, contents, status => {
      backupExportPending.value = false
      importMessage.value = status === 'success'
        ? translate('Backup exported.')
        : status === 'cancelled'
          ? translate('Backup export cancelled.')
          : translate('Could not save backup. Check available storage and try again.')
    })
    if (!started) backupExportPending.value = false
    return
  }
  const blob = new Blob([contents], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a'); link.href = url; link.download = fileName
  document.body.appendChild(link); link.click(); link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  importMessage.value = translate('Backup exported.')
}
async function importSettings(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  if (file.size > 10 * 1024 * 1024) { importMessage.value = translate('Backup file is too large (10 MB limit).'); input.value = ''; return }
  try {
    const parsed = parseBackup(JSON.parse(await file.text()), DEFAULT_TEMPLATES, defaultQuickTemplateIds)
    const restored = parsed.profiles
    const settings = parsed.settings
    if (!window.confirm(translate('Import {count} connection(s) and settings? This will replace current saved data.', { count: restored.length }))) return
    closePanel()
    profileStorageBlocked.value = false
    settingsStorageBlocked.value = false
    profileStorageWarning.value = ''
    settingsStorageWarning.value = ''
    profiles.value = restored
    activeId.value = restored[0]?.id ?? null
    expandedDevices.value = Array.from(new Set(restored.map(deviceKey)))
    const importedTheme = settings.theme
    language.value = settings.language === 'ru' ? 'ru' : settings.language === 'en' ? 'en' : language.value
    theme.value = ['system', 'light', 'dark'].includes(String(importedTheme)) ? importedTheme as Theme : 'system'
    animationsEnabled.value = settings.animations !== false
    hidePanelToolbar.value = settings.hidePanelToolbar === true
    interceptPanelBack.value = settings.interceptPanelBack === true
    panelTemplates.value = migrateLegacyTemplates(settings.panelTemplates, DEFAULT_TEMPLATES)
    importMessage.value = translate('Backup imported successfully.')
  } catch (error) { importMessage.value = error instanceof Error ? translate(error.message) : translate('Could not import backup.') }
  finally { input.value = '' }
}
function closePanel() { clearPanelLoadingTimer(); panelOpen.value = false; panelLoading.value = false }
function reloadPanel() {
  if (!current.value) return
  startPanelLoading()
  const frame = document.querySelector<HTMLIFrameElement>('.panel-frame')
  if (frame) frame.src = current.value.panelUrl
}
function formatVariablePlaceholder(name: string) { return `%${name}` }
function openTemplateVariableEditor() {
  templateVariableDrafts.value = currentTemplateVariables.value.map(variable => ({ ...variable, source: variable.source || 'custom' }))
  newTemplateVariableName.value = ''
  templateVariableEditorOpen.value = true
}
function addTemplateVariable() {
  const name = newTemplateVariableName.value.trim()
  if (!/^[a-zA-Z][a-zA-Z0-9_]{0,31}$/.test(name) || ['host', 'port', 'secret', 'http'].includes(name.toLowerCase()) || templateVariableDrafts.value.some(variable => variable.name.toLowerCase() === name.toLowerCase()) || detectTemplateVariableNames(templateUrl.value).some(existing => existing.toLowerCase() === name.toLowerCase())) return
  templateVariableDrafts.value = [...templateVariableDrafts.value, { name, label: name.replace(/[_-]+/g, ' ').replace(/^./, char => char.toUpperCase()), defaultValue: '', sensitive: /secret|token|password|credential|api.?key|auth/i.test(name), source: 'custom' }]
  templateUrl.value = appendTemplateVariable(templateUrl.value, name)
  newTemplateVariableName.value = ''
}
function removeTemplateVariable(name: string) {
  const parameterPattern = /([?&#])([^?&#=]+)=(%[a-zA-Z][a-zA-Z0-9_]{0,31}|\{\{\s*[a-zA-Z][a-zA-Z0-9_]{0,31}\s*\}\})(?=([&#]|$))/g
  templateUrl.value = templateUrl.value.replace(parameterPattern, (match, separator: string, _key: string, placeholder: string, next: string | undefined) => {
    const variableName = placeholder.startsWith('%') ? placeholder.slice(1) : placeholder.replace(/[{}\s]/g, '')
    return variableName === name ? (separator === '?' && next === '&' ? '?' : '') : match
  }).replace(new RegExp('%' + name + '(?![a-zA-Z0-9_])|\\{\\{\\s*' + name + '\\s*\\}\\}', 'g'), '')
    .replace(/\?&(?=[^?&#=]+=)/g, '?').replace(/\?&?(?=#|$)|&(?=#|$)/g, '')
  templateVariableDrafts.value = templateVariableDrafts.value.filter(variable => variable.name !== name)
}
function saveTemplateVariableEditor() {
  const detected = new Set(currentTemplateVariables.value.map(variable => variable.name))
  templateVariableDrafts.value = templateVariableDrafts.value.filter(variable => detected.has(variable.name)).map(variable => ({ ...variable, source: variable.source || 'custom', label: variable.label.trim() || variable.name, defaultValue: variable.defaultValue || '' }))
  templateVariableEditorOpen.value = false
}
function saveTemplate() {
  const n = templateName.value.trim(), u = templateUrl.value.trim()
  if (!n || !isValidTemplateUrl(u)) { importMessage.value = translate('Template URL must be a valid HTTP or HTTPS URL.'); return }
  if (panelTemplates.value.some(t => t.name.trim().toLowerCase() === n.toLowerCase() && t.id !== editingTemplateId.value)) { importMessage.value = translate('A template with this name already exists.'); return }
  if (editingTemplateId.value) {
    const i = panelTemplates.value.findIndex(t => t.id === editingTemplateId.value)
    if (i >= 0) panelTemplates.value = panelTemplates.value.map(template => template.id === editingTemplateId.value ? { id: editingTemplateId.value, name: n, url: u, httpCompatibilityEnabled: hasHttpCompatibilityPlaceholder(u) && templateHttpCompatibilityEnabled.value, variables: reconcileTemplateVariables(u, templateVariableDrafts.value) } : template)
  } else {
    let id = 'custom-' + Date.now()
    while (panelTemplates.value.some(t => t.id === id)) id += '-1'
    panelTemplates.value = [...panelTemplates.value, { id, name: n, url: u, httpCompatibilityEnabled: hasHttpCompatibilityPlaceholder(u) && templateHttpCompatibilityEnabled.value, variables: reconcileTemplateVariables(u, templateVariableDrafts.value) }]
  }
  importMessage.value = ''
  templateName.value = ''; templateUrl.value = ''; templateHttpCompatibilityEnabled.value = false; templateVariableDrafts.value = []; newTemplateVariableName.value = ''; editingTemplateId.value = ''
}
function editTemplate(t: PanelTemplate) { editingTemplateId.value = t.id; templateName.value = t.name; templateUrl.value = t.url; templateHttpCompatibilityEnabled.value = t.httpCompatibilityEnabled === true; templateVariableDrafts.value = reconcileTemplateVariables(t.url, t.variables || []).map(variable => ({ ...variable, source: variable.source || 'custom' })) }
function resetTemplatesToDefaults() {
  if (!window.confirm(translate('Replace all current dashboard templates with the defaults? Custom templates will be removed.'))) return
  panelTemplates.value = [...DEFAULT_TEMPLATES]
  selectedTemplateId.value = DEFAULT_TEMPLATES[0]?.id || ''
  editingTemplateId.value = ''
  templateName.value = ''
  templateUrl.value = ''
  templateHttpCompatibilityEnabled.value = false
  templateVariableDrafts.value = []
  templateVariableEditorOpen.value = false
  importMessage.value = translate('Default templates restored.')
}
function deleteTemplate(id: string) {
  panelTemplates.value = panelTemplates.value.filter(template => template.id !== id)
  if (selectedTemplateId.value === id) selectedTemplateId.value = panelTemplates.value[0]?.id || ''
  if (editingTemplateId.value === id) {
    editingTemplateId.value = ''
    templateName.value = ''
    templateUrl.value = ''
    templateHttpCompatibilityEnabled.value = false
    templateVariableDrafts.value = []
    templateVariableEditorOpen.value = false
  }
}
function removeProfile(id: number) {
  profiles.value = profiles.value.filter(p => p.id !== id)
  if (activeId.value === id) {
    closePanel()
    activeId.value = profiles.value[0]?.id ?? null
  }
}

function handleAndroidBack() {
  if (templateVariableEditorOpen.value) { templateVariableEditorOpen.value = false; return }
  // Only dismiss a picker when its owning overlay is visible.
  if (showSettings.value && (themeMenuOpen.value || languageMenuOpen.value)) { themeMenuOpen.value = false; languageMenuOpen.value = false; return }
  if (showEdit.value && editTemplatePickerOpen.value) { editTemplatePickerOpen.value = false; return }
  if (showAdd.value && templatePickerOpen.value) { templatePickerOpen.value = false; return }
  if (showAbout.value) { showAbout.value = false; return }
  if (showTemplateSettings.value) { showTemplateSettings.value = false; return }
  if (showDeviceEdit.value) { showDeviceEdit.value = false; return }
  if (showSettings.value) { showSettings.value = false; themeMenuOpen.value = false; languageMenuOpen.value = false; return }
  if (showEdit.value) { showEdit.value = false; editTemplatePickerOpen.value = false; return }
  if (showAdd.value) { showAdd.value = false; templatePickerOpen.value = false; return }
  if (panelOpen.value) { closePanel(); return }
}
// Inform the native Android activity of panel state; native Back is routed to the app handler.
watch(panelOpen, open => {
  nativeBridge.send({ action: 'setPanelOpen', open })
}, { flush: 'sync' })
watch(appOverlayOpen, open => {
  nativeBridge.send({ action: 'setOverlayOpen', open })
}, { flush: 'sync', immediate: true })
onMounted(() => {
  window.addEventListener('pointermove', handleReorderPointerMove, { passive: true })
  window.addEventListener('pointerup', finishReorderDrag)
  window.addEventListener('pointercancel', cancelReorderDrag)
  scheduleGreetingRefresh()
  document.addEventListener('visibilitychange', handleGreetingVisibilityChange)
  document.addEventListener('visibilitychange', handleSettingsVisibilityChange)
  window.addEventListener('pagehide', persistSettings)
  window.addEventListener('pagehide', persistProfiles)
  window.addEventListener('android-back', handleAndroidBack)
  // Re-send persisted state after Vue has mounted and the native bridge is available.
  nativeBridge.send({ action: 'setBackInterceptEnabled', enabled: interceptPanelBack.value })
  refreshLocalNetworkPermissionStatus()
  nativeBridge.send({ action: 'setPanelOpen', open: panelOpen.value })
  nativeBridge.send({ action: 'setOverlayOpen', open: appOverlayOpen.value })
})
onUnmounted(() => {
  window.removeEventListener('pointermove', handleReorderPointerMove)
  window.removeEventListener('pointerup', finishReorderDrag)
  window.removeEventListener('pointercancel', cancelReorderDrag)
  if (greetingTimer !== undefined) window.clearTimeout(greetingTimer)
  document.removeEventListener('visibilitychange', handleGreetingVisibilityChange)
  document.removeEventListener('visibilitychange', handleSettingsVisibilityChange)
  window.removeEventListener('pagehide', persistSettings)
  window.removeEventListener('pagehide', persistProfiles)
  systemThemeQuery.removeEventListener('change', handleSystemThemeChange)
  window.removeEventListener('android-back', handleAndroidBack)
  document.body.style.overflow = ''
  document.body.style.touchAction = ''
  cancelDashboardLongPress()
  if (dashboardClickResetTimer !== undefined) window.clearTimeout(dashboardClickResetTimer)
  clearPanelLoadingTimer()
})
</script>

<template>
  <main class="shell">
    <section v-if="panelOpen && current" class="panel-viewer" :class="{ toolbarHidden: hidePanelToolbar }">
      <header v-if="!hidePanelToolbar" class="panel-toolbar">
        <button class="panel-toolbar-button" :aria-label="translate('Back to connections')" @click="closePanel">‹</button>
        <div class="panel-toolbar-title"><strong>{{ current.name }}</strong><span>{{ safeProfilePanelUrl(current) }}</span></div>
        <button class="panel-toolbar-button" :aria-label="translate('Reload panel')" @click="reloadPanel">↻</button>
      </header>
      <div v-if="panelLoading" class="panel-loading" :class="{ toolbarHidden: hidePanelToolbar }" role="status" aria-live="polite">{{ translate('Loading dashboard…') }}</div>
      <iframe :key="current.id" class="panel-frame" :src="current.panelUrl" :title="current.name + ' dashboard'" allow="clipboard-write; fullscreen; local-network; loopback-network; local-network-access" allowfullscreen @load="finishPanelLoading" @error="finishPanelLoading"></iframe>
    </section>
    <template v-else>
    <section id="overview" class="hero">
      <div class="hero-top"><h1><em>{{ greeting }}</em></h1><button class="settings-button" :aria-label="translate('Settings')" :title="translate('Settings')" @click="showSettings = true">⚙</button></div>
    </section>
    <section id="connections" class="connection card device-hub">
      <div class="section-heading"><div><span class="eyebrow">{{ translate('DEVICES') }}</span><h2>{{ translate('Your devices') }}</h2></div><button v-if="devices.length" class="section-add-button" type="button" :aria-label="translate('Add device')" :title="translate('Add device')" @click="prepareAddDevice"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button></div>
      <div v-if="showDeviceSearch" class="device-search"><span class="device-search-icon">⌕</span><input v-model="deviceSearch" type="search" :aria-label="translate('Search devices and dashboards')" :placeholder="translate('Search devices or dashboards')"/><button v-if="deviceSearch" type="button" :aria-label="translate('Clear search')" @click="deviceSearch = ''">×</button></div>
      <div v-if="devices.length && deviceSearch && !filteredDevices.length" class="search-empty"><strong>{{ translate('No matches') }}</strong><span>{{ translate('Try another device or dashboard name.') }}</span></div>
      <div v-if="devices.length" class="device-list">
        <article v-for="device in filteredDevices" :key="device.groupKey" class="device-card" :data-device-key="device.groupKey" :class="{ 'is-dragging': reorderDrag?.active && reorderDrag.kind === 'device' && reorderDrag.key === device.groupKey, 'is-drop-target': reorderTargetKey === 'device:' + device.groupKey }">
          <div class="device-heading-row"><div class="device-heading" role="button" tabindex="0" :aria-expanded="expandedDevices.includes(device.groupKey)" :aria-label="(expandedDevices.includes(device.groupKey) ? translate('Collapse ') : translate('Expand ')) + device.name + translate(' dashboards')" @click="toggleDevice(device.groupKey)" @keydown.enter.prevent="toggleDevice(device.groupKey)" @keydown.space.prevent="toggleDevice(device.groupKey)"><div class="device-copy"><strong>{{ device.name }}</strong><span v-if="device.dashboards[0]?.showControllerIp !== false && getControllerIp(device.controller)">{{ getControllerIp(device.controller) }}</span><small>{{ formatDashboardCount(device.dashboards.length, language) }}</small></div></div><div class="device-actions"><button type="button" :aria-label="translate('Add dashboard')" :title="translate('Add dashboard')" @click.stop="prepareAddDashboard(device)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button><button type="button" :aria-label="translate('Rename device')" :title="translate('Rename device')" @click.stop="prepareEditDevice(device)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/></svg></button><button class="reorder-handle device-reorder-handle" type="button" :aria-label="translate('Drag to reorder')" :title="translate('Drag to reorder')" @pointerdown.stop.prevent="startReorderDrag('device', device.groupKey, device.groupKey, $event)" @click.stop.prevent>⠿</button><button type="button" :aria-label="translate('Delete device')" :title="translate('Delete device')" @click.stop="deleteDevice(device.groupKey)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m-11 0 1 14h12l1-14M10 10v6m4-6v6"/></svg></button></div></div>
          <Transition name="device-expand">
          <div v-if="expandedDevices.includes(device.groupKey)" class="device-dashboards">
            <div class="dashboard-grid" :class="'dashboard-count-' + device.dashboards.length">
              <button v-for="dashboard in device.dashboards" :key="dashboard.id" class="dashboard-tile" type="button" :data-dashboard-id="dashboard.id" :data-device-key="device.groupKey" :class="{ 'is-dragging': reorderDrag?.active && reorderDrag.kind === 'dashboard' && reorderDrag.key === String(dashboard.id), 'is-drop-target': reorderTargetKey === 'dashboard:' + dashboard.id }" :aria-label="translate('Open {name} dashboard; long press to edit', { name: dashboard.name })" @pointerdown="startDashboardLongPress(dashboard, $event)" @pointerup="cancelDashboardLongPress" @pointercancel="cancelDashboardLongPress" @pointerleave="cancelDashboardLongPress" @click="openDashboardFromTile(dashboard)"><span class="reorder-handle dashboard-reorder-handle" aria-hidden="true" @pointerdown.stop.prevent="startReorderDrag('dashboard', String(dashboard.id), device.groupKey, $event)" @click.stop.prevent>⠿</span><strong>{{ dashboard.name }}</strong></button>
            </div>
            
          </div>
          </Transition>
        </article>
      </div>
      <div v-else class="empty-state"><div class="empty-state-icon"><span>◇</span><span>⌁</span><span>▦</span></div><h3>{{ translate('Nothing connected yet') }}</h3><p>{{ translate('Add your first Mihomo device to keep its dashboards together in one place.') }}</p><button class="add-button empty-add-button" @click="prepareAddDevice"><span class="plus">＋</span> {{ translate('Add your first device') }}</button></div>
      
    </section>    <footer>{{ translate('EARLY PROTOTYPE') }}</footer>
    </template>

    <Transition name="settings-exit">
    <div v-if="showSettings" class="modal-backdrop" @click.self="showSettings = false">
      <section class="modal card settings-modal">
        <div class="section-heading"><div><span class="eyebrow">{{ translate('PREFERENCES & BACKUP') }}</span><h2>{{ translate('Settings') }}</h2></div><button class="close" :aria-label="translate('Close settings')" @click="showSettings = false">×</button></div>
        <label for="theme-choice">{{ translate('Appearance') }}</label>
        <div class="theme-picker">
          <button id="theme-choice" class="theme-picker-trigger" type="button" :aria-expanded="themeMenuOpen" aria-haspopup="listbox" @click="themeMenuOpen = !themeMenuOpen">
            <span>{{ themeLabels[theme] }}</span><span class="theme-picker-chevron" :class="{ open: themeMenuOpen }">⌄</span>
          </button>
          <div v-if="themeMenuOpen" class="theme-picker-menu" role="listbox" :aria-label="translate('Appearance')">
            <button v-for="option in (['system', 'light', 'dark'] as Theme[])" :key="option" class="theme-picker-option" type="button" role="option" :aria-selected="theme === option" @click="theme = option; themeMenuOpen = false">
              <span>{{ themeLabels[option] }}</span><span v-if="theme === option" class="theme-picker-check">✓</span>
            </button>
          </div>
        </div>
        <label for="language-choice">{{ translate('Language') }}</label>
        <div class="theme-picker">
          <button id="language-choice" class="theme-picker-trigger" type="button" :aria-expanded="languageMenuOpen" aria-haspopup="listbox" @click="languageMenuOpen = !languageMenuOpen">
            <span>{{ language === 'ru' ? translate('Russian') : translate('English') }}</span><span class="theme-picker-chevron" :class="{ open: languageMenuOpen }">⌄</span>
          </button>
          <div v-if="languageMenuOpen" class="theme-picker-menu" role="listbox" :aria-label="translate('Language')">
            <button v-for="option in ([{ value: 'en', label: 'English' }, { value: 'ru', label: 'Russian' }] as const)" :key="option.value" class="theme-picker-option" type="button" role="option" :aria-selected="language === option.value" @click="language = option.value; languageMenuOpen = false">
              <span>{{ translate(option.label) }}</span><span v-if="language === option.value" class="theme-picker-check">✓</span>
            </button>
          </div>
        </div>
        <div v-if="showLocalNetworkPermissionSetting" class="settings-divider"></div>
        <div v-if="showLocalNetworkPermissionSetting" class="animation-setting">
          <div class="animation-setting-copy"><strong>{{ translate('Local network access') }}</strong><span>{{ translate('Allow connections to Mihomo controllers on your local network.') }}</span></div>
          <button class="backup-button" type="button" :disabled="localNetworkPermissionStatus === 'granted'" @click="requestLocalNetworkAccess">{{ translate(localNetworkPermissionStatus === 'granted' ? 'Access granted' : 'Request access') }}</button>
        </div>
        <div v-if="showLocalNetworkPermissionSetting" class="settings-divider"></div>
        <div class="animation-setting">
          <div class="animation-setting-copy"><strong>{{ translate('Interface animations') }}</strong><span>{{ translate('Subtle transitions and button feedback') }}</span></div>
          <button class="switch" type="button" role="switch" :aria-checked="animationsEnabled" :class="{ enabled: animationsEnabled }" @click="animationsEnabled = !animationsEnabled"><span></span></button>
        </div>
        <div class="settings-divider"></div>
        <div class="animation-setting">
          <div class="animation-setting-copy"><strong>{{ translate('Hide dashboard toolbar') }}</strong><span>{{ translate('Hide the in-app back and reload buttons while viewing a panel') }}</span></div>
          <button class="switch" type="button" role="switch" :aria-checked="hidePanelToolbar" :class="{ enabled: hidePanelToolbar }" @click="hidePanelToolbar = !hidePanelToolbar"><span></span></button>
        </div>
        <div class="settings-divider"></div>
        <div class="animation-setting"><div class="animation-setting-copy"><strong>{{ translate('Override dashboard Back gesture') }}</strong><span>{{ translate('Make Android Back close the dashboard instead of navigating inside it') }}</span></div><button class="switch" type="button" role="switch" :aria-checked="interceptPanelBack" :class="{ enabled: interceptPanelBack }" @click="interceptPanelBack = !interceptPanelBack"><span></span></button></div>
        <div class="settings-divider"></div>
        <button class="settings-subsection" type="button" @click="showTemplateSettings = true"><div class="settings-subsection-copy"><strong>{{ translate('Dashboard templates') }}</strong><span>{{ translate('Manage, edit and add dashboard URL templates') }}</span></div><span class="settings-subsection-arrow">›</span></button>
        <div class="settings-divider"></div>
        <div class="backup-title">{{ translate('Backup & restore') }}</div>
        <p v-if="profileStorageWarning || settingsStorageWarning" class="import-message" role="alert">{{ [profileStorageWarning, settingsStorageWarning].filter(Boolean).join(' ') }} {{ translate('Export a backup to avoid losing changes.') }}</p>
        <p class="hint">{{ translate('Export or restore all saved controller connections, panel URLs and appearance settings in one JSON file.') }}</p>
        <button class="backup-button" :disabled="backupExportPending" :aria-busy="backupExportPending" @click="exportSettings">{{ translate('Export settings') }}</button>
        <button class="backup-button secondary-backup" :disabled="backupExportPending" @click="importInput?.click()">{{ translate('Import settings') }}</button>
        <input ref="importInput" class="file-input" type="file" accept=".json,application/json" @change="importSettings" />
        <p v-if="importMessage" class="import-message" role="status">{{ importMessage }}</p>
        <p class="hint security-note">{{ translate('The backup contains your saved addresses. Keep the file private if it includes internal network details.') }}</p>
        <div class="settings-divider"></div>
        <button class="about-button" @click="showAbout = true">{{ translate('About') }}</button>
      </section>
    </div>
    </Transition>

    <div v-if="showTemplateSettings" class="modal-backdrop" @click.self="showTemplateSettings = false">
      <section class="modal card settings-modal template-settings-modal">
        <div class="section-heading"><div><span class="eyebrow">{{ translate('DASHBOARD') }}</span><h2>{{ translate('Dashboard templates') }}</h2></div><button class="close" :aria-label="translate('Close template settings')" @click="showTemplateSettings = false">×</button></div>
        <p class="hint">{{ translate('A template connects a dashboard URL to your controller. Use placeholders') }} <code>%host</code>, <code>%port</code> {{ translate('and') }} <code>%secret</code> {{ translate('for connection details. Use') }} <code>%http</code> {{ translate('to add the HTTP backend flag when a dashboard supports it.') }}</p>
        <button class="secondary template-reset-button" type="button" @click="resetTemplatesToDefaults">{{ translate('Restore built-in templates') }}</button>
        <div v-if="panelTemplates.length" class="template-management-list">
          <div v-for="t in panelTemplates" :key="t.id" class="template-management-card"><div class="template-management-copy"><strong>{{ t.name }}</strong><code>{{ t.url }}</code></div><div class="template-management-actions"><button type="button" @click="editTemplate(t)">{{ translate('Edit') }}</button><button type="button" class="template-remove" @click="deleteTemplate(t.id)">{{ translate('Remove') }}</button></div></div>
        </div><div v-else class="quick-shortcut-empty">{{ translate('No templates yet. Create one below.') }}</div>
        <div class="template-form-heading"><strong>{{ editingTemplateId ? translate('Edit template') : translate('Create a template') }}</strong><button v-if="editingTemplateId" type="button" class="template-cancel-edit" @click="editingTemplateId='';templateName='';templateUrl='';templateHttpCompatibilityEnabled=false;templateVariableDrafts=[]">{{ translate('Cancel edit') }}</button></div>
        <label for="template-name">{{ translate('Template name') }}</label><input id="template-name" v-model="templateName" :placeholder="translate('e.g. My dashboard')"/>
        <label for="template-url">{{ translate('Dashboard URL template') }}</label><textarea id="template-url" v-model="templateUrl" rows="3" placeholder="https://example.com/?hostname=%host&port=%port&secret=%secret"></textarea><div v-if="hasHttpCompatibilityPlaceholder(templateUrl)" class="animation-setting template-http-setting"><div class="animation-setting-copy"><strong>{{ translate('HTTP compatibility parameter') }}</strong><span>{{ translate('Add http=true when this preset is used.') }}</span></div><button class="switch" type="button" role="switch" :aria-checked="templateHttpCompatibilityEnabled" :class="{ enabled: templateHttpCompatibilityEnabled }" @click="templateHttpCompatibilityEnabled = !templateHttpCompatibilityEnabled"><span></span></button></div>
        <div class="template-variable-manager-row"><p class="hint template-placeholder-help">{{ translate('Use placeholders in the URL to insert controller details automatically. They can be anywhere in the URL.') }}</p><button type="button" class="secondary" @click="openTemplateVariableEditor">{{ translate('Edit variables') }} <span v-if="currentTemplateVariables.length">({{ currentTemplateVariables.length }})</span></button></div>
        <div class="modal-actions"><button class="secondary" @click="editingTemplateId='';templateName='';templateUrl='';templateVariableDrafts=[]">{{ editingTemplateId ? translate('Cancel') : translate('Clear form') }}</button><button @click="saveTemplate" :disabled="!templateName.trim() || !templateUrl.trim()">{{ editingTemplateId ? translate('Save changes') : translate('Create template') }}</button></div>
      </section>
    </div>

    <div v-if="templateVariableEditorOpen" class="modal-backdrop template-variable-backdrop" @click.self="templateVariableEditorOpen = false">
      <section class="modal card template-variable-modal" role="dialog" aria-modal="true" :aria-label="translate('Template variables')">
        <div class="section-heading"><div><span class="eyebrow">{{ translate('TEMPLATE VARIABLES') }}</span><h2>{{ translate('Template variables') }}</h2></div><button class="close" :aria-label="translate('Close template variables')" @click="templateVariableEditorOpen = false">×</button></div>
        <p class="hint">{{ translate('Custom placeholders such as %token are detected here. Built-in %host, %port and %secret fields are handled automatically.') }}</p>
        <details class="template-variable-help">
          <summary>{{ translate('How custom variables work') }}</summary>
          <div class="template-variable-help-content">
            <p>{{ translate('Write a variable in the URL as %token or') }} <code v-pre>{{token}}</code>. {{ translate('The app detects it and creates a field for each custom variable.') }}</p>
            <p>{{ translate('When you add a variable below, the app appends a query parameter like token=%token. You can edit or move that part in the URL template.') }}</p>
            <p>{{ translate('The value entered for a variable is saved with each controller and inserted into its dashboard URL. Values are URL-encoded automatically.') }}</p>
            <p>{{ translate('Built-in %host, %port and %secret are filled from the controller fields. %http is a special compatibility flag, not a custom variable.') }}</p>
          </div>
        </details>
        <div v-if="templateVariableDrafts.length" class="template-variable-list">
          <div v-for="variable in templateVariableDrafts" :key="variable.name" class="template-variable-editor-row">
            <div class="template-variable-editor-fields"><label>{{ translate('Variable') }} · <code>{{ formatVariablePlaceholder(variable.name) }}</code></label><input v-model="variable.label" :aria-label="translate('Variable label')"/><label>{{ translate('Use value from') }}</label><select v-model="variable.source"><option value="custom">{{ translate('Custom value') }}</option><option value="host">{{ translate('Controller host') }}</option><option value="port">{{ translate('Controller port') }}</option><option value="secret">{{ translate('Controller secret') }}</option></select><label v-if="!variable.source || variable.source === 'custom'">{{ translate('Default value') }}</label><input v-if="!variable.source || variable.source === 'custom'" v-model="variable.defaultValue" :type="variable.sensitive ? 'password' : 'text'" :aria-label="translate('Default value')"/><label v-if="!variable.source || variable.source === 'custom'" class="template-variable-sensitive"><input v-model="variable.sensitive" type="checkbox"/> {{ translate('Treat as sensitive') }}</label></div>
            <button type="button" class="template-remove" @click="removeTemplateVariable(variable.name)">{{ translate('Remove') }}</button>
          </div>
        </div>
        <p v-else class="hint">{{ translate('No custom variables detected. Built-in %host, %port and %secret placeholders are handled automatically.') }}</p>
        <div class="template-variable-add-row"><input v-model="newTemplateVariableName" :placeholder="translate('Variable name, e.g. token')" autocapitalize="none" spellcheck="false"/><button class="template-variable-add-button" type="button" @click="addTemplateVariable" :disabled="!newTemplateVariableName.trim()">{{ translate('Add') }}</button></div>
        <p class="hint">{{ translate('Adding a variable inserts its placeholder as a URL parameter. You can move it in the URL afterwards.') }}</p>
        <div class="modal-actions"><button class="secondary" @click="templateVariableEditorOpen = false">{{ translate('Cancel') }}</button><button @click="saveTemplateVariableEditor">{{ translate('Done') }}</button></div>
      </section>
    </div>

    <div v-if="showAbout" class="modal-backdrop about-backdrop" @click.self="showAbout = false">
      <section class="modal card about-modal">
        <div class="section-heading"><div><span class="eyebrow">{{ translate('APPLICATION') }}</span><h2>{{ translate('About') }}</h2></div><button class="close" :aria-label="translate('Close about')" @click="showAbout = false">×</button></div>
        <div class="about-brand"><div class="about-logo" :aria-label="translate('Mihomo MultiPanel app icon')"><svg viewBox="0 0 512 512" role="img" aria-hidden="true"><g transform="translate(92 92) scale(.64)"><path fill="currentColor" d="M256 64 432 160 432 352 256 448 80 352 80 160Z"/><g fill="none" stroke="#fff" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"><path d="M256 64 432 160 432 352 256 448 80 352 80 160Z"/></g></g></svg></div><div><strong>Mihomo MultiPanel</strong><span>{{ translate('Version 0.1.0') }}</span></div></div>
        <p class="hint about-description">{{ translate('A simple hub for managing Mihomo controllers and web dashboards.') }}</p>
        <a class="about-link" href="https://github.com/kwerty2897/mihomo-multipanel" target="_blank" rel="noreferrer">{{ translate('GitHub project') }} <span>↗</span></a>
        <p class="about-footer">{{ translate('Made for the Mihomo community.') }}</p>
      </section>
    </div>


    <div v-if="showDeviceEdit" class="modal-backdrop" @click.self="showDeviceEdit=false"><section class="modal card device-management-modal"><div class="section-heading"><div><span class="eyebrow">{{ translate('DEVICE') }}</span><h2>{{ translate('Edit device') }}</h2></div><button class="close" @click="showDeviceEdit=false">×</button></div><label for="device-name-edit">{{ translate('Device name') }}</label><input id="device-name-edit" v-model="deviceEditName" :placeholder="translate('Home, VPS, Router…')"/><div class="settings-divider"></div><div class="animation-setting"><div class="animation-setting-copy"><strong>{{ translate('Show controller IP') }}</strong><span>{{ translate('Display only the IP address, not the controller URL, in the device card') }}</span></div><button class="switch" type="button" role="switch" :aria-checked="deviceShowIp" :class="{ enabled: deviceShowIp }" @click="setDeviceIpVisibility(!deviceShowIp)"><span></span></button></div><div class="settings-divider"></div><label>{{ translate('Connections') }}</label><div class="device-connection-edit-list"><div v-for="profile in profiles.filter(p => deviceKey(p) === editingDeviceController)" :key="profile.id" class="device-connection-edit-row"><div><strong>{{ profile.name }}</strong><span>{{ safeProfilePanelUrl(profile) }}</span></div><button type="button" @click="prepareEditDashboard(profile)">{{ translate('Edit connection') }}</button></div></div><div class="modal-actions"><button class="secondary" @click="showDeviceEdit=false">{{ translate('Cancel') }}</button><button class="device-name-save" @click="saveDeviceName" :disabled="!deviceEditName.trim()">{{ translate('Save name') }}</button></div></section></div>
    <div v-if="showEdit" class="modal-backdrop" @click.self="showEdit = false">
      <section class="modal card">
        <div class="section-heading"><div><span class="eyebrow">{{ translate('CONNECTION') }}</span><h2>{{ translate('Edit controller') }}</h2></div><button class="close" @click="showEdit = false">×</button></div>
        <label for="edit-profile-name">{{ translate('Dashboard name (optional)') }}</label><input id="edit-profile-name" v-model="name" @input="nameManuallyEdited = true" :placeholder="translate('Home, VPS, Router…')"/>

        <template v-if="selectedTemplate"><label for="edit-host">{{ translate('Host / IP') }}</label><input id="edit-host" v-model="host" placeholder="192.168.1.1" autocapitalize="none" spellcheck="false" @focus="scrollInputIntoView"/><label for="edit-port">{{ translate('Port') }}</label><input id="edit-port" v-model="port" inputmode="numeric" placeholder="9090" @focus="scrollInputIntoView"/><template v-if="selectedTemplate?.id === 'metacubexd'"><label>{{ translate('Mihomo controller protocol') }}</label><div class="backend-protocol-control" role="group" :aria-label="translate('Mihomo controller protocol')"><button type="button" :class="{ selected: backendProtocol === 'http' }" :aria-pressed="backendProtocol === 'http'" @click="backendProtocol = 'http'">HTTP</button><button type="button" :class="{ selected: backendProtocol === 'https' }" :aria-pressed="backendProtocol === 'https'" @click="backendProtocol = 'https'">HTTPS</button></div><p class="hint">{{ translate('Controls the controller address scheme and the protocol MetaCubeXD uses to connect. HTTP compatibility must also be enabled in the template settings.') }}</p></template><p v-if="selectedTemplate" class="hint live-template-url">{{ translate('URL preview:') }} {{ safeTemplatePreviewUrl(livePanelUrl) }}</p><label for="edit-secret">{{ translate('Secret (optional)') }}</label><div class="secret-input-wrap"><input id="edit-secret" v-model="secret" :type="revealSecret ? 'text' : 'password'" autocapitalize="none" spellcheck="false" autocomplete="new-password" @focus="scrollInputIntoView"/><button type="button" class="secret-toggle" @click="revealSecret = !revealSecret">{{ revealSecret ? translate('Hide') : translate('Show') }}</button></div><template v-if="selectedTemplate?.variables?.some(variable => !variable.source || variable.source === 'custom')"><div v-for="variable in selectedTemplate.variables.filter(item => !item.source || item.source === 'custom')" :key="variable.name" class="template-variable-field"><label :for="'edit-variable-' + variable.name">{{ variable.label }}</label><input :id="'edit-variable-' + variable.name" v-model="templateValues[variable.name]" :type="variable.sensitive ? 'password' : 'text'" :placeholder="variable.defaultValue || ''" autocapitalize="none" spellcheck="false" @focus="scrollInputIntoView"/></div></template><label for="edit-mihomo-url">{{ translate('Mihomo URL (optional)') }}</label><input id="edit-mihomo-url" v-model="mihomoUrl" placeholder="http://192.168.1.1:9090" autocapitalize="none" spellcheck="false" @focus="scrollInputIntoView"/><p class="hint">{{ translate('Use this if Mihomo is managed through another dashboard or its API is exposed at a different address.') }}</p></template><template v-else><label for="edit-manual-panel-url">{{ translate('Dashboard URL') }}</label><input id="edit-manual-panel-url" v-model="manualPanelUrl" placeholder="https://dashboard.example" autocapitalize="none" spellcheck="false" @focus="scrollInputIntoView"/><p class="hint">{{ translate('Configure the connection manually inside the dashboard.') }}</p></template>
        <label>{{ translate('Dashboard template') }}</label><div class="template-picker"><button type="button" class="template-picker-trigger" aria-haspopup="dialog" :aria-expanded="editTemplatePickerOpen" @click="editTemplatePickerOpen = !editTemplatePickerOpen"><span>{{ panelTemplates.find(t => t.id === selectedTemplateId)?.name || translate('Not selected') }}</span><span class="picker-chevron">⌄</span></button><div v-if="editTemplatePickerOpen" class="template-picker-backdrop" @click.self="editTemplatePickerOpen = false"><section class="template-picker-dialog" role="dialog" aria-modal="true" :aria-label="translate('Choose a dashboard template')"><div class="template-picker-menu-heading">{{ translate('Choose a dashboard template') }}</div><button type="button" class="template-picker-option template-picker-option-rich" @click="selectTemplate(''); editTemplatePickerOpen = false"><span class="template-option-icon">○</span><span class="template-option-copy"><strong>{{ translate('Not selected') }}</strong><small>{{ translate('Configure dashboard URL manually') }}</small></span></button><button v-for="t in panelTemplates" :key="t.id" type="button" class="template-picker-option template-picker-option-rich" @click="selectTemplate(t.id); editTemplatePickerOpen = false"><span class="template-option-icon">▤</span><span class="template-option-copy"><strong>{{ t.name }}</strong><small>{{ translate('Use this dashboard preset') }}</small></span><span class="template-option-check">{{ selectedTemplateId === t.id ? '✓' : '' }}</span></button></section></div></div>
        <div class="modal-actions"><button type="button" class="delete-action" @click="removeProfile(editingId!); showEdit = false">{{ translate('Delete') }}</button><button type="button" class="secondary" @click="showEdit = false">{{ translate('Cancel') }}</button><button type="button" @click="saveEdit" :disabled="editSaveDisabled">{{ translate('Save') }}</button></div>
      </section>
    </div>

    <div v-if="showAdd" class="modal-backdrop" @click.self="showAdd = false">
      <section class="modal card">
        <div class="section-heading"><div><span class="eyebrow">{{ translate('NEW CONNECTION') }}</span><h2>{{ translate('Add controller') }}</h2></div><button class="close" @click="showAdd = false">×</button></div>
        <template v-if="addingNewDevice"><label for="device-name">{{ translate('Device name (optional)') }}</label><input id="device-name" v-model="deviceName" :placeholder="translate('Home, VPS, Router…')"/><p class="hint">{{ translate('This name labels the device. Dashboard names are managed separately.') }}</p></template><label for="profile-name">{{ translate('Dashboard name (optional)') }}</label><input id="profile-name" v-model="name" @input="nameManuallyEdited = true" :placeholder="translate('Home, VPS, Router…')"/>
        <label>{{ translate('Dashboard template') }}</label><div class="template-picker"><button type="button" class="template-picker-trigger" aria-haspopup="dialog" :aria-expanded="templatePickerOpen" @click="templatePickerOpen = !templatePickerOpen"><span>{{ panelTemplates.find(t => t.id === selectedTemplateId)?.name || translate('Not selected') }}</span><span class="picker-chevron">⌄</span></button><div v-if="templatePickerOpen" class="template-picker-backdrop" @click.self="templatePickerOpen = false"><section class="template-picker-dialog" role="dialog" aria-modal="true" :aria-label="translate('Choose a dashboard template')"><div class="template-picker-menu-heading">{{ translate('Choose a dashboard template') }}</div><button type="button" class="template-picker-option template-picker-option-rich" @click="selectTemplate(''); templatePickerOpen = false"><span class="template-option-icon">○</span><span class="template-option-copy"><strong>{{ translate('Not selected') }}</strong><small>{{ translate('Configure dashboard URL manually') }}</small></span></button><button v-for="t in panelTemplates" :key="t.id" type="button" class="template-picker-option template-picker-option-rich" @click="selectTemplate(t.id); templatePickerOpen = false"><span class="template-option-icon">▤</span><span class="template-option-copy"><strong>{{ t.name }}</strong><small>{{ translate('Use this dashboard preset') }}</small></span><span class="template-option-check">{{ selectedTemplateId === t.id ? '✓' : '' }}</span></button></section></div></div>
        <template v-if="selectedTemplate"><p class="hint live-template-url">{{ translate('URL preview:') }} {{ safeTemplatePreviewUrl(livePanelUrl) }}</p><label for="add-host">{{ translate('Host / IP') }}</label><input id="add-host" v-model="host" placeholder="192.168.1.1" autocapitalize="none" spellcheck="false" @focus="scrollInputIntoView"/><label for="add-port">{{ translate('Port') }}</label><input id="add-port" v-model="port" inputmode="numeric" placeholder="9090" @focus="scrollInputIntoView"/><template v-if="selectedTemplate?.id === 'metacubexd'"><label>{{ translate('Mihomo controller protocol') }}</label><div class="backend-protocol-control" role="group" :aria-label="translate('Mihomo controller protocol')"><button type="button" :class="{ selected: backendProtocol === 'http' }" :aria-pressed="backendProtocol === 'http'" @click="backendProtocol = 'http'">HTTP</button><button type="button" :class="{ selected: backendProtocol === 'https' }" :aria-pressed="backendProtocol === 'https'" @click="backendProtocol = 'https'">HTTPS</button></div><p class="hint">{{ translate('Controls the controller address scheme and the protocol MetaCubeXD uses to connect. HTTP compatibility must also be enabled in the template settings.') }}</p></template><label for="add-secret">{{ translate('Secret (optional)') }}</label><div class="secret-input-wrap"><input id="add-secret" v-model="secret" :type="revealSecret ? 'text' : 'password'" autocapitalize="none" spellcheck="false" autocomplete="new-password" @focus="scrollInputIntoView"/><button type="button" class="secret-toggle" @click="revealSecret = !revealSecret">{{ revealSecret ? translate('Hide') : translate('Show') }}</button></div><template v-if="selectedTemplate?.variables?.some(variable => !variable.source || variable.source === 'custom')"><div v-for="variable in selectedTemplate.variables.filter(item => !item.source || item.source === 'custom')" :key="variable.name" class="template-variable-field"><label :for="'add-variable-' + variable.name">{{ variable.label }}</label><input :id="'add-variable-' + variable.name" v-model="templateValues[variable.name]" :type="variable.sensitive ? 'password' : 'text'" :placeholder="variable.defaultValue || ''" autocapitalize="none" spellcheck="false" @focus="scrollInputIntoView"/></div></template><label for="add-mihomo-url">{{ translate('Mihomo URL (optional)') }}</label><input id="add-mihomo-url" v-model="mihomoUrl" placeholder="http://192.168.1.1:9090" autocapitalize="none" spellcheck="false" @focus="scrollInputIntoView"/><p class="hint">{{ translate('Optional direct API address, used for availability checks if the dashboard is hosted elsewhere.') }}</p></template>
        <template v-else><label for="manual-panel-url">{{ translate('Dashboard URL') }}</label><input id="manual-panel-url" v-model="manualPanelUrl" placeholder="https://dashboard.example" autocapitalize="none" spellcheck="false" @focus="scrollInputIntoView"/><p class="hint">{{ translate('The dashboard will open as entered. Configure its connection manually inside the dashboard.') }}</p></template>
        <div class="modal-actions"><button class="secondary" @click="showAdd = false">{{ translate('Cancel') }}</button><button @click="addProfile" :disabled="addSaveDisabled">{{ translate('Save') }}</button></div>
      </section>
    </div>
  </main>
</template>
