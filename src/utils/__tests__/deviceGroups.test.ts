import { describe, expect, it } from 'vitest'
import { groupProfiles } from '../deviceGroups'
import type { Profile } from '../validation'

function profile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: 1,
    deviceGroupId: 'device-1',
    name: 'YACD',
    controller: 'http://192.168.50.1:9090',
    panelUrl: 'https://yacd.metacubex.one/',
    ...overrides,
  }
}

describe('device and dashboard names', () => {
  it('does not use a dashboard name as the device name for legacy profiles', () => {
    const [device] = groupProfiles([profile({ name: 'Renamed dashboard' })])
    expect(device.name).toBe('192.168.50.1')
    expect(device.dashboards[0].name).toBe('Renamed dashboard')
  })

  it('keeps the explicit device name independent from dashboard names', () => {
    const [device] = groupProfiles([
      profile({ name: 'YACD', deviceName: 'Home router' }),
      profile({ id: 2, name: 'Zash', deviceName: 'Home router' }),
    ])
    expect(device.name).toBe('Home router')
    expect(device.dashboards.map(dashboard => dashboard.name)).toEqual(['YACD', 'Zash'])
  })

  it('ignores blank stored device names and falls back to the controller host', () => {
    const [device] = groupProfiles([profile({ name: 'Renamed dashboard', deviceName: '   ' })])
    expect(device.name).toBe('192.168.50.1')
  })

  it('derives a stable device label from the controller host when no device name exists', () => {
    const [device] = groupProfiles([
      profile({ name: 'Dashboard A' }),
      profile({ id: 2, name: 'Dashboard B' }),
    ])
    expect(device.name).toBe('192.168.50.1')
  })
})
