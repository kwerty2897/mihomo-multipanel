const russianPluralRules = new Intl.PluralRules('ru')

export function formatDashboardCount(count: number, language: 'en' | 'ru'): string {
  if (language === 'en') {
    return `${count} ${count === 1 ? 'dashboard' : 'dashboards'}`
  }

  const form = russianPluralRules.select(count)
  const noun = form === 'one' ? 'панель' : form === 'few' ? 'панели' : 'панелей'
  return `${count} ${noun}`
}
