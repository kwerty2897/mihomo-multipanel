<script setup lang="ts">
import { computed, ref, watch, onMounted, onUnmounted } from 'vue'
import { isValidProfile, isValidTemplateUrl, normalizeUrl, validateQuickTemplateIds, validateTemplates, type Profile, type PanelTemplate } from './utils/validation'
import { parseBackup, encodeSecret } from './utils/backup'

const DEFAULT_TEMPLATES: PanelTemplate[] = [{ id: 'yacd', name: 'YACD', url: 'https://yacd.metacubex.one/?hostname=%host&port=%port&secret=%secret' }, { id: 'zash', name: 'Zash', url: 'https://board.zash.run.place/#/setup?hostname=%host&port=%port&secret=%secret' }, { id: 'metacubexd', name: 'MetaCubeXD', url: 'https://metacubex.github.io/metacubexd/#/setup?hostname=%host&port=%port&secret=%secret' }]
const STORAGE_KEY = 'mihomo-multipanel-profiles-v1'
const SETTINGS_KEY = 'mihomo-multipanel-settings-v1'
const settingsStorageBlocked = ref(false)
type Theme = 'system' | 'light' | 'dark'
const savedSettings = (() => {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
    settingsStorageBlocked.value = true
    return {}
  } catch { settingsStorageBlocked.value = true; return {} }
})()
const theme = ref<Theme>(typeof savedSettings.theme === 'string' && ['system', 'light', 'dark'].includes(savedSettings.theme) ? savedSettings.theme as Theme : 'system')
const animationsEnabled = ref(savedSettings.animations !== false)
const hidePanelToolbar = ref(savedSettings.hidePanelToolbar === true)
const interceptPanelBack = ref(savedSettings.interceptPanelBack === true)
const panelTemplates = ref<PanelTemplate[]>(validateTemplates(savedSettings.panelTemplates, DEFAULT_TEMPLATES))
const defaultQuickTemplateIds = ['yacd', 'zash', 'metacubexd']
// Protect against silently replacing partially corrupted settings with normalized defaults.
const knownSettingsAreValid = (() => {
  if ('theme' in savedSettings && !['system', 'light', 'dark'].includes(String(savedSettings.theme))) return false
  for (const key of ['animations', 'hidePanelToolbar', 'interceptPanelBack']) if (key in savedSettings && typeof savedSettings[key] !== 'boolean') return false
  if ('panelTemplates' in savedSettings) {
    if (!Array.isArray(savedSettings.panelTemplates)) return false
    const normalized = validateTemplates(savedSettings.panelTemplates, DEFAULT_TEMPLATES)
    if (JSON.stringify(normalized) !== JSON.stringify(savedSettings.panelTemplates)) return false
  }
  if ('quickTemplateIds' in savedSettings) {
    const normalized = validateQuickTemplateIds(savedSettings.quickTemplateIds, validateTemplates(savedSettings.panelTemplates, DEFAULT_TEMPLATES), defaultQuickTemplateIds)
    if (!Array.isArray(savedSettings.quickTemplateIds) || JSON.stringify(normalized) !== JSON.stringify(savedSettings.quickTemplateIds)) return false
  }
  return true
})()
if (!knownSettingsAreValid) settingsStorageBlocked.value = true

const quickTemplateIds = ref<string[]>(validateQuickTemplateIds(savedSettings.quickTemplateIds, panelTemplates.value, defaultQuickTemplateIds))
const quickTemplateToAdd = ref('')
const quickTemplatePickerOpen = ref(false)
const selectedTemplateId = ref('')
const templatePickerOpen = ref(false)
const revealSecret = ref(false)
const templateName = ref('')
const templateUrl = ref('')
const editingTemplateId = ref('')

const panelOpen = ref(false)
const panelLoading = ref(false)
let panelLoadingTimer: number | undefined
function clearPanelLoadingTimer() { if (panelLoadingTimer !== undefined) window.clearTimeout(panelLoadingTimer); panelLoadingTimer = undefined }
function startPanelLoading() { clearPanelLoadingTimer(); panelLoading.value = true; panelLoadingTimer = window.setTimeout(() => { panelLoading.value = false; panelLoadingTimer = undefined }, 15000) }
function finishPanelLoading() { clearPanelLoadingTimer(); panelLoading.value = false }
const showSettings = ref(false)
const showAbout = ref(false)
const showTemplateSettings = ref(false)
const showQuickSettings = ref(false)
watch(showSettings, value => {
  document.body.style.overflow = value ? 'hidden' : ''
  document.body.style.touchAction = value ? 'none' : ''
})

