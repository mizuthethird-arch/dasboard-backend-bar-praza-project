import { describe, expect, it } from 'vitest';
import { parseCookies } from '../../src/middleware/cookies.js';

describe('parseCookies', () => {
  it('is empty without a header', () => {
    expect(parseCookies(undefined).size).toBe(0);
  });

  it('ignores pairs without a value separator or a name, and keeps the first duplicate', () => {
    const cookies = parseCookies('flag; =x; a=1; a=2');
    expect([...cookies]).toEqual([['a', '1']]);
  });

  it('keeps equals signs and strips one pair of quotes', () => {
    const cookies = parseCookies('t=ab==; q="quoted"; __proto__=safe');
    expect(cookies.get('t')).toBe('ab==');
    expect(cookies.get('q')).toBe('quoted');
    expect(cookies.get('__proto__')).toBe('safe');
  });
});
