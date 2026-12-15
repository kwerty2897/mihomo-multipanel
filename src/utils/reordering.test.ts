import { describe, expect, it } from 'vitest'
import type { Profile } from './validation'
import { reorderDashboardProfiles, reorderDeviceProfiles } from './reordering'

function profile(id: number, deviceGroupId: string): Profile {
  return { id, deviceGroupId, deviceName: deviceGroupId, name: 'Panel ' + id, controller: 'http://192.0.2.' + id + ':9090', panelUrl: 'https://example.com/' + id }
}

describe('profile ordering', () => {
  it('moves complete devices without changing dashboard order within each device', () => {
    const profiles = [profile(1, 'a'), profile(2, 'b'), profile(3, 'a'), profile(4, 'c')]
    const result = reorderDeviceProfiles(profiles, 'a', 'c')
    expect(result.map(item => item.id)).toEqual([2, 4, 1, 3])
  })

  it('moves a dashboard within its device only', () => {
    const profiles = [profile(1, 'a'), profile(2, 'b'), profile(3, 'a'), profile(4, 'a')]
    const result = reorderDashboardProfiles(profiles, 4, 1)
    expect(result.filter(item => item.deviceGroupId === 'a').map(item => item.id)).toEqual([4, 1, 3])
    expect(result.find(item => item.id === 2)).toBeDefined()
  })

  it('ignores cross-device dashboard drops and unknown IDs', () => {
    const profiles = [profile(1, 'a'), profile(2, 'b')]
    expect(reorderDashboardProfiles(profiles, 1, 2)).toBe(profiles)
    expect(reorderDashboardProfiles(profiles, 9, 2)).toBe(profiles)
  })
})