const themeMenuOpen = ref(false)
const themeLabels: Record<Theme, string> = { system: 'Use system theme', light: 'Light', dark: 'Dark' }
const greeting = computed(() => { const hour = new Date().getHours(); return hour < 5 ? 'Good night.' : hour < 12 ? 'Good morning.' : hour < 18 ? 'Good afternoon.' : hour < 22 ? 'Good evening.' : 'Good night.' })
const importInput = ref<HTMLInputElement | null>(null)
const importMessage = ref('')
const profileStorageWarning = ref('')
const settingsStorageWarning = ref(settingsStorageBlocked.value ? 'Stored settings could not be read. They will not be overwritten automatically; import a backup.' : '')
const profileStorageBlocked = ref(false)
const nativeBridge = (() => {
  const bridge = (window as Window & { MultiPanelNative?: { postMessage: (message: string) => void; onmessage?: ((event: MessageEvent) => void) | null } }).MultiPanelNative
  const pending = new Map<string, (palette: string) => void>()
  if (bridge) bridge.onmessage = event => {
    try {
      const response = JSON.parse(String(event.data)) as { id?: string; palette?: string }
      if (response.id && pending.has(response.id)) {
        pending.get(response.id)?.(response.palette || '')
        pending.delete(response.id)
      }
    } catch { /* ignore malformed native responses */ }
  }
  return {
    send(message: Record<string, unknown>) {
      try { bridge?.postMessage(JSON.stringify(message)) } catch { /* native bridge unavailable */ }
    },
    getPalette(callback: (raw: string) => void) {
      if (!bridge) return
      const id = 'palette-' + Date.now() + '-' + Math.random().toString(36).slice(2)
      pending.set(id, callback)
      // Bound pending requests if the native bridge never responds.
      window.setTimeout(() => { pending.delete(id) }, 10000)
      this.send({ action: 'getPalette', id })
    }
  }
})()

