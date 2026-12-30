'use strict';

/*
 * mOne public runtime configuration.
 * NEVER place API keys, tokens, or secrets in this file — everything in www/
 * is visible to anyone inspecting the browser or Android APK.
 */
window.MONE_CONFIG = Object.freeze({
  appVersion: '1.0.0-phase1',
  // Leave '' when served from the same Cloudflare Worker origin.
  // For Capacitor Android builds, set this to your deployed Worker origin:
  // e.g. 'https://mone.your-domain.com'
  apiBaseUrl: '',
  // Cloud AI scan stays disabled until your Cloudflare Worker + GEMINI_API_KEY
  // secret + Turnstile bot protection are deployed and verified.
  enableCloudAi: false,
  // When /api/v1/weather is not deployed yet (e.g. pure static preview),
  // allow direct read-only fallback to Open-Meteo (non-commercial tier).
  enableWeatherDirectFallback: true,
  merahi: Object.freeze({
    lat: 26.0720443,
    lon: 84.4041343,
    name: 'Merahi',
    pin: '841240',
    email: 'merahivillage@gmail.com'
  }),
  limits: Object.freeze({
    maxImageInputBytes: 5 * 1024 * 1024, // 5 MB raw file limit
    maxImageUploadBytes: 1500 * 1024,    // 1.5 MB post-compression cap
    maxImageDimensionPx: 1024,           // resize to max 1024px (strips EXIF/GPS)
    gpsAccuracyWarnMeters: 25
  })
});
