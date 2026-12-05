import { describe, expect, it } from 'vitest';
import { madridClock, shiftDate } from '../../src/venue/business-clock.js';

describe('madridClock', () => {
  it('reads the venue business date and minute of day in Europe/Madrid', () => {
    expect(madridClock(new Date('2026-10-19T21:30:00Z'))).toEqual({
      date: '2026-10-19',
      weekday: 1,
      minutes: 23 * 60 + 30,
    });
  });

  it('keeps the 23:30 order on the 19th even though UTC is already the 19th at night', () => {
    expect(madridClock(new Date('2026-10-19T21:30:00Z')).date).toBe('2026-10-19');
  });

  it('moves to the 20th just after Madrid midnight', () => {
    expect(madridClock(new Date('2026-10-19T22:05:00Z')).date).toBe('2026-10-20');
  });

  it('follows the winter offset after the clocks change', () => {
    expect(madridClock(new Date('2026-11-10T22:30:00Z')).minutes).toBe(23 * 60 + 30);
  });
});

describe('shiftDate', () => {
  it('moves across a month and a year end', () => {
    expect(shiftDate('2026-03-01', -1)).toBe('2026-02-28');
    expect(shiftDate('2026-12-31', 1)).toBe('2027-01-01');
  });
});