watch([theme, animationsEnabled, hidePanelToolbar, interceptPanelBack, panelTemplates, quickTemplateIds], ([themeValue, animationsValue, toolbarValue, backValue, templatesValue]) => {
  if (!settingsStorageBlocked.value) { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify({ theme: themeValue, animations: animationsValue, hidePanelToolbar: toolbarValue, interceptPanelBack: backValue, panelTemplates: templatesValue, quickTemplateIds: quickTemplateIds.value })); settingsStorageWarning.value = '' } catch { settingsStorageWarning.value = 'Settings could not be saved locally. Storage may be full or unavailable.' } }
  const root = document.documentElement
  root.setAttribute('data-theme', themeValue === 'system' ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : themeValue)
  root.setAttribute('data-animations', animationsValue ? 'on' : 'off')
  nativeBridge.send({ action: 'setTheme', theme: themeValue })
  applyAndroidPalette()
  nativeBridge.send({ action: 'setBackInterceptEnabled', enabled: backValue })
}, { deep: true, immediate: true })
function applyAndroidPalette() {
  nativeBridge.getPalette(raw => {
    try {
      if (!raw) return
      const palette = JSON.parse(raw) as Record<string, string>
      for (const [key, value] of Object.entries(palette)) {
        if (/^#[0-9A-Fa-f]{6,8}$/.test(value)) document.documentElement.style.setProperty('--monet-' + key, value)
      }
      document.documentElement.setAttribute('data-monet', 'on')
    } catch { /* unavailable on older Android versions */ }
  })
}
applyAndroidPalette()
const systemThemeQuery = window.matchMedia('(prefers-color-scheme: dark)')
function handleSystemThemeChange() {
  if (theme.value === 'system') {
    document.documentElement.setAttribute('data-theme', systemThemeQuery.matches ? 'dark' : 'light')
    applyAndroidPalette()
  }
}
systemThemeQuery.addEventListener('change', handleSystemThemeChange)
function loadSavedProfiles(): Profile[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) { profileStorageBlocked.value = true; profileStorageWarning.value = 'Stored connections data is invalid. It will not be overwritten automatically; import a backup.'; return [] }
    const ids = new Set<number>()
    const valid = parsed.filter((item): item is Profile => {
      if (!isValidProfile(item) || ids.has(item.id)) return false
      ids.add(item.id)
      return true
    })
    if (valid.length !== parsed.length) { profileStorageBlocked.value = true; profileStorageWarning.value = 'Some stored connections are invalid. They will not be overwritten automatically; import a backup.' }
    return valid
  } catch { profileStorageBlocked.value = true; profileStorageWarning.value = 'Stored connections could not be read. They will not be overwritten automatically; import a backup.'; return [] }
}
const profiles = ref<Profile[]>(loadSavedProfiles())
const activeId = ref<number | null>(profiles.value[0]?.id ?? null)
watch(profiles, value => {
  if (profileStorageBlocked.value) return
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(value)); profileStorageWarning.value = '' } catch { profileStorageWarning.value = 'Connections could not be saved locally. Storage may be full or unavailable.' }
}, { deep: true })
const showAdd = ref(false)
const showEdit = ref(false)
const editingId = ref<number | null>(null)
const name = ref('')
const host = ref('')
const port = ref('9090')
const secret = ref('')
const mihomoUrl = ref('')
const allowInsecureHttp = ref(true)
const manualPanelUrl = ref('')
const editTemplatePickerOpen = ref(false)
function scrollInputIntoView(event: FocusEvent) { window.setTimeout(() => (event.target as HTMLElement)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 250) }
const livePanelUrl = computed(() => { const t = panelTemplates.value.find(t => t.id === selectedTemplateId.value); return t ? renderTemplate(t.url) : '' })
const selectedTemplate = computed(() => panelTemplates.value.find(t => t.id === selectedTemplateId.value) || null)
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
    return url.toString()
  } catch {
    return maskQuery(value).replace(/(#[^?]*\?[^#]*)/g, match => maskQuery(match))
  }
}
function renderTemplate(template: string) { return template.replace(/%host/g, encodeURIComponent(host.value.trim())).replace(/%port/g, encodeURIComponent(port.value.trim())).replace(/%secret/g, encodeURIComponent(secret.value)) }
function controllerFromFields() { const raw = host.value.trim().replace(/^https?:\/\//, '').trim(); const pt = port.value.trim(); if (!raw || /[\s/?#@]/.test(raw) || !/^\d{1,5}$/.test(pt) || Number(pt) < 1 || Number(pt) > 65535) return ''; const address = raw.includes(':') && !raw.startsWith('[') ? '[' + raw + ']' : raw; try { const u = new URL('http://' + address + ':' + pt); if (!u.hostname || u.pathname !== '/' || u.search || u.hash) return ''; return u.origin } catch { return '' } }
const current = computed(() => profiles.value.find(p => p.id === activeId.value) ?? null)
const directHttpBlocked = computed(() => false)
const deviceKey = (p: Profile) => p.deviceGroupId || p.controller
const devices = computed(() => { const groups = new Map<string, Profile[]>(); for (const p of profiles.value) { const key = deviceKey(p); if (!groups.has(key)) groups.set(key, []); groups.get(key)!.push(p) } return Array.from(groups.entries()).map(([groupKey, dashboards]) => ({ groupKey, controller: dashboards[0]?.controller || groupKey, name: dashboards[0]?.deviceName || dashboards[0]?.name || dashboards[0]?.controller || groupKey, dashboards })) })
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

const draggedDashboardId = ref<number | null>(null)
const suppressDashboardClick = ref(false)
let dashboardClickResetTimer: number | undefined
function dragDashboardStart(id:number, event:DragEvent) { if (dashboardClickResetTimer !== undefined) window.clearTimeout(dashboardClickResetTimer); dashboardClickResetTimer=undefined; draggedDashboardId.value=id; suppressDashboardClick.value=true; if(event.dataTransfer) { event.dataTransfer.effectAllowed='move'; event.dataTransfer.setData('text/plain',String(id)) } }
function dragDashboardOver(event:DragEvent) { event.preventDefault(); if(event.dataTransfer) event.dataTransfer.dropEffect='move' }
function dropDashboard(target:Profile, event:DragEvent) { event.preventDefault(); const sourceId=draggedDashboardId.value ?? Number(event.dataTransfer?.getData('text/plain')); draggedDashboardId.value=null; if(!sourceId || sourceId===target.id) return; const group=profiles.value.filter(p=>deviceKey(p)===deviceKey(target)); const from=group.findIndex(p=>p.id===sourceId), to=group.findIndex(p=>p.id===target.id); if(from<0||to<0) return; const reordered=[...group]; const [moving]=reordered.splice(from,1); reordered.splice(to,0,moving); let i=0; profiles.value=profiles.value.map(p=>deviceKey(p)===deviceKey(target)?reordered[i++]:p) }
function endDashboardDrag() { draggedDashboardId.value=null; if (dashboardClickResetTimer !== undefined) window.clearTimeout(dashboardClickResetTimer); dashboardClickResetTimer=window.setTimeout(()=>{ suppressDashboardClick.value=false; dashboardClickResetTimer=undefined }, 250) }
function openDashboardFromTile(profile: Profile) { if(suppressDashboardClick.value) { suppressDashboardClick.value=false; return }; openDashboard(profile) }

function toggleDevice(groupKey: string) { expandedDevices.value = expandedDevices.value.includes(groupKey) ? expandedDevices.value.filter(x => x !== groupKey) : [...expandedDevices.value, groupKey] }
const showDeviceEdit = ref(false)
const editingDeviceController = ref('')
const deviceEditName = ref('')
function prepareEditDevice(device: {groupKey:string;name:string}) { editingDeviceController.value=device.groupKey; deviceEditName.value=device.name; showDeviceEdit.value=true }
function saveDeviceName() { const n=deviceEditName.value.trim(); if(!n) return; profiles.value=profiles.value.map(p=>deviceKey(p)===editingDeviceController.value?{...p,deviceName:n}:p); showDeviceEdit.value=false }
function prepareEditDashboard(profile: Profile) { editTemplatePickerOpen.value = false; templatePickerOpen.value = false; quickTemplatePickerOpen.value = false; pendingDeviceGroupId.value = deviceKey(profile); editingId.value=profile.id; name.value=profile.name; host.value=profile.host || (() => { try { return new URL(profile.controller).hostname } catch { return profile.controller } })(); port.value=profile.port || (() => { try { return new URL(profile.controller).port || '9090' } catch { return '9090' } })(); secret.value=profile.secret || ''; mihomoUrl.value=profile.mihomoUrl || ''; manualPanelUrl.value=profile.panelUrl; selectedTemplateId.value=profile.panelTemplateId || ''; allowInsecureHttp.value=true; showDeviceEdit.value=false; showEdit.value=true }
function deleteDevice(groupKey:string) { if(!window.confirm('Delete this device and all its dashboards?')) return; const removed=profiles.value.filter(p=>deviceKey(p)===groupKey); profiles.value=profiles.value.filter(p=>deviceKey(p)!==groupKey); if(removed.some(p=>p.id===activeId.value)){closePanel();activeId.value=profiles.value[0]?.id??null} expandedDevices.value=expandedDevices.value.filter(x=>x!==groupKey) }
function openDashboard(profile: Profile) { activeId.value = profile.id; nativeBridge.send({ action: 'setMixedContentAllowed', enabled: true }); startPanelLoading(); panelOpen.value = true }
function prepareAddDevice() { templatePickerOpen.value = false; editTemplatePickerOpen.value = false; quickTemplatePickerOpen.value = false; pendingDeviceGroupId.value = "device-" + Date.now() + "-" + Math.random().toString(36).slice(2,8); name.value = ""; host.value = "127.0.0.1"; port.value = "9090"; selectedTemplateId.value = panelTemplates.value[0]?.id || ""; secret.value = ""; mihomoUrl.value = ""; manualPanelUrl.value = ""; showAdd.value = true }
function prepareAddDashboard(device: { groupKey:string; name: string; dashboards: Profile[] }) { templatePickerOpen.value = false; editTemplatePickerOpen.value = false; quickTemplatePickerOpen.value = false; pendingDeviceGroupId.value = device.groupKey; name.value = device.name; host.value = device.dashboards[0]?.host || ""; port.value = device.dashboards[0]?.port || "9090"; secret.value = device.dashboards[0]?.secret || ""; mihomoUrl.value = device.dashboards[0]?.mihomoUrl || ""; selectedTemplateId.value = panelTemplates.value[0]?.id || ""; manualPanelUrl.value = ""; showAdd.value = true }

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
  profiles.value[index] = { ...profiles.value[index], deviceGroupId: profiles.value[index].deviceGroupId || pendingDeviceGroupId.value || undefined, name: name.value.trim() || controller, controller, panelUrl: panel, panelTemplateId: selected?.id || '', host: selected ? (host.value.trim() || parsed.hostname) : parsed.hostname, port: selected ? (port.value.trim() || parsed.port || '9090') : (parsed.port || '9090'), secret: secret.value, mihomoUrl: normalizeUrl(mihomoUrl.value) || '', allowInsecureHttp: true }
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
  const item: Profile = { id: nextProfileId(), deviceGroupId: pendingDeviceGroupId.value || ('device-' + Date.now()), name: name.value.trim() || controller, controller, panelUrl: p, panelTemplateId: selected?.id || '', host: selected ? (host.value.trim() || parsed?.hostname || '') : (parsed?.hostname || ''), port: selected ? (port.value.trim() || parsed?.port || '9090') : (parsed?.port || '9090'), secret: secret.value, mihomoUrl: normalizeUrl(mihomoUrl.value) || '', allowInsecureHttp: allowInsecureHttp.value }
  profiles.value.push(item); activeId.value = item.id; if (!expandedDevices.value.includes(item.deviceGroupId!)) expandedDevices.value.push(item.deviceGroupId!); pendingDeviceGroupId.value = null
  name.value = ''; host.value = ''; port.value = '9090'; secret.value = ''; mihomoUrl.value = ''; allowInsecureHttp.value = true; manualPanelUrl.value = ''; selectedTemplateId.value = ''; showAdd.value = false
}
function exportSettings() {
  if (profileStorageBlocked.value || settingsStorageBlocked.value) {
    importMessage.value = 'Backup export is disabled because stored data is damaged or incomplete. Import a valid backup first to avoid exporting partial data.'
    return
  }
  const payload = { settings: { theme: theme.value, animations: animationsEnabled.value, hidePanelToolbar: hidePanelToolbar.value, interceptPanelBack: interceptPanelBack.value, panelTemplates: panelTemplates.value, quickTemplateIds: quickTemplateIds.value }, profiles: profiles.value.map(p => ({ ...p, secret: encodeSecret(p.secret || '') })), profileSecretsEncoded: true }
  const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(payload))))
  const backup = { app: 'mihomo-multipanel', version: 3, exportedAt: new Date().toISOString(), secret: encoded }
  const contents = JSON.stringify(backup, null, 2)
  if (new Blob([contents]).size > 10 * 1024 * 1024) {
    importMessage.value = 'Backup is too large to restore in this app (10 MB limit). Remove some connections or templates and try again.'
    return
  }
  const blob = new Blob([contents], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a'); link.href = url; link.download = 'mihomo-multipanel-backup-' + new Date().toISOString().slice(0, 10) + '.json'
  document.body.appendChild(link); link.click(); link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  importMessage.value = 'Backup exported.'
}
function restoreQuickTemplateDefaults() {
  if (!window.confirm('Restore the default quick install shortcuts?')) return
  quickTemplateIds.value = defaultQuickTemplateIds.filter(id => panelTemplates.value.some(t => t.id === id))
}
function addQuickTemplate() {
  if (quickTemplateToAdd.value && !quickTemplateIds.value.includes(quickTemplateToAdd.value) && panelTemplates.value.some(t => t.id === quickTemplateToAdd.value)) quickTemplateIds.value.push(quickTemplateToAdd.value)
  quickTemplateToAdd.value = ''
}
function removeQuickTemplate(id: string) { quickTemplateIds.value = quickTemplateIds.value.filter(x => x !== id) }
function moveQuickTemplate(id: string, direction: number) {
  const index = quickTemplateIds.value.indexOf(id), target = index + direction
  if (index < 0 || target < 0 || target >= quickTemplateIds.value.length) return
  const list = [...quickTemplateIds.value]; [list[index], list[target]] = [list[target], list[index]]; quickTemplateIds.value = list
}
async function importSettings(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  if (file.size > 10 * 1024 * 1024) { importMessage.value = 'Backup file is too large (10 MB limit).'; input.value = ''; return }
  try {
    const parsed = parseBackup(JSON.parse(await file.text()), DEFAULT_TEMPLATES, defaultQuickTemplateIds)
    const restored = parsed.profiles
    const settings = parsed.settings
    if (!window.confirm('Import ' + restored.length + ' connection(s) and settings? This will replace current saved data.')) return
    closePanel()
    profileStorageBlocked.value = false
    settingsStorageBlocked.value = false
    profileStorageWarning.value = ''
    settingsStorageWarning.value = ''
    profiles.value = restored
    activeId.value = restored[0]?.id ?? null
    expandedDevices.value = Array.from(new Set(restored.map(deviceKey)))
    const importedTheme = settings.theme
    theme.value = ['system', 'light', 'dark'].includes(String(importedTheme)) ? importedTheme as Theme : 'system'
    animationsEnabled.value = settings.animations !== false
    hidePanelToolbar.value = settings.hidePanelToolbar === true
    interceptPanelBack.value = settings.interceptPanelBack === true
    panelTemplates.value = validateTemplates(settings.panelTemplates, DEFAULT_TEMPLATES)
    quickTemplateIds.value = validateQuickTemplateIds(settings.quickTemplateIds, panelTemplates.value, defaultQuickTemplateIds)
    importMessage.value = 'Backup imported successfully.'
  } catch (error) { importMessage.value = error instanceof Error ? error.message : 'Could not import backup.' }
  finally { input.value = '' }
}
function closePanel() { clearPanelLoadingTimer(); panelOpen.value = false; panelLoading.value = false; nativeBridge.send({ action: 'setMixedContentAllowed', enabled: true }) }
function reloadPanel() {
  if (!current.value) return
  startPanelLoading()
  const frame = document.querySelector<HTMLIFrameElement>('.panel-frame')
  if (frame) frame.src = current.value.panelUrl
}
function saveTemplate() {
  const n = templateName.value.trim(), u = templateUrl.value.trim()
  if (!n || !isValidTemplateUrl(u)) { importMessage.value = 'Template URL must be a valid HTTP or HTTPS URL.'; return }
  if (panelTemplates.value.some(t => t.name.trim().toLowerCase() === n.toLowerCase() && t.id !== editingTemplateId.value)) { importMessage.value = 'A template with this name already exists.'; return }
  if (editingTemplateId.value) {
    const i = panelTemplates.value.findIndex(t => t.id === editingTemplateId.value)
    if (i >= 0) panelTemplates.value[i] = { id: editingTemplateId.value, name: n, url: u }
  } else {
    let id = 'custom-' + Date.now()
    while (panelTemplates.value.some(t => t.id === id)) id += '-1'
    panelTemplates.value.push({ id, name: n, url: u })
  }
  importMessage.value = ''
  templateName.value = ''; templateUrl.value = ''; editingTemplateId.value = ''
}
function editTemplate(t: PanelTemplate) { editingTemplateId.value = t.id; templateName.value = t.name; templateUrl.value = t.url }
function resetTemplatesToDefaults() {
  if (!window.confirm('Replace all current dashboard templates with the defaults? Custom templates will be removed.')) return
  panelTemplates.value = [...DEFAULT_TEMPLATES]
  quickTemplateIds.value = quickTemplateIds.value.filter(id => DEFAULT_TEMPLATES.some(t => t.id === id))
  quickTemplateToAdd.value = ''
  selectedTemplateId.value = DEFAULT_TEMPLATES[0]?.id || ''
  editingTemplateId.value = ''
  templateName.value = ''
  templateUrl.value = ''
  importMessage.value = 'Default templates restored.'
}
function deleteTemplate(id: string) { panelTemplates.value = panelTemplates.value.filter(t => t.id !== id); quickTemplateIds.value = quickTemplateIds.value.filter(x => x !== id); if (selectedTemplateId.value === id) selectedTemplateId.value = panelTemplates.value[0]?.id || '' }
function removeProfile(id: number) {
  profiles.value = profiles.value.filter(p => p.id !== id)
  if (activeId.value === id) {
    closePanel()
    activeId.value = profiles.value[0]?.id ?? null
  }
}

