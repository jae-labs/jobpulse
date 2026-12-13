import { describe, it, expect } from 'vitest';
import { formatJobDescription } from './format-description';

describe('formatJobDescription', () => {
  it('handles empty, null, or undefined input', () => {
    expect(formatJobDescription('')).toBe('');
    expect(formatJobDescription(null)).toBe('');
    expect(formatJobDescription(undefined)).toBe('');
  });

  it('cleans HTML tags and entities', () => {
    const raw = '<p>Role:</p><br/>• Senior Engineer &amp; Architect &nbsp; in Dublin';
    const formatted = formatJobDescription(raw);
    expect(formatted).toContain('& Architect');
    expect(formatted).not.toContain('&amp;');
    expect(formatted).not.toContain('&nbsp;');
    expect(formatted).not.toContain('<p>');
    expect(formatted).not.toContain('<br/>');
  });

  it('normalizes bullet points and collapses excessive newlines', () => {
    const raw = 'Key Requirements:\n\n\n- Experience with React\n* TypeScript knowledge\n• • PostgreSQL expertise\n\n\n\nDone.';
    const formatted = formatJobDescription(raw);
    expect(formatted).toContain('• Experience with React');
    expect(formatted).toContain('• TypeScript knowledge');
    expect(formatted).toContain('• PostgreSQL expertise');
    expect(formatted).not.toContain('• •');
    expect(formatted).not.toContain('\n\n\n');
  });

  it('formats dense text by inserting section headers and lists', () => {
    const raw =
      'Acme is looking for an engineer. Key Responsibilities Build reliable services. Requirements 5+ years experience; Strong skills. What We Offer Competitive compensation and perks.';
    const formatted = formatJobDescription(raw);
    expect(formatted).toContain('Key Responsibilities:\nBuild reliable services.');
    expect(formatted).toContain('Requirements:\n5+ years experience;\n• Strong skills.');
    expect(formatted).toContain('What We Offer:\nCompetitive compensation and perks.');
    expect(formatted).not.toContain('compensation:\n');
  });
});
