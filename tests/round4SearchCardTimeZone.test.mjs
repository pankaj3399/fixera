import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const card = readFileSync(new URL('../components/search/ProjectCard.tsx', import.meta.url), 'utf8');

test('search card "Available" dates are formatted in the schedule zone, not the viewer zone', () => {
  assert.match(card, /const cardTimeZone = project\.scheduleTimeZone \|\| 'Europe\/Brussels'/);
  const formats = card.match(/firstAvailableDate\)\.toLocaleDateString\(intl, \{\s*timeZone: cardTimeZone,/g) || [];
  assert.equal(formats.length, 2);
});

test('the Brussels day of a 23:00 UTC instant is the next calendar day', () => {
  const instant = new Date('2026-11-30T23:00:00.000Z');
  const day = instant.toLocaleDateString('en-GB', { timeZone: 'Europe/Brussels', month: 'short', day: 'numeric' });
  assert.equal(day, '1 Dec');
});
