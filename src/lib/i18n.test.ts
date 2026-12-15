import { describe, it, expect } from 'vitest';
import i18n, { resources, supportedLanguages, formatDate, formatNumber } from './i18n';

function leafKeys(value: object, prefix = ''): string[] {
  return Object.entries(value).flatMap(([key, child]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof child === 'object' && child !== null ? leafKeys(child, path) : [path];
  });
}

describe('i18n Internationalization', () => {
  it('switches the active translation and document language together', async () => {
    const original = i18n.language;
    try {
      await i18n.changeLanguage('en');
      expect(i18n.t('common.apply')).toBe('Apply');
      await i18n.changeLanguage('pt-BR');
      expect(document.documentElement.lang).toBe('pt-BR');
      expect(i18n.t('common.apply')).toBe('Candidatar-se');
      await i18n.changeLanguage('en');
      expect(document.documentElement.lang).toBe('en');
      expect(i18n.t('common.apply')).toBe('Apply');
    } finally {
      await i18n.changeLanguage(original);
    }
  });

  it('provides a complete translation bundle for every selectable language', () => {
    const keys = leafKeys(resources.en.translation).sort();
    expect(supportedLanguages.map(({ code }) => code)).toEqual(expect.arrayContaining(['en', 'pt-BR']));
    for (const { code } of supportedLanguages) {
      expect(leafKeys(resources[code].translation).sort()).toEqual(keys);
    }
  });

  it('interpolates chart labels and falls back to English for unsupported languages', () => {
    expect(i18n.t('charts.skills.presentIn', { lng: 'en', count: 2, percentage: 50 }))
      .toBe('Present in 2 roles (50%)');
    expect(i18n.t('charts.skills.presentIn', { lng: 'pt-BR', count: 2, percentage: 50 }))
      .toBe('Presente em 2 vagas (50%)');
    expect(i18n.t('nav.opportunities', { lng: 'fr' })).toBe('Opportunities');
  });

  it('keeps locale and formatting options separate across repeated requests', () => {
    const date = '2026-09-10T00:30:00Z';
    expect(formatDate(date, 'en', { timeZone: 'UTC' })).toBe('9/10/2026');
    expect(formatDate(date, 'pt-BR', { timeZone: 'UTC' })).toBe('10/09/2026');
    expect(formatDate(date, 'pt-BR', { timeZone: 'America/Sao_Paulo' })).toBe('09/09/2026');
    expect(formatDate('invalid', 'en')).toBe('');
    expect(formatNumber(8478.5, 'pt-BR')).toBe('8.478,5');
    expect(formatNumber(8478.5, 'en')).toBe('8,478.5');
  });
});
