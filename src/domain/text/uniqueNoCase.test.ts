import { describe, expect, it } from 'vitest';
import { uniqueNoCase } from './uniqueNoCase';

describe('uniqueNoCase', () => {
  it('keeps the first spelling of values that differ only in case or spacing', () => {
    expect(uniqueNoCase(['Long', 'Short', 'long', ' short', 'LONG', '', '15m', '15M'])).toEqual(['Long', 'Short', '15m']);
  });
});
