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
const interceptPanelBack = ref(savedSettings.interceptPanelBack !== false)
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
const appOverlayOpen = computed(() => showSettings.value || showAbout.value || showTemplateSettings.value || showQuickSettings.value || showDeviceEdit.value || showEdit.value || showAdd.value)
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
}, { deep: true, immediate: true, flush: 'sync' })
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
}, { flush: 'sync' })
watch(appOverlayOpen, open => {
  nativeBridge.send({ action: 'setOverlayOpen', open })
}, { flush: 'sync', immediate: true })
onMounted(() => {
  window.addEventListener('android-back', handleAndroidBack)
  // Re-send the persisted state after Vue has mounted and the native bridge is available.
  nativeBridge.send({ action: 'setBackInterceptEnabled', enabled: interceptPanelBack.value })
  nativeBridge.send({ action: 'setPanelOpen', open: panelOpen.value })
  nativeBridge.send({ action: 'setOverlayOpen', open: appOverlayOpen.value })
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
      <div v-if="directHttpBlocked" class="panel-loading panel-http-warning" :class="{ toolbarHidden: hidePanelToolbar }">This dashboard uses HTTP. Enable Allow insecure HTTP in this connection settings to open it.</div><iframe v-else :key="current.id" class="panel-frame" :src="current.panelUrl" :title="current.name + ' dashboard'" allow="clipboard-write; fullscreen" allowfullscreen @load="finishPanelLoading"></iframe>
    </section>
    <template v-else>
    <section id="overview" class="hero">
      <div class="hero-top"><h1><em>{{ greeting }}</em></h1><button class="settings-button" aria-label="Settings" title="Settings" @click="showSettings = true">⚙</button></div>
    </section>
    <section id="connections" class="connection card device-hub">
      <div class="section-heading"><div><span class="eyebrow">DEVICES</span><h2>Your devices</h2></div></div>
      <div v-if="showDeviceSearch" class="device-search"><span class="device-search-icon">⌕</span><input v-model="deviceSearch" type="search" aria-label="Search devices and dashboards" placeholder="Search devices or dashboards"/><button v-if="deviceSearch" type="button" aria-label="Clear search" @click="deviceSearch = ''">×</button></div>
      <div v-if="devices.length && deviceSearch && !filteredDevices.length" class="search-empty"><strong>No matches</strong><span>Try another device or dashboard name.</span></div>
      <div v-if="devices.length" class="device-list">
        <article v-for="device in filteredDevices" :key="device.groupKey" class="device-card">
          <div class="device-heading-row"><button class="device-heading" type="button" :aria-expanded="expandedDevices.includes(device.groupKey)" @click="toggleDevice(device.groupKey)"><div class="device-copy"><strong>{{ device.name }}</strong><span>{{ safeDisplayUrl(device.controller) }}</span><small>{{ device.dashboards.length }} dashboard{{ device.dashboards.length === 1 ? "" : "s" }}</small></div><span class="device-chevron"><svg viewBox="0 0 24 24" aria-hidden="true" :class="{ expanded: expandedDevices.includes(device.groupKey) }"><path d="m9 18 6-6-6-6"/></svg></span></button><div class="device-actions"><button type="button" aria-label="Rename device" title="Rename device" @click="prepareEditDevice(device)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/></svg></button><button type="button" aria-label="Delete device" title="Delete device" @click="deleteDevice(device.groupKey)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m-11 0 1 14h12l1-14M10 10v6m4-6v6"/></svg></button></div></div>
          <Transition name="device-expand">
          <div v-if="expandedDevices.includes(device.groupKey)" class="device-dashboards">
            <div class="dashboard-grid" :class="'dashboard-count-' + device.dashboards.length">
              <button v-for="dashboard in device.dashboards" :key="dashboard.id" :class="{ dragging: draggedDashboardId === dashboard.id }" class="dashboard-tile" type="button" draggable="true" :aria-label="'Open ' + dashboard.name + ' dashboard'" @dragstart="dragDashboardStart(dashboard.id, $event)" @dragover="dragDashboardOver" @drop="dropDashboard(dashboard, $event)" @dragend="endDashboardDrag" @click="openDashboardFromTile(dashboard)"><span class="tile-open-indicator"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9"/></svg></span><strong>{{ dashboard.name }}</strong><span class="tile-url">{{ safeDisplayUrl(dashboard.panelUrl) }}</span></button>
            </div>
            <button class="dashboard-tile add-dashboard-tile" type="button" @click="prepareAddDashboard(device)"><span class="tile-icon">＋</span><strong>Add dashboard</strong><span class="tile-url">Add another panel to this device</span></button>
          </div>
          </Transition>
        </article>
      </div>
      <div v-else class="empty-state"><div class="empty-state-icon"><span>◇</span><span>⌁</span><span>▦</span></div><h3>Nothing connected yet</h3><p>Add your first Mihomo device to keep its dashboards together in one place.</p><button class="add-button empty-add-button" @click="prepareAddDevice"><span class="plus">＋</span> Add your first device</button></div>
      <button v-if="devices.length" class="add-button" @click="prepareAddDevice"><span class="plus">＋</span> Add device</button>
    </section>    <footer>EARLY PROTOTYPE</footer>
    </template>

    <Transition name="settings-exit">
    <div v-if="showSettings" class="modal-backdrop" @click.self="showSettings = false">
      <section class="modal card settings-modal">
        <div class="section-heading"><div><span class="eyebrow">PREFERENCES & BACKUP</span><h2>Settings</h2></div><button class="close" aria-label="Close settings" @click="showSettings = false">×</button></div>
        <label for="theme-choice">Appearance</label>
        <div class="theme-picker">
          <button id="theme-choice" class="theme-picker-trigger" type="button" :aria-expanded="themeMenuOpen" aria-haspopup="listbox" @click="themeMenuOpen = !themeMenuOpen">
            <span>{{ themeLabels[theme] }}</span><span class="theme-picker-chevron" :class="{ open: themeMenuOpen }">⌄</span>
          </button>
          <div v-if="themeMenuOpen" class="theme-picker-menu" role="listbox" aria-label="Appearance">
            <button v-for="option in (['system', 'light', 'dark'] as Theme[])" :key="option" class="theme-picker-option" type="button" role="option" :aria-selected="theme === option" @click="theme = option; themeMenuOpen = false">
              <span>{{ themeLabels[option] }}</span><span v-if="theme === option" class="theme-picker-check">✓</span>
            </button>
          </div>
        </div>
        <div class="animation-setting">
          <div class="animation-setting-copy"><strong>Interface animations</strong><span>Subtle transitions and button feedback</span></div>
          <button class="switch" type="button" role="switch" :aria-checked="animationsEnabled" :class="{ enabled: animationsEnabled }" @click="animationsEnabled = !animationsEnabled"><span></span></button>
        </div>
        <div class="settings-divider"></div>
        <div class="animation-setting">
          <div class="animation-setting-copy"><strong>Hide dashboard toolbar</strong><span>Hide the in-app back and reload buttons while viewing a panel</span></div>
          <button class="switch" type="button" role="switch" :aria-checked="hidePanelToolbar" :class="{ enabled: hidePanelToolbar }" @click="hidePanelToolbar = !hidePanelToolbar"><span></span></button>
        </div>
        <div class="settings-divider"></div>
        <div class="animation-setting"><div class="animation-setting-copy"><strong>Override dashboard Back gesture</strong><span>Make Android Back close the dashboard instead of navigating inside it</span></div><button class="switch" type="button" role="switch" :aria-checked="interceptPanelBack" :class="{ enabled: interceptPanelBack }" @click="interceptPanelBack = !interceptPanelBack"><span></span></button></div>
        <div class="settings-divider"></div>
        <button class="settings-subsection" type="button" @click="showQuickSettings = true"><div class="settings-subsection-copy"><strong>Quick install shortcuts</strong><span>{{ quickTemplateIds.length }} shortcuts · Choose templates shown when adding connections</span></div><span class="settings-subsection-arrow">›</span></button>
        <div class="settings-divider"></div>
        <button class="settings-subsection" type="button" @click="showTemplateSettings = true"><div class="settings-subsection-copy"><strong>Dashboard templates</strong><span>Manage, edit and add dashboard URL templates</span></div><span class="settings-subsection-arrow">›</span></button>
        <div class="settings-divider"></div>
        <div class="backup-title">Backup & restore</div>
        <p v-if="profileStorageWarning || settingsStorageWarning" class="import-message" role="alert">{{ [profileStorageWarning, settingsStorageWarning].filter(Boolean).join(' ') }} Export a backup to avoid losing changes.</p>
        <p class="hint">Export or restore all saved controller connections, panel URLs and appearance settings in one JSON file.</p>
        <button class="backup-button" @click="exportSettings">Export settings</button>
        <button class="backup-button secondary-backup" @click="importInput?.click()">Import settings</button>
        <input ref="importInput" class="file-input" type="file" accept=".json,application/json" @change="importSettings" />
        <p v-if="importMessage" class="import-message" role="status">{{ importMessage }}</p>
        <p class="hint security-note">The backup contains your saved addresses. Keep the file private if it includes internal network details.</p>
        <div class="settings-divider"></div>
        <button class="about-button" @click="showAbout = true">About</button>
      </section>
    </div>
    </Transition>

    <div v-if="showQuickSettings" class="modal-backdrop" @click.self="showQuickSettings = false">
      <section class="modal card settings-modal quick-settings-modal">
        <div class="section-heading"><div><span class="eyebrow">CUSTOMIZE</span><h2>Quick install shortcuts</h2></div><button class="close" aria-label="Close quick shortcuts" @click="showQuickSettings = false">×</button></div>
        <p class="hint">These shortcuts appear above the template picker when adding or editing a connection. Arrange them in the order you prefer.</p>
        <button class="secondary template-reset-button" type="button" @click="restoreQuickTemplateDefaults">Restore defaults</button>
        <div v-if="quickTemplateIds.length" class="quick-shortcut-list">
          <div v-for="(id, index) in quickTemplateIds" :key="id" class="quick-shortcut-card">
            <div class="quick-shortcut-number">{{ index + 1 }}</div><div class="quick-shortcut-copy"><strong>{{ panelTemplates.find(t => t.id === id)?.name || id }}</strong><span>{{ panelTemplates.find(t => t.id === id)?.url || '' }}</span></div>
            <div class="quick-shortcut-actions"><button type="button" aria-label="Move up" title="Move up" :disabled="index === 0" @click="moveQuickTemplate(id, -1)">↑</button><button type="button" aria-label="Move down" title="Move down" :disabled="index === quickTemplateIds.length - 1" @click="moveQuickTemplate(id, 1)">↓</button><button type="button" class="remove-shortcut" aria-label="Remove shortcut" title="Remove" @click="removeQuickTemplate(id)">×</button></div>
          </div>
        </div><div v-else class="quick-shortcut-empty">No shortcuts yet. Add one below to make template selection faster.</div>
        <div class="quick-shortcut-add">
          <label>Select template to add</label><div class="quick-template-picker"><button class="quick-template-picker-trigger" type="button" :aria-expanded="quickTemplatePickerOpen" @click="quickTemplatePickerOpen = !quickTemplatePickerOpen"><span>{{ panelTemplates.find(t => t.id === quickTemplateToAdd)?.name || 'Choose a dashboard template…' }}</span><span class="picker-chevron">{{ quickTemplatePickerOpen ? '⌃' : '⌄' }}</span></button><div v-if="quickTemplatePickerOpen" class="quick-template-picker-menu"><div class="template-picker-menu-heading">Available templates</div><button v-for="t in panelTemplates.filter(t => !quickTemplateIds.includes(t.id))" :key="t.id" type="button" class="template-picker-option template-picker-option-rich" @click="quickTemplateToAdd = t.id; quickTemplatePickerOpen = false"><span class="template-option-icon">▤</span><span class="template-option-copy"><strong>{{ t.name }}</strong><small>Add this template to quick shortcuts</small></span></button></div></div>
          <button class="quick-add-action" type="button" :disabled="!quickTemplateToAdd" @click="addQuickTemplate"><span>＋</span> Add shortcut</button>
          <p v-if="!panelTemplates.some(t => !quickTemplateIds.includes(t.id))" class="hint">All available templates are already in your shortcuts.</p>
        </div>
      </section>
    </div>
    <div v-if="showTemplateSettings" class="modal-backdrop" @click.self="showTemplateSettings = false">
      <section class="modal card settings-modal template-settings-modal">
        <div class="section-heading"><div><span class="eyebrow">DASHBOARD</span><h2>Dashboard templates</h2></div><button class="close" aria-label="Close template settings" @click="showTemplateSettings = false">×</button></div>
        <p class="hint">A template connects a dashboard URL to your controller. Use placeholders <code>%host</code>, <code>%port</code> and <code>%secret</code> where connection details should be inserted.</p>
        <button class="secondary template-reset-button" type="button" @click="resetTemplatesToDefaults">Restore built-in templates</button>
        <div v-if="panelTemplates.length" class="template-management-list">
          <div v-for="t in panelTemplates" :key="t.id" class="template-management-card"><div class="template-management-copy"><strong>{{ t.name }}</strong><code>{{ t.url }}</code></div><div class="template-management-actions"><button type="button" @click="editTemplate(t)">Edit</button><button type="button" class="template-remove" @click="deleteTemplate(t.id)">Remove</button></div></div>
        </div><div v-else class="quick-shortcut-empty">No templates yet. Create one below.</div>
        <div class="template-form-heading"><strong>{{ editingTemplateId ? 'Edit template' : 'Create a template' }}</strong><button v-if="editingTemplateId" type="button" class="template-cancel-edit" @click="editingTemplateId='';templateName='';templateUrl=''">Cancel edit</button></div>
        <label for="template-name">Template name</label><input id="template-name" v-model="templateName" placeholder="e.g. My dashboard"/>
        <label for="template-url">Dashboard URL template</label><textarea id="template-url" v-model="templateUrl" rows="3" placeholder="https://example.com/?hostname=%host&port=%port&secret=%secret"></textarea>
        <p class="hint template-placeholder-help">Use placeholders in the URL to insert controller details automatically. They can be anywhere in the URL.</p>
        <div class="modal-actions"><button class="secondary" @click="editingTemplateId='';templateName='';templateUrl=''">{{ editingTemplateId ? 'Cancel' : 'Clear form' }}</button><button @click="saveTemplate" :disabled="!templateName.trim() || !templateUrl.trim()">{{ editingTemplateId ? 'Save changes' : 'Create template' }}</button></div>
      </section>
    </div>

    <div v-if="showAbout" class="modal-backdrop about-backdrop" @click.self="showAbout = false">
      <section class="modal card about-modal">
        <div class="section-heading"><div><span class="eyebrow">APPLICATION</span><h2>About</h2></div><button class="close" aria-label="Close about" @click="showAbout = false">×</button></div>
        <div class="about-brand"><div class="about-logo" aria-label="Mihomo MultiPanel app icon"><svg viewBox="0 0 512 512" role="img" aria-hidden="true"><g transform="translate(92 92) scale(.64)"><path fill="currentColor" d="M256 64 432 160 432 352 256 448 80 352 80 160Z"/><g fill="none" stroke="#fff" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"><path d="M256 64 432 160 432 352 256 448 80 352 80 160Z"/></g></g></svg></div><div><strong>Mihomo MultiPanel</strong><span>Version 0.1.0</span></div></div>
        <p class="hint about-description">A simple hub for managing Mihomo controllers and web dashboards.</p>
        <a class="about-link" href="https://github.com/kwerty2897/mihomo-multipanel" target="_blank" rel="noreferrer">GitHub project <span>↗</span></a>
        <p class="about-footer">Made for the Mihomo community.</p>
      </section>
    </div>


    <div v-if="showDeviceEdit" class="modal-backdrop" @click.self="showDeviceEdit=false"><section class="modal card device-management-modal"><div class="section-heading"><div><span class="eyebrow">DEVICE</span><h2>Edit device</h2></div><button class="close" @click="showDeviceEdit=false">×</button></div><label for="device-name-edit">Device name</label><input id="device-name-edit" v-model="deviceEditName" placeholder="Home, VPS, Router…"/><label>Connections</label><div class="device-connection-edit-list"><div v-for="profile in profiles.filter(p => deviceKey(p) === editingDeviceController)" :key="profile.id" class="device-connection-edit-row"><div><strong>{{ profile.name }}</strong><span>{{ safeDisplayUrl(profile.panelUrl) }}</span></div><button type="button" @click="prepareEditDashboard(profile)">Edit connection</button></div></div><div class="modal-actions"><button class="secondary" @click="showDeviceEdit=false">Cancel</button><button class="device-name-save" @click="saveDeviceName" :disabled="!deviceEditName.trim()">Save name</button></div></section></div>
    <div v-if="showEdit" class="modal-backdrop" @click.self="showEdit = false">
      <section class="modal card">
        <div class="section-heading"><div><span class="eyebrow">CONNECTION</span><h2>Edit controller</h2></div><button class="close" @click="showEdit = false">×</button></div>
        <label for="edit-profile-name">Name (optional)</label><input id="edit-profile-name" v-model="name" placeholder="Home, VPS, Router…"/>

        <template v-if="selectedTemplate"><label for="edit-host">Host / IP</label><input id="edit-host" v-model="host" placeholder="192.168.1.1" autocapitalize="none" spellcheck="false" @focus="scrollInputIntoView"/><label for="edit-port">Port</label><input id="edit-port" v-model="port" inputmode="numeric" placeholder="9090" @focus="scrollInputIntoView"/><label for="edit-secret">Secret (optional)</label><div class="secret-input-wrap"><input id="edit-secret" v-model="secret" :type="revealSecret ? 'text' : 'password'" autocapitalize="none" spellcheck="false" @focus="scrollInputIntoView"/><button type="button" class="secret-toggle" @click="revealSecret = !revealSecret">{{ revealSecret ? 'Hide' : 'Show' }}</button></div><label for="edit-mihomo-url">Mihomo URL (optional)</label><input id="edit-mihomo-url" v-model="mihomoUrl" placeholder="http://192.168.1.1:9090" autocapitalize="none" spellcheck="false" @focus="scrollInputIntoView"/><p class="hint">Use this if Mihomo is managed through another dashboard or its API is exposed at a different address.</p></template><template v-else><label for="edit-manual-panel-url">Dashboard URL</label><input id="edit-manual-panel-url" v-model="manualPanelUrl" placeholder="https://dashboard.example" autocapitalize="none" spellcheck="false" @focus="scrollInputIntoView"/><p class="hint">Configure the connection manually inside the dashboard.</p></template>
                <div class="quick-template-presets" v-if="quickTemplateIds.length"><span class="quick-template-label">Quick select</span><div class="quick-template-buttons"><button v-for="id in quickTemplateIds" :key="id" type="button" @click="selectedTemplateId = id">{{ panelTemplates.find(t => t.id === id)?.name || id }}</button></div></div>
        <label>Dashboard template</label><div class="template-picker"><button type="button" class="template-picker-trigger" :aria-expanded="editTemplatePickerOpen" @click="editTemplatePickerOpen = !editTemplatePickerOpen"><span>{{ panelTemplates.find(t => t.id === selectedTemplateId)?.name || 'Not selected' }}</span><span class="picker-chevron">⌄</span></button><div v-if="editTemplatePickerOpen" class="template-picker-menu"><div class="template-picker-menu-heading">Choose a dashboard template</div><button type="button" class="template-picker-option template-picker-option-rich" @click="selectedTemplateId = ''; editTemplatePickerOpen = false"><span class="template-option-icon">○</span><span class="template-option-copy"><strong>Not selected</strong><small>Configure dashboard URL manually</small></span></button><button v-for="t in panelTemplates" :key="t.id" type="button" class="template-picker-option template-picker-option-rich" @click="selectedTemplateId = t.id; editTemplatePickerOpen = false"><span class="template-option-icon">▤</span><span class="template-option-copy"><strong>{{ t.name }}</strong><small>Use this dashboard preset</small></span><span class="template-option-check">{{ selectedTemplateId === t.id ? '✓' : '' }}</span></button></div></div>
        <div class="animation-setting connection-http-setting"><div class="animation-setting-copy"><strong>HTTP access</strong><span>HTTP and mixed-content resources are allowed globally.</span></div></div><div class="settings-divider"></div><div class="modal-actions"><button class="secondary" @click="showEdit = false">Cancel</button><button @click="saveEdit" :disabled="editSaveDisabled">Save</button><button class="secondary" @click="removeProfile(editingId!); showEdit = false">Delete</button></div>
      </section>
    </div>

    <div v-if="showAdd" class="modal-backdrop" @click.self="showAdd = false">
      <section class="modal card">
        <div class="section-heading"><div><span class="eyebrow">NEW CONNECTION</span><h2>Add controller</h2></div><button class="close" @click="showAdd = false">×</button></div>
        <label for="profile-name">Name (optional)</label><div class="quick-template-presets" v-if="quickTemplateIds.length"><span class="quick-template-label">Quick select</span><div class="quick-template-buttons"><button v-for="id in quickTemplateIds" :key="id" type="button" @click="selectedTemplateId = id">{{ panelTemplates.find(t => t.id === id)?.name || id }}</button></div></div><input id="profile-name" v-model="name" placeholder="Home, VPS, Router…"/>
        <label>Dashboard template</label><div class="template-picker"><button type="button" class="template-picker-trigger" :aria-expanded="templatePickerOpen" @click="templatePickerOpen = !templatePickerOpen"><span>{{ panelTemplates.find(t => t.id === selectedTemplateId)?.name || 'Not selected' }}</span><span class="picker-chevron">⌄</span></button><div v-if="templatePickerOpen" class="template-picker-menu"><div class="template-picker-menu-heading">Choose a dashboard template</div><button type="button" class="template-picker-option template-picker-option-rich" @click="selectedTemplateId = ''; templatePickerOpen = false"><span class="template-option-icon">○</span><span class="template-option-copy"><strong>Not selected</strong><small>Configure dashboard URL manually</small></span></button><button v-for="t in panelTemplates" :key="t.id" type="button" class="template-picker-option template-picker-option-rich" @click="selectedTemplateId = t.id; templatePickerOpen = false"><span class="template-option-icon">▤</span><span class="template-option-copy"><strong>{{ t.name }}</strong><small>Use this dashboard preset</small></span><span class="template-option-check">{{ selectedTemplateId === t.id ? '✓' : '' }}</span></button></div></div>
        <template v-if="selectedTemplate"><p class="hint live-template-url">URL preview: {{ safeDisplayUrl(livePanelUrl) }}</p><label for="add-host">Host / IP</label><input id="add-host" v-model="host" placeholder="192.168.1.1" autocapitalize="none" spellcheck="false" @focus="scrollInputIntoView"/><label for="add-port">Port</label><input id="add-port" v-model="port" inputmode="numeric" placeholder="9090" @focus="scrollInputIntoView"/><label for="add-secret">Secret (optional)</label><div class="secret-input-wrap"><input id="add-secret" v-model="secret" :type="revealSecret ? 'text' : 'password'" autocapitalize="none" spellcheck="false" @focus="scrollInputIntoView"/><button type="button" class="secret-toggle" @click="revealSecret = !revealSecret">{{ revealSecret ? 'Hide' : 'Show' }}</button></div><label for="add-mihomo-url">Mihomo URL (optional)</label><input id="add-mihomo-url" v-model="mihomoUrl" placeholder="http://192.168.1.1:9090" autocapitalize="none" spellcheck="false" @focus="scrollInputIntoView"/><p class="hint">Optional direct API address, used for availability checks if the dashboard is hosted elsewhere.</p></template>
        <template v-else><label for="manual-panel-url">Dashboard URL</label><input id="manual-panel-url" v-model="manualPanelUrl" placeholder="https://dashboard.example" autocapitalize="none" spellcheck="false" @focus="scrollInputIntoView"/><p class="hint">The dashboard will open as entered. Configure its connection manually inside the dashboard.</p></template>
        <div class="animation-setting connection-http-setting"><div class="animation-setting-copy"><strong>Allow insecure HTTP</strong><span>Permit HTTP and mixed-content resources for this connection. Use only with trusted dashboards.</span></div><button class="switch" type="button" role="switch" :aria-checked="allowInsecureHttp" :class="{ enabled: allowInsecureHttp }" @click="allowInsecureHttp = !allowInsecureHttp"><span></span></button></div><div class="settings-divider"></div><div class="modal-actions"><button class="secondary" @click="showAdd = false">Cancel</button><button @click="addProfile" :disabled="addSaveDisabled">Save</button></div>
      </section>
    </div>
  </main>
</template>