function handleAndroidBack() {
  // Only dismiss a picker when its owning overlay is visible.
  if (showQuickSettings.value && quickTemplatePickerOpen.value) { quickTemplatePickerOpen.value = false; return }
  if (showSettings.value && themeMenuOpen.value) { themeMenuOpen.value = false; return }
  if (showEdit.value && editTemplatePickerOpen.value) { editTemplatePickerOpen.value = false; return }
  if (showAdd.value && templatePickerOpen.value) { templatePickerOpen.value = false; return }
  if (showAbout.value) { showAbout.value = false; return }
  if (showQuickSettings.value) { showQuickSettings.value = false; quickTemplatePickerOpen.value = false; return }
  if (showTemplateSettings.value) { showTemplateSettings.value = false; return }
  if (showDeviceEdit.value) { showDeviceEdit.value = false; return }
  if (showSettings.value) { showSettings.value = false; themeMenuOpen.value = false; return }
  if (showEdit.value) { showEdit.value = false; editTemplatePickerOpen.value = false; return }
  if (showAdd.value) { showAdd.value = false; templatePickerOpen.value = false; return }
  if (panelOpen.value) { closePanel(); return }
}
// Inform the native Android activity of panel state; native Back is routed to the app handler.
watch(panelOpen, open => {
  nativeBridge.send({ action: 'setPanelOpen', open })
})
onMounted(() => {
  window.addEventListener('android-back', handleAndroidBack)
})
onUnmounted(() => {
  systemThemeQuery.removeEventListener('change', handleSystemThemeChange)
  window.removeEventListener('android-back', handleAndroidBack)
  document.body.style.overflow = ''
  document.body.style.touchAction = ''
  if (dashboardClickResetTimer !== undefined) window.clearTimeout(dashboardClickResetTimer)
  clearPanelLoadingTimer()
})
</script>

