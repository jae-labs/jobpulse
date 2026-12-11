import { describe, expect, it } from 'vitest';
import { getNavLabel } from './navigation';

describe('getNavLabel', () => {
  it.each([
    ['overview', 'nav.overview'],
    ['jobs', 'nav.opportunities'],
    ['tax', 'nav.taxCalculator'],
    ['privacy', 'privacy.notice'],
    ['profile', 'nav.profile'],
    ['members', 'memberManagement.title'],
  ] as const)('uses the translated label for %s', (tab, key) => {
    expect(getNavLabel(label => `translated:${label}`, tab)).toBe(`translated:${key}`);
  });
});
