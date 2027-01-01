import { describe, expect, it } from 'vitest';
import { audience } from '../src/audience.js';

const origin = 'https://needlepointmaker.com';
const chrome = 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

describe('OS version reporting', () => {
  it.each([
    ['Windows NT 10.0; Win64; x64', chrome, 'Windows', '10/11'],
    ['Windows NT 10.0; Win64; x64', chrome + ' Edg/131.0.0.0', 'Windows', '10/11'],
    ['Windows NT 10.0; Win64; x64; rv:133.0', 'Gecko/20100101 Firefox/133.0', 'Windows', '10/11'],
    ['Windows NT 5.1; WOW64', chrome, 'Windows', 'XP'],
    ['Windows NT 6.0; WOW64', chrome, 'Windows', 'Vista'],
    ['Windows NT 6.1; WOW64', chrome, 'Windows', '7'],
    ['Windows NT 6.3; Win64; x64', chrome, 'Windows', '8'],
    ['Windows NT; Win64; x64', chrome, 'Windows', undefined],
    ['Windows NT 9.9; Win64; x64', chrome, 'Windows', undefined],
    ['X11; CrOS x86_64 14541.0.0', chrome, 'Chrome OS', undefined],
    ['X11; Linux x86_64; rv:133.0', 'Gecko/20100101 Firefox/133.0', 'Linux', undefined],
    ['Linux; Android 14; Mobile', chrome, 'Android', '14'],
    ['Macintosh; Intel Mac OS X 10_15_7', chrome, 'macOS', '10'],
    ['iPhone; CPU iPhone OS 17_5 like Mac OS X', 'AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1', 'iOS', '17']
  ] as const)('handles %s with %s', (platform, browser, os, version) => {
    const ua = `Mozilla/5.0 (${platform}) ${browser}`;
    const result = audience(ua, '', origin);
    expect(result?.os).toBe(os);
    expect(result?.osVersion).toBe(version);
    expect(JSON.stringify(result)).not.toContain(ua);
  });
});
