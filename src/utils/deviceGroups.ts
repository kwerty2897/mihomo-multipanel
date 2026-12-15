import { normalizeUrl, type Profile } from './validation'

export type DeviceGroup = {
  groupKey: string
  controller: string
  name: string
  dashboards: Profile[]
}

/**
 * Stable device identity for profiles.
 * New profiles use an explicit group ID; legacy profiles fall back to a
 * normalized controller URL so equivalent URL spellings do not split a device.
 */
export function getDeviceGroupKey(profile: Pick<Profile, 'deviceGroupId' | 'controller'>): string {
  const groupId = typeof profile.deviceGroupId === 'string' ? profile.deviceGroupId.trim() : ''
  if (groupId) return groupId
  return normalizeUrl(profile.controller) || profile.controller.trim()
}

export function groupProfiles(profiles: Profile[]): DeviceGroup[] {
  const groups = new Map<string, Profile[]>()
  for (const profile of profiles) {
    const key = getDeviceGroupKey(profile)
    const dashboards = groups.get(key)
    if (dashboards) dashboards.push(profile)
    else groups.set(key, [profile])
  }

  return Array.from(groups, ([groupKey, dashboards]) => ({
    groupKey,
    controller: dashboards[0]?.controller || groupKey,
    name: dashboards.find(profile => profile.deviceName?.trim())?.deviceName?.trim()
      || (() => {
        try { return new URL(dashboards[0]?.controller || '').hostname } catch { return '' }
      })()
      || dashboards[0]?.controller
      || groupKey,
    dashboards,
  }))
}
