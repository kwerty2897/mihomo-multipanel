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

/** Return a literal IPv4/IPv6 address from a controller URL; hostnames are not shown as IPs. */
export function getControllerIp(controller: string): string {
  try {
    const hostname = new URL(controller).hostname.replace(/^\[|\]$/g, '')
    const ipv4 = /^(?:\d{1,3}\.){3}\d{1,3}$/.test(hostname)
      && hostname.split('.').every(part => Number(part) >= 0 && Number(part) <= 255)
    const ipv6 = hostname.includes(':') && /^[0-9a-f:]+$/i.test(hostname)
    return ipv4 || ipv6 ? hostname : ''
  } catch {
    return ''
  }
}
