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

// Only categorical fields leave the request handler. Never persist raw UA/IP or coordinates.
export function audience(userAgent: string, ip: string, origin: string) {
  const ua = userAgent.slice(0, 512);
  if (ua && isbot(ua)) return null;
  const parsed = ua ? Bowser.parse(ua) : undefined;
  const major = (version?: string) => version?.match(/^\d{1,4}/)?.[0];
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
    osVersion: major(parsed?.os.version),
    device: parsed?.platform.type
  };
}
