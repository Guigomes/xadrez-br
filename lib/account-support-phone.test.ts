import { describe, expect, it } from 'vitest';
import { normalizeSupportPhone } from './account-support-phone';

describe('normalizeSupportPhone', () => {
  it.each(['', '  '])('treats %j as optional', (input) => {
    expect(normalizeSupportPhone(input)).toBeNull();
  });

  it.each([
    ['(67) 90000-0000', '+5567900000000'],
    ['(67) 3000-0000', '+556730000000'],
    ['55 67 90000-0000', '+5567900000000'],
    ['+55 (67) 90000-0000', '+5567900000000'],
    ['+1 (202) 555-0123', '+12025550123'],
  ])('normalizes %s', (input, expected) => {
    expect(normalizeSupportPhone(input)).toBe(expected);
  });

  it.each(['90000-0000', '67 9abc 0000', '++55 67 90000-0000', '+00000000', '+1234567890123456'])('rejects %s', (input) => {
    expect(normalizeSupportPhone(input)).toBeUndefined();
  });
});
