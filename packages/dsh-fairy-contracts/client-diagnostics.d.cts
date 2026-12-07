export const FAIRY_LOG_PREFIX: 'DSH_FAIRY_LOG'
export interface DiagnosticRecord {
  schema: number
  timestamp: string
  level: 'info' | 'warn' | 'error'
  module: string
  operation: string
  event: string
  context: unknown
  error?: { name: string; code?: string; message: string }
  duration_ms?: number
}
export interface FairyDiagnostics {
  start(): number
  metric(operation: string, startedAt: number, context?: Record<string, unknown>, options?: { thresholdMs?: number }): DiagnosticRecord | null
  guard<T>(operation: string, callback: () => T, context?: Record<string, unknown>): T
  info(operation: string, context?: Record<string, unknown>): DiagnosticRecord | null
  warn(operation: string, context?: Record<string, unknown>, error?: unknown): DiagnosticRecord | null
  error(operation: string, error?: unknown, context?: Record<string, unknown>): DiagnosticRecord | null
}
export function createFairyDiagnostics(moduleName: string, sink?: Pick<Console, 'info' | 'log' | 'warn' | 'error'>): FairyDiagnostics
