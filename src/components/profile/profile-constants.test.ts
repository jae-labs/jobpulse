import { describe, it, expect } from 'vitest';
import { parsePhone } from './profile-constants';

describe('profileConstants', () => {
  describe('parsePhone', () => {
    it('returns empty dial when input is empty or undefined', () => {
      expect(parsePhone('')).toEqual({ dial: '', number: '' });
      expect(parsePhone(undefined)).toEqual({ dial: '', number: '' });
    });

    it('parses Irish phone numbers correctly', () => {
      const parsed = parsePhone('+353 00 000 0000');
      expect(parsed.dial).toBe('+353');
      expect(parsed.number).toBe('00 000 0000');
    });

    it('parses UK and US phone numbers correctly', () => {
      const uk = parsePhone('+44 20 7946 0100');
      expect(uk.dial).toBe('+44');
      expect(uk.number).toBe('20 7946 0100');

      const us = parsePhone('+1 202 555 0100');
      expect(us.dial).toBe('+1');
      expect(us.number).toBe('202 555 0100');
    });

    it('falls back gracefully on unknown prefix', () => {
      const other = parsePhone('0000000000');
      expect(other.dial).toBe('');
      expect(other.number).toBe('0000000000');
    });
  });
});
