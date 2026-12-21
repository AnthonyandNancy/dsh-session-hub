/** Non-sensitive, deduplicated diagnostics for the Session Hub plugin. */

export type DiagnosticCode =
  | 'ANCHOR_MISSING'
  | 'ANCHOR_AMBIGUOUS'
  | 'ANCHOR_LAYOUT_INVALID'
  | 'STATUS_UNAVAILABLE'
  | 'WORKSPACE_UNAVAILABLE'
  | 'REFRESH_FAILED'
  | 'PIN_FAILED'
  | 'NAV_FAILED'
  | 'HOST_UNSUPPORTED'

export interface DiagnosticReporter {
  /** Emit one code per active failure episode. */
  report(code: DiagnosticCode): void
  /** Clear an active failure episode after recovery. */
  reset(code: DiagnosticCode): void
  /** Whether the code is currently in its reported episode. */
  isActive(code: DiagnosticCode): boolean
}

export const DIAGNOSTIC_PREFIX = '[dsh-session-hub@0.1.0]'

/**
 * Create a diagnostic reporter that prints only the plugin version and a fixed code.
 * @param sink - destination for diagnostic lines, defaulting to `console.warn`.
 */
export function createDiagnosticReporter(
  sink: (line: string) => void = line => { console.warn(line) },
): DiagnosticReporter {
  const active = new Set<DiagnosticCode>()
  return {
    report(code) {
      if (active.has(code)) return
      active.add(code)
      sink(`${DIAGNOSTIC_PREFIX} ${code}`)
    },
    reset(code) {
      active.delete(code)
    },
    isActive(code) {
      return active.has(code)
    },
  }
}
