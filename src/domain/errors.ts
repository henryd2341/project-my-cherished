export type ErrorCode = 'ACTIVITY_LOCKED' | 'ITEM_MISSING' | 'INSUFFICIENT_ACTION_POINTS' | 'INTERACTION_MISSING' | 'PREVIEW_INVALID' | 'LANDSCAPE_REQUIRED' | 'RUN_MISSING' | 'INTERACTION_PENDING' | 'READ_ONLY' | 'INVALID_PHASE' | 'POLICY_REQUIRED' | 'INSUFFICIENT_FUNDS' | 'AI_DISABLED' | 'AI_CONFIG_INVALID' | 'AI_AUTH' | 'AI_RATE_LIMIT' | 'AI_SERVER' | 'AI_CONNECTION' | 'AI_TRUNCATED' | 'AI_INCOMPLETE' | 'AI_RESPONSE_INVALID' | 'AI_CONTENT_FILTER' | 'REQUEST_CANCELLED' | 'STALE_REVISION' | 'STORAGE_FULL' | 'STORAGE_WRITE_FAILED' | 'GARMENT_INVALID'

export class AppError extends Error {
  constructor(readonly code: ErrorCode | 'INVALID_IMPORT' | 'UNSUPPORTED_VERSION' | 'AI_BUDGET_EXCEEDED' | 'TOOL_CALL_CONFLICT', message: string) { super(message); this.name = 'AppError' }
}

export function storageError(error: unknown, subject: '设置' | '进度' = '设置'): AppError {
  if (error instanceof AppError) return error
  return error instanceof DOMException && error.name === 'QuotaExceededError'
    ? new AppError('STORAGE_FULL', `浏览器存储空间不足。旧${subject}未改变，请释放空间后重试。`)
    : new AppError('STORAGE_WRITE_FAILED', `无法读取或保存本地${subject}，请检查浏览器存储权限后重试。`)
}
