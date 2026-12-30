// Operator details for /impressum and /datenschutz. They come from the
// environment so no private address lives in the repository; without a name
// both pages and their links are off.
export function useLegalNotice() {
  const legal = useRuntimeConfig().public.legal
  return { legal, enabled: Boolean(legal.name) }
}
