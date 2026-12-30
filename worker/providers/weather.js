import { MERAHI_COORDS } from '../../shared/constants.js';

const WEATHER_URL =
  `https://api.open-meteo.com/v1/forecast?latitude=${MERAHI_COORDS.lat}&longitude=${MERAHI_COORDS.lon}` +
  '&current=temperature_2m,relative_humidity_2m,wind_speed_10m,precipitation,weather_code' +
  '&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,weather_code' +
  '&timezone=Asia%2FKolkata&forecast_days=7';

/*
 * Proxies Open-Meteo strictly for Merahi's fixed coordinates (prevents SSRF).
 * Uses Cloudflare Cache API (20 min TTL) so village traffic shares 1 upstream fetch.
 */
export async function fetchMerahiWeather({ fetchImpl = fetch, cache = globalThis.caches?.default } = {}) {
  const cacheKey = new Request('https://cache.mone.internal/weather/merahi-v1');
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) {
      const data = await hit.json();
      return { ok: true, data, cached: true };
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetchImpl(WEATHER_URL, { signal: controller.signal });
    if (!res.ok) {
      return { ok: false, status: 502, error: 'Weather provider returned an error.' };
    }
    const raw = await res.json();
    if (!raw?.current || !raw?.daily || !Array.isArray(raw.daily.time)) {
      return { ok: false, status: 502, error: 'Unexpected weather provider response.' };
    }
    const normalized = {
      provider: 'Open-Meteo (mOne Worker cache)',
      location: 'Merahi',
      fetchedAt: new Date().toISOString(),
      current: raw.current,
      daily: raw.daily
    };
    if (cache) {
      await cache.put(
        cacheKey,
        new Response(JSON.stringify(normalized), {
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'public, max-age=1200'
          }
        })
      );
    }
    return { ok: true, data: normalized, cached: false };
  } catch {
    return { ok: false, status: 504, error: 'Weather provider unavailable.' };
  } finally {
    clearTimeout(timer);
  }
}
