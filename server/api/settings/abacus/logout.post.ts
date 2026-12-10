import { callAbacusSetup } from '../../../utils/abacus-proxy'

export default defineEventHandler(async () => callAbacusSetup('POST', '/logout'))
