/** Viewer-local calendar day boundaries for the Completed view. */

export interface LocalDayRange {
  readonly start: number
  readonly end: number
}

export function localDayRange(now: number): LocalDayRange {
  const date = new Date(now)
  return {
    start: new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime(),
    end: new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime(),
  }
}
