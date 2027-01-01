import { readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { gunzipSync } from 'node:zlib';
import { Reader, type CityResponse } from 'mmdb-lib';
import Bowser from 'bowser';
import { isbot } from 'isbot';

let reader: Reader<CityResponse> | undefined;

export function loadGeography() {
  const file = new URL(import.meta.resolve('dbip-city-lite/dbip-city-lite.mmdb.gz'));
  reader ??= new Reader<CityResponse>(gunzipSync(readFileSync(file)));
}

function locate(ip: string) {
  if (!isIP(ip)) return {};
  const place = reader?.get(ip);
  return {
    country: place?.country?.iso_code,
    region: place?.subdivisions?.[0]?.names?.en,
    city: place?.city?.names?.en
  };
}

function major(version?: string) {
  return version?.match(/^\d{1,4}/)?.[0];
}

function osVersion(os?: Bowser.Parser.OSDetails) {
  if (os?.name === 'Windows') {
    // Windows 10 and 11 share the same legacy UA token. Earlier NT versions
    // need Bowser's release name (e.g. NT 6.1 is Windows 7).
    if (os.version === 'NT 10.0') return '10/11';
    if (os.versionName === 'XP' || os.versionName === 'Vista') return os.versionName;
    return major(os.versionName) ?? major(os.version);
  }
  // Architecture, Chrome OS build numbers and browser versions aren't OS releases.
  return major(os?.version);
}

// Only categorical fields leave the request handler. Never persist raw UA/IP or coordinates.
export function audience(userAgent: string, ip: string, origin: string) {
  const ua = userAgent.slice(0, 512);
  if (ua && isbot(ua)) return null;
  const parsed = ua ? Bowser.parse(ua) : undefined;
  let location = {};
  try {
    location = locate(ip);
  } catch {
    // A failed lookup must not interrupt product analytics.
  }
  return {
    ...location,
    hostname: new URL(origin).hostname,
    browser: parsed?.browser.name,
    browserVersion: major(parsed?.browser.version),
    engine: parsed?.engine.name,
    os: parsed?.os.name,
    osVersion: osVersion(parsed?.os),
    device: parsed?.platform.type
  };
}
