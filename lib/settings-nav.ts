/** The areas under /settings, in navigation order. `key` names the label in
 *  `settings.nav.*` and is the page title as well. */
export const SETTINGS_NAV = [
  { group: 'operate', items: [
    { key: 'overview', to: '/settings' },
    { key: 'dashboard', to: '/settings/dashboard' },
    { key: 'countries', to: '/settings/countries' },
    { key: 'runs', to: '/settings/runs' },
  ] },
  { group: 'configure', items: [
    { key: 'ai', to: '/settings/ai' },
    { key: 'aiCosts', to: '/settings/ai-costs' },
    { key: 'locationData', to: '/settings/location-data' },
    { key: 'search', to: '/settings/search' },
  ] },
  { group: 'manage', items: [
    { key: 'lawyers', to: '/settings/lawyers' },
    { key: 'messages', to: '/settings/messages' },
    { key: 'archive', to: '/settings/archive' },
    { key: 'system', to: '/settings/system' },
  ] },
] as const

/** The area a path belongs to; a country page belongs to the countries. */
export function activeSettingsNavKey(path: string): string {
  const items = SETTINGS_NAV.flatMap((group) => [...group.items])
  return items.find((item) => item.to !== '/settings' && (path === item.to || path.startsWith(`${item.to}/`)))?.key ?? 'overview'
}
