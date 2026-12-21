import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { localDayRange } from '../../src/model/local-day.ts'

test('localDayRange uses local midnight boundaries and rolls across month and year ends', () => {
  const cases = [
    [new Date(2026, 11, 21, 15, 30, 1, 250), new Date(2026, 11, 21), new Date(2026, 11, 22)],
    [new Date(2026, 11, 31, 23, 59, 59, 999), new Date(2026, 11, 31), new Date(2027, 0, 1)],
    [new Date(2028, 1, 28, 0, 0, 0, 0), new Date(2028, 1, 28), new Date(2028, 1, 29)],
  ] as const
  for (const [now, start, end] of cases) {
    assert.deepEqual(localDayRange(now.getTime()), { start: start.getTime(), end: end.getTime() }, String(now))
  }
})

test('localDayRange keeps 23-hour and 25-hour DST days in a local timezone', () => {
  const moduleUrl = new URL('../../src/model/local-day.ts', import.meta.url).href
  const script = [
    `const { localDayRange } = await import(${JSON.stringify(moduleUrl)})`,
    'const spring = localDayRange(new Date(2026, 2, 8, 12).getTime())',
    'const fall = localDayRange(new Date(2026, 10, 1, 12).getTime())',
    'process.stdout.write(JSON.stringify({ spring: (spring.end - spring.start) / 3600000, fall: (fall.end - fall.start) / 3600000 }))',
  ].join(';')
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    env: { ...process.env, TZ: 'America/New_York' }, encoding: 'utf8',
  })
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout), { spring: 23, fall: 25 })
})
