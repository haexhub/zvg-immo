import { readStatusErrorReasons, type StatusErrorReasons } from '~/server/utils/status-error-reasons'

export default defineEventHandler((): Promise<StatusErrorReasons> => readStatusErrorReasons())