<template>
  <main class="shell">
    <section v-if="panelOpen && current" class="panel-viewer">
      <header v-if="!hidePanelToolbar" class="panel-toolbar">
        <button class="panel-toolbar-button" aria-label="Back to connections" @click="closePanel">‹</button>
        <div class="panel-toolbar-title"><strong>{{ current.name }}</strong><span>{{ safeDisplayUrl(current.panelUrl) }}</span></div>
        <button class="panel-toolbar-button" aria-label="Reload panel" @click="reloadPanel">↻</button>
      </header>
      <div v-if="panelLoading" class="panel-loading" :class="{ toolbarHidden: hidePanelToolbar }">Loading dashboard…</div>
      <div v-if="directHttpBlocked" class="panel-loading panel-http-warning" :class="{ toolbarHidden: hidePanelToolbar }">HTTP dashboards are supported.</div><iframe v-else :key="current.id" class="panel-frame" :src="current.panelUrl" :title="current.name + ' dashboard'" allow="clipboard-write; fullscreen" allowfullscreen @load="finishPanelLoading"></iframe>
    </section>
    <template v-else>
    <section id="overview" class="hero">
      <div class="hero-top"><h1><em>{{ greeting }}</em></h1><button class="settings-button" aria-label="Settings" title="Settings" @click="showSettings = true">⚙</button></div>
    </section>
    <section id="connections" class="connection card device-hub">
      <div class="modal-actions"><button class="secondary" @click="showEdit = false">Cancel</button><button @click="saveEdit" :disabled="editSaveDisabled">Save</button><button class="secondary" @click="removeProfile(editingId!); showEdit = false">Delete</button></div>
      </section>
    </div>

    <div v-if="showAdd" class="modal-backdrop" @click.self="showAdd = false">
      <section class="modal card">
        <div class="modal-actions"><button class="secondary" @click="showAdd = false">Cancel</button><button @click="addProfile" :disabled="addSaveDisabled">Save</button></div>
      </section>
    </div>
  </main>
</template>
