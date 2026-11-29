import { afterEach, describe, expect, it } from 'vitest';
import { isBirthday } from './birthday';

describe('birthday mode', () => {
  afterEach(() => {
    delete process.env.BIRTHDAY_USERNAME;
    delete process.env.BIRTHDAY_UNTIL;
  });

  it('is off unless both settings are there', () => {
    expect(isBirthday('pat', 0)).toBe(false);
    process.env.BIRTHDAY_USERNAME = 'pat';
    expect(isBirthday('pat', 0)).toBe(false);
    process.env.BIRTHDAY_UNTIL = 'soon';
    expect(isBirthday('pat', 0)).toBe(false);
  });

  it('is on for that account only, until the time it ends', () => {
    process.env.BIRTHDAY_USERNAME = ' Pat ';
    process.env.BIRTHDAY_UNTIL = '1000';
    expect(isBirthday('pat', 999)).toBe(true);
    expect(isBirthday('PAT', 0)).toBe(true);
    expect(isBirthday('sam', 999)).toBe(false);
    expect(isBirthday('pat', 1000)).toBe(false);
  });
});
