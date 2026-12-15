import { describe, it, expect } from 'vitest'
import { formatDuration } from '../gallery-video'

describe('formatDuration', () => {
  it.each([
    [0, '0:00'],
    [9, '0:09'],
    [21, '0:21'],
    [60, '1:00'],
    [85, '1:25'],
    [84.6, '1:25'],
    [3600, '60:00'],
    [-3, '0:00']
  ])('%s s -> %s', (s, out) => expect(formatDuration(s)).toBe(out))
})
