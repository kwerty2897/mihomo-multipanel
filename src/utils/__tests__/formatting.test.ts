import { describe, expect, it } from 'vitest'
import { formatDashboardCount } from '../formatting'

describe('formatDashboardCount', () => {
  it('formats English singular and plural labels', () => {
    expect(formatDashboardCount(1, 'en')).toBe('1 dashboard')
    expect(formatDashboardCount(2, 'en')).toBe('2 dashboards')
  })

  it('uses the correct Russian plural forms', () => {
    expect(formatDashboardCount(1, 'ru')).toBe('1 панель')
    expect(formatDashboardCount(2, 'ru')).toBe('2 панели')
    expect(formatDashboardCount(5, 'ru')).toBe('5 панелей')
    expect(formatDashboardCount(21, 'ru')).toBe('21 панель')
    expect(formatDashboardCount(22, 'ru')).toBe('22 панели')
    expect(formatDashboardCount(11, 'ru')).toBe('11 панелей')
  })
})
