import { callAbacusSetup } from '../../../utils/abacus-proxy'

export default defineEventHandler(async (event) => {
  const body = await readBody<{ email?: unknown }>(event)
  const email = typeof body?.email === 'string' ? body.email.trim() : ''
  if (!email) throw createError({ statusCode: 400, statusMessage: 'E-Mail-Adresse fehlt.' })
  return callAbacusSetup('POST', '/login', { email })
})
