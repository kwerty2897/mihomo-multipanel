import { getDeviceGroupKey, groupProfiles } from './deviceGroups'
import type { Profile } from './validation'

function moveItem<T>(items: T[], from: number, to: number): T[] {
  if (from < 0 || to < 0 || from >= items.length || to >= items.length || from === to) return items
  const result = [...items]
  const [item] = result.splice(from, 1)
  result.splice(to, 0, item)
  return result
}

/** Move a whole device while keeping each device's dashboard order intact. */
export function reorderDeviceProfiles(profiles: Profile[], sourceKey: string, targetKey: string): Profile[] {
  if (sourceKey === targetKey) return profiles
  const groups = groupProfiles(profiles)
  const from = groups.findIndex(group => group.groupKey === sourceKey)
  const to = groups.findIndex(group => group.groupKey === targetKey)
  if (from < 0 || to < 0) return profiles
  return moveItem(groups, from, to).flatMap(group => group.dashboards)
}

/** Move a dashboard only within its current device. */
export function reorderDashboardProfiles(profiles: Profile[], sourceId: number, targetId: number): Profile[] {
  if (sourceId === targetId) return profiles
  const source = profiles.find(profile => profile.id === sourceId)
  const target = profiles.find(profile => profile.id === targetId)
  if (!source || !target || getDeviceGroupKey(source) !== getDeviceGroupKey(target)) return profiles
  const groups = groupProfiles(profiles)
  const group = groups.find(item => item.groupKey === getDeviceGroupKey(source))
  if (!group) return profiles
  const from = group.dashboards.findIndex(profile => profile.id === sourceId)
  const to = group.dashboards.findIndex(profile => profile.id === targetId)
  if (from < 0 || to < 0) return profiles
  group.dashboards = moveItem(group.dashboards, from, to)
  return groups.flatMap(item => item.dashboards)
}
