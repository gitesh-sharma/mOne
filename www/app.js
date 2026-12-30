'use strict';

/*
 * mOne Frontend Application Controller (hardened Phase 1).
 * Security principles enforced in this file:
 * - ZERO innerHTML / outerHTML / document.write / eval usage (XSS-safe DOM builders).
 * - ZERO client-side API keys or direct calls to Gemini API.
 * - Strict URL protocol validation before setting href.
 * - Client-side image MIME/size validation + canvas resize (strips EXIF/GPS metadata).
 * - Safe localStorage JSON parsing with try/catch.
 * - Formula-injection-safe CSV export.
 * - Click-to-load OpenStreetMap iframe with sandbox & referrerpolicy.
 */
(function initMOneApp() {
  const CFG = window.MONE_CONFIG;
  const UTILS = window.MONE_UTILS;
  const DATA = window.MONE_DATA;

  const STORAGE_KEYS = Object.freeze({
    theme: 'mone_theme',
    lang: 'mone_lang',
    textSize: 'mone_text_size',
    drafts: 'mone_crop_drafts_v1',
    expenses: 'mone_expenses_v1',
    weatherCache: 'mone_weather_cache_v1'
  });

  const I18N = Object.freeze({
    en: {
      brandSub: 'Merahi • Siwan, Bihar',
      heroTitle: 'मेरही के खेत, मौसम और गाँव — एक ही जगह',
      heroDesc: 'Verified-first village discovery, offline farming calculators, crop calendar, weather and community notices — no mandatory login.',
      secKheti: '🌾 Kheti & Useful Tools',
      secVillage: '🏡 Merahi Village Connect',
      navHome: 'Home',
      navExplore: 'Explore',
      navScan: 'Scan',
      navFarming: 'Farming',
      navProfile: 'Profile',
      langToggle: 'हिन्दी',
      settingsLangBtn: 'Switch to हिन्दी'
    },
    hi: {
      brandSub: 'मेरही • सीवान, बिहार',
      heroTitle: 'मेरही के खेत, मौसम और गाँव — एक ही जगह',
      heroDesc: 'गाँव की जानकारी, ऑफ़लाइन खेती कैलकुलेटर, फसल कैलेंडर, मौसम और सूचनाएँ — बिना अनिवार्य लॉगिन के।',
      secKheti: '🌾 खेती और उपयोगी टूल्स',
      secVillage: '🏡 मेरही गाँव कनेक्ट',
      navHome: 'होम',
      navExplore: 'खोजें',
      navScan: 'स्कैन',
      navFarming: 'खेती',
      navProfile: 'प्रोफ़ाइल',
      langToggle: 'EN',
      settingsLangBtn: 'Switch to English'
    }
  });

  let gpsPoints = [];
  let currentPreviewUrl = null;
  let currentResizedBlob = null;
  let activeWeatherAbort = null;
  let toastTimer = null;

  function $(id) {
    return document.getElementById(id);
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function clearEl(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function safeReadStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) return fallback;
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  function safeWriteStorage(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }

  function readPref(key, fallback) {
    try {
      return localStorage.getItem(key) || fallback;
    } catch {
      return fallback;
    }
  }

  function writePref(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Storage unavailable (private mode/quota).
    }
  }

  function showToast(message) {
    const box = $('toast');
    if (!box) return;
    box.textContent = message;
    box.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.classList.add('hidden'), 3200);
  }

  function makeSafeLink(label, url, className) {
    if (!UTILS.isSafeActionUrl(url)) return null;
    const a = el('a', className || 'inline-link', label);
    a.href = url;
    if (url.startsWith('http://') || url.startsWith('https://')) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
    return a;
  }

  function makeCallout(kindClass, titleText, bodyText) {
    const box = el('div', `list-item ${kindClass}`);
    box.appendChild(el('b', '', titleText));
    if (bodyText) box.appendChild(el('p', '', bodyText));
    return box;
  }

  /* ---- Theme, Language, Text Size ---- */
  function applyTheme(theme) {
    const safeTheme = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', safeTheme);
    writePref(STORAGE_KEYS.theme, safeTheme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', safeTheme === 'dark' ? '#0b1610' : '#166534');
    $('themeToggle').textContent = safeTheme === 'dark' ? '☀️' : '🌙';
    $('themeToggle').setAttribute('aria-label', safeTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
    $('settingsThemeBtn').textContent = safeTheme === 'dark' ? 'Light mode' : 'Dark mode';
  }

  function applyLanguage(lang) {
    const safeLang = lang === 'hi' ? 'hi' : 'en';
    document.documentElement.setAttribute('lang', safeLang === 'hi' ? 'hi' : 'en');
    writePref(STORAGE_KEYS.lang, safeLang);
    const dict = I18N[safeLang];
    $('brandSub').textContent = dict.brandSub;
    $('heroTitle').textContent = dict.heroTitle;
    $('heroDesc').textContent = dict.heroDesc;
    $('secKheti').textContent = dict.secKheti;
    $('secVillage').textContent = dict.secVillage;
    $('langToggle').textContent = dict.langToggle;
    $('settingsLangBtn').textContent = dict.settingsLangBtn;
    document.querySelectorAll('[data-i18n]').forEach((node) => {
      const key = node.getAttribute('data-i18n');
      if (dict[key]) node.textContent = dict[key];
    });
    renderHomeStats(safeLang);
  }

  function applyTextSize(size) {
    const safeSize = size === 'large' ? 'large' : 'normal';
    document.documentElement.setAttribute('data-text-size', safeSize);
    writePref(STORAGE_KEYS.textSize, safeSize);
    $('textSizeBtn').textContent = safeSize === 'large' ? 'Normal text' : 'Large text';
  }

  /* ---- Navigation ---- */
  function showPage(pageId) {
    const target = $(pageId);
    if (!target || !target.classList.contains('page')) return;

    document.querySelectorAll('.page').forEach((page) => page.classList.remove('active'));
    target.classList.add('active');

    document.querySelectorAll('.nav button[data-nav]').forEach((btn) => {
      const isMatch = btn.getAttribute('data-nav') === pageId;
      btn.classList.toggle('active', isMatch);
      if (isMatch) {
        btn.setAttribute('aria-current', 'page');
      } else {
        btn.removeAttribute('aria-current');
      }
    });

    window.scrollTo({ top: 0, behavior: 'auto' });
    if (pageId === 'weather') loadWeather();
    if (pageId === 'explore') renderPlaces($('placesFilter').value);
    if (pageId === 'calendar') renderCalendar();
    if (pageId === 'farming') renderDrafts();
    if (pageId === 'tools') renderExpenses();
  }

  /* ---- Offline Banner ---- */
  function updateNetworkBanner() {
    const banner = $('offlineBanner');
    if (!banner) return;
    banner.classList.toggle('hidden', navigator.onLine !== false);
  }

  /* ---- Home ---- */
  function renderHomeStats(lang) {
    const box = $('homeStats');
    clearEl(box);
    DATA.villageStats.forEach((item) => {
      const stat = el('div', 'stat');
      stat.appendChild(el('b', '', item.value));
      stat.appendChild(el('span', '', lang === 'hi' ? item.labelHi : item.labelEn));
      box.appendChild(stat);
    });
  }

  function runGlobalSearch(rawQuery) {
    const container = $('globalSearchResults');
    clearEl(container);
    const q = String(rawQuery || '').trim().toLowerCase();
    if (!q) return;

    const hits = [];
    DATA.places.forEach((p) => {
      if (`${p.name} ${p.category} ${p.description}`.toLowerCase().includes(q)) {
        hits.push({ badge: 'Place (Draft)', title: p.name, desc: p.description, nav: 'explore' });
      }
    });
    DATA.plants.forEach((p) => {
      if (`${p.commonEn} ${p.scientific} ${p.notes}`.toLowerCase().includes(q)) {
        hits.push({ badge: 'Plant Library', title: p.commonEn, desc: p.scientific, nav: 'scan' });
      }
    });
    DATA.notices.forEach((n) => {
      if (`${n.title} ${n.description}`.toLowerCase().includes(q)) {
        hits.push({ badge: 'Notice / Scheme', title: n.title, desc: n.description, nav: 'notices' });
      }
    });
    const toolsIndex = [
      { title: 'GPS Field Area', desc: 'Measure field boundary locally', nav: 'tools' },
      { title: 'Land Area Converter', desc: 'Acre, hectare, sq.m, configurable Bigha/Katha', nav: 'tools' },
      { title: 'Fertilizer Calculator', desc: 'Soil-test based quantity estimate', nav: 'tools' },
      { title: 'Water Volume Calculator', desc: 'Irrigation litres & cubic metres', nav: 'tools' },
      { title: 'Seed Rate Calculator', desc: 'Seed quantity range', nav: 'tools' },
      { title: 'Farm Expense Notes', desc: 'Local tracker with safe CSV export', nav: 'tools' },
      { title: 'Crop Calendar', desc: 'Paddy, wheat and vegetable stages', nav: 'calendar' },
      { title: 'Weather', desc: 'Merahi 7-day forecast', nav: 'weather' }
    ];
    toolsIndex.forEach((t) => {
      if (`${t.title} ${t.desc}`.toLowerCase().includes(q)) {
        hits.push({ badge: 'Tool', title: t.title, desc: t.desc, nav: t.nav });
      }
    });

    if (hits.length === 0) {
      container.appendChild(makeCallout('callout-info', 'No matching items found', 'Try searching "school", "wheat", "fertilizer", "weather", or "PM-KISAN".'));
      return;
    }
    hits.slice(0, 8).forEach((hit) => {
      const btn = el('button', 'list-item card-btn');
      btn.type = 'button';
      btn.appendChild(el('span', 'pill', hit.badge));
      btn.appendChild(el('h4', '', hit.title));
      btn.appendChild(el('p', '', hit.desc));
      btn.addEventListener('click', () => showPage(hit.nav));
      container.appendChild(btn);
    });
  }

  /* ---- Explore Places ---- */
  function renderPlaces(filterText) {
    const container = $('placesList');
    clearEl(container);
    const q = String(filterText || '').trim().toLowerCase();
    const filtered = DATA.places.filter((p) => (
      !q || `${p.name} ${p.category} ${p.description}`.toLowerCase().includes(q)
    ));

    if (filtered.length === 0) {
      container.appendChild(makeCallout('callout-info', 'No matching places', 'Clear the filter to see all village directory entries.'));
      return;
    }

    filtered.forEach((place) => {
      const card = el('div', 'list-item');
      card.appendChild(el('span', 'pill', place.category));
      card.appendChild(el('span', 'pill pill-warn', 'Draft — unverified pin'));
      card.appendChild(el('h4', '', `${place.icon} ${place.name}`));
      card.appendChild(el('p', '', place.description));
      card.appendChild(el('p', 'small-note', `Source: ${place.source} • Status: ${place.lastVerified}`));
      const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${place.name} Merahi Hasanpura Siwan Bihar`)}`;
      const link = makeSafeLink('Search on Google Maps (external) ↗', mapUrl, 'secondary inline-link');
      if (link) card.appendChild(link);
      container.appendChild(card);
    });
  }

  /* ---- Plant Library & Scanner ---- */
  function renderPlantLibrary(filterText) {
    const container = $('plantLibraryList');
    clearEl(container);
    const q = String(filterText || '').trim().toLowerCase();
    const items = DATA.plants.filter((p) => (
      !q || `${p.commonEn} ${p.scientific} ${p.family} ${p.season} ${p.notes}`.toLowerCase().includes(q)
    ));

    if (items.length === 0) {
      container.appendChild(makeCallout('callout-info', 'No plant found', 'Try paddy, wheat, neem, tulsi, or mustard.'));
      return;
    }

    items.forEach((plant) => {
      const card = el('div', 'list-item');
      card.appendChild(el('span', 'pill', plant.season));
      card.appendChild(el('span', 'pill pill-warn', 'Draft notes'));
      card.appendChild(el('h4', '', `${plant.commonEn}`));
      card.appendChild(el('p', '', `${plant.scientific} • Family: ${plant.family}`));
      card.appendChild(el('p', '', plant.notes));
      card.appendChild(el('p', '', `Care: ${plant.care}`));
      card.appendChild(el('p', 'small-note', `Safety: ${plant.safety}`));
      card.appendChild(el('p', 'small-note', `Source: ${plant.source}`));
      container.appendChild(card);
    });
  }

  function revokePreviewUrl() {
    if (currentPreviewUrl) {
      URL.revokeObjectURL(currentPreviewUrl);
      currentPreviewUrl = null;
    }
  }

  function resetPhotoSelection() {
    revokePreviewUrl();
    currentResizedBlob = null;
    $('cropFile').value = '';
    const img = $('cropPreview');
    img.removeAttribute('src');
    img.classList.add('hidden');
    $('clearPhotoBtn').classList.add('hidden');
  }

  /*
   * Resizes the photo on a <canvas> and re-encodes as JPEG.
   * Benefits:
   * 1) Strips EXIF/GPS metadata automatically (privacy protection).
   * 2) Cuts upload size dramatically on weak rural mobile networks.
   */
  function resizeAndStripExif(file, maxDimension) {
    return new Promise((resolve, reject) => {
      const tempUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(tempUrl);
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          const ratio = Math.min(maxDimension / width, maxDimension / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable on this device.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              reject(new Error('Could not process image.'));
              return;
            }
            resolve(blob);
          },
          'image/jpeg',
          0.82
        );
      };
      img.onerror = () => {
        URL.revokeObjectURL(tempUrl);
        reject(new Error('Selected file could not be decoded as a valid image.'));
      };
      img.src = tempUrl;
    });
  }

  async function handlePhotoSelected(event) {
    const out = $('scanResult');
    clearEl(out);
    const file = event.target.files && event.target.files[0];
    if (!file) {
      resetPhotoSelection();
      return;
    }

    const check = UTILS.isValidImageFile(file, CFG.limits.maxImageInputBytes);
    if (!check.ok) {
      resetPhotoSelection();
      out.appendChild(makeCallout('callout-danger', 'Invalid image', check.reason));
      return;
    }

    try {
      const cleanedBlob = await resizeAndStripExif(file, CFG.limits.maxImageDimensionPx);
      if (cleanedBlob.size > CFG.limits.maxImageUploadBytes) {
        resetPhotoSelection();
        out.appendChild(makeCallout('callout-warning', 'Image too large after compression', 'Please take a closer photo of a single leaf.'));
        return;
      }
      revokePreviewUrl();
      currentResizedBlob = cleanedBlob;
      currentPreviewUrl = URL.createObjectURL(cleanedBlob);
      const preview = $('cropPreview');
      preview.src = currentPreviewUrl;
      preview.classList.remove('hidden');
      $('clearPhotoBtn').classList.remove('hidden');
      const kb = Math.round(cleanedBlob.size / 1024);
      out.appendChild(makeCallout('callout-ok', 'Photo ready (EXIF/GPS stripped)', `Compressed size: ~${kb} KB JPEG. Use the offline Plant Library below or enable the Cloudflare Worker to run Cloud AI.`));
    } catch (err) {
      resetPhotoSelection();
      out.appendChild(makeCallout('callout-danger', 'Photo error', err && err.message ? err.message : 'Unable to read image.'));
    }
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        const idx = result.indexOf(',');
        resolve(idx >= 0 ? result.slice(idx + 1) : '');
      };
      reader.onerror = () => reject(new Error('Failed to encode photo.'));
      reader.readAsDataURL(blob);
    });
  }

  async function handleCloudScan() {
    const out = $('scanResult');
    clearEl(out);

    if (!currentResizedBlob) {
      out.appendChild(makeCallout('callout-warning', 'Photo required', 'Please select or capture a clear JPEG, PNG, or WebP leaf photo first.'));
      return;
    }
    if (!$('scanConsent').checked) {
      out.appendChild(makeCallout('callout-warning', 'Consent required', 'Please tick the consent checkbox before sending your photo for Cloud AI analysis.'));
      return;
    }
    if (!CFG.enableCloudAi) {
      out.appendChild(makeCallout(
        'callout-info',
        'Cloud AI backend is not connected yet',
        'To keep your API key safe, direct browser Gemini calls were removed. Deploy the included Cloudflare Worker + GEMINI_API_KEY secret (see docs/CLOUDFLARE_SETUP_GUIDE.md), then set enableCloudAi: true in www/config.js.'
      ));
      return;
    }
    if (!navigator.onLine) {
      out.appendChild(makeCallout('callout-warning', 'You are offline', 'Cloud AI scan needs internet. Use the offline Curated Plant Library below.'));
      return;
    }

    const scanBtn = $('scanBtn');
    scanBtn.disabled = true;
    out.appendChild(makeCallout('callout-info', 'Analyzing securely…', 'Sending resized photo (EXIF stripped) to mOne Cloudflare Worker.'));

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const imageBase64 = await blobToBase64(currentResizedBlob);
      const endpoint = `${CFG.apiBaseUrl}/api/v1/scans`;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          consentAccepted: true,
          mimeType: 'image/jpeg',
          imageBase64
        })
      });
      const payload = await response.json().catch(() => ({}));
      clearEl(out);
      if (!response.ok) {
        out.appendChild(makeCallout('callout-danger', 'Scan unavailable', payload.error || `Request failed (${response.status}).`));
        return;
      }

      const resultCard = el('div', 'list-item callout-ok');
      resultCard.appendChild(el('span', 'pill', payload.issue_type || 'estimate'));
      resultCard.appendChild(el('span', 'pill pill-warn', 'Model estimate — verify locally'));
      resultCard.appendChild(el('h4', '', payload.crop || 'Plant observation'));
      resultCard.appendChild(el('p', '', `Possible issue: ${payload.likely_issue || 'Uncertain'}`));
      resultCard.appendChild(el('p', '', `Confidence: ${payload.confidence || 'Not stated'} (estimate, not a guarantee)`));
      resultCard.appendChild(el('p', '', `Visual evidence: ${payload.visual_evidence || '—'}`));
      resultCard.appendChild(el('p', '', `Next steps: ${payload.immediate_actions || '—'}`));
      resultCard.appendChild(el('p', '', `Prevention: ${payload.prevention || '—'}`));
      resultCard.appendChild(el('p', 'small-note', payload.safety_warning || 'Confirm with a local KVK or agriculture officer before any chemical treatment.'));
      out.appendChild(resultCard);
    } catch (err) {
      clearEl(out);
      const msg = err && err.name === 'AbortError'
        ? 'Request timed out on slow connection. Please retry.'
        : 'Could not reach the scan service. Try the offline Plant Library below.';
      out.appendChild(makeCallout('callout-danger', 'Scan failed', msg));
    } finally {
      clearTimeout(timer);
      scanBtn.disabled = false;
    }
  }

  /* ---- Weather ---- */
  function renderWeatherData(data, sourceLabel, fetchedAtIso) {
    const nowBox = $('weatherNow');
    const forecastBox = $('forecast');
    const alertBox = $('weatherAlert');
    const meta = $('weatherMeta');
    clearEl(nowBox);
    clearEl(forecastBox);
    clearEl(alertBox);

    const c = data && data.current;
    const d = data && data.daily;
    if (!c || !d || !Array.isArray(d.time)) {
      nowBox.appendChild(makeCallout('callout-danger', 'Invalid weather data', 'Received unexpected format from weather provider.'));
      return;
    }

    const metrics = [
      { value: `${Math.round(Number(c.temperature_2m))}°C`, label: 'Temperature' },
      { value: `${Math.round(Number(c.relative_humidity_2m))}%`, label: 'Humidity' },
      { value: `${Math.round(Number(c.wind_speed_10m))} km/h`, label: 'Wind' },
      { value: `${Number(c.precipitation || 0).toFixed(1)} mm`, label: 'Rain now' }
    ];
    metrics.forEach((m) => {
      const card = el('div', 'metric');
      card.appendChild(el('b', '', m.value));
      card.appendChild(el('span', '', m.label));
      nowBox.appendChild(card);
    });

    const maxDays = Math.min(d.time.length, 7);
    for (let i = 0; i < maxDays; i += 1) {
      const dayCard = el('div', 'day');
      const dayDate = new Date(`${d.time[i]}T00:00:00+05:30`);
      const dayLabel = Number.isNaN(dayDate.getTime())
        ? String(d.time[i])
        : dayDate.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'Asia/Kolkata' });
      dayCard.appendChild(el('small', '', dayLabel));
      dayCard.appendChild(el('b', '', `${Math.round(Number(d.temperature_2m_max[i]))}°`));
      dayCard.appendChild(el('small', '', `${Math.round(Number(d.temperature_2m_min[i]))}°`));
      dayCard.appendChild(el('small', '', `Rain ${Math.round(Number(d.precipitation_probability_max[i]))}%`));
      dayCard.appendChild(el('small', '', `${Number(d.precipitation_sum[i] || 0).toFixed(1)} mm`));
      forecastBox.appendChild(dayCard);
    }

    const probs = d.precipitation_probability_max.slice(0, 3).map(Number).filter(Number.isFinite);
    const maxRain = probs.length ? Math.max(...probs) : 0;
    if (maxRain >= 70) {
      alertBox.appendChild(makeCallout('callout-warning', '🌧️ Rain planning note', `Up to ${Math.round(maxRain)}% rain probability in the next 3 days. Check field drainage and spray/harvest timing.`));
    } else {
      alertBox.appendChild(makeCallout('callout-ok', '🌱 Forecast note', 'No high rain-probability alert in the next 3 forecast days. Forecast is informational only.'));
    }

    const stamp = fetchedAtIso ? new Date(fetchedAtIso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : 'just now';
    meta.textContent = `Merahi (26.07°N, 84.40°E) • ${sourceLabel} • Updated: ${stamp}`;
  }

  async function loadWeather() {
    const nowBox = $('weatherNow');
    const forecastBox = $('forecast');
    const alertBox = $('weatherAlert');
    const meta = $('weatherMeta');

    if (activeWeatherAbort) activeWeatherAbort.abort();
    activeWeatherAbort = new AbortController();
    const timer = setTimeout(() => activeWeatherAbort.abort(), 12000);

    clearEl(nowBox);
    clearEl(forecastBox);
    clearEl(alertBox);
    nowBox.appendChild(makeCallout('callout-info', 'Loading weather…', 'Fetching forecast for Merahi.'));

    try {
      let json = null;
      let sourceLabel = 'mOne Worker cache';
      const proxyUrl = `${CFG.apiBaseUrl}/api/v1/weather`;

      try {
        const res = await fetch(proxyUrl, { signal: activeWeatherAbort.signal });
        const ct = res.headers.get('content-type') || '';
        if (res.ok && ct.includes('application/json')) {
          json = await res.json();
          sourceLabel = json.provider || 'mOne Worker cache';
        }
      } catch {
        // Worker proxy absent during pure static preview; fallback handled below.
      }

      if (!json && CFG.enableWeatherDirectFallback) {
        const directUrl = `https://api.open-meteo.com/v1/forecast?latitude=${CFG.merahi.lat}&longitude=${CFG.merahi.lon}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,precipitation,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,weather_code&timezone=Asia%2FKolkata&forecast_days=7`;
        const res = await fetch(directUrl, { signal: activeWeatherAbort.signal });
        if (!res.ok) throw new Error(`Weather API status ${res.status}`);
        json = await res.json();
        sourceLabel = 'Open-Meteo (direct fallback)';
      }

      if (!json) throw new Error('Weather service unavailable.');
      const nowIso = json.fetchedAt || new Date().toISOString();
      safeWriteStorage(STORAGE_KEYS.weatherCache, { data: json, sourceLabel, fetchedAt: nowIso });
      renderWeatherData(json, sourceLabel, nowIso);
    } catch {
      const cached = safeReadStorage(STORAGE_KEYS.weatherCache, null);
      if (cached && cached.data) {
        renderWeatherData(cached.data, `${cached.sourceLabel} (CACHED / OFFLINE)`, cached.fetchedAt);
      } else {
        clearEl(nowBox);
        nowBox.appendChild(makeCallout('callout-danger', 'Weather unavailable offline', 'Connect to the internet once to load and cache the latest forecast.'));
        meta.textContent = 'Merahi • Offline / unavailable';
      }
    } finally {
      clearTimeout(timer);
    }
  }

  /* ---- GPS & Calculators ---- */
  function renderGps() {
    const ptsBox = $('gpsPoints');
    const areaBox = $('fieldArea');
    clearEl(ptsBox);
    clearEl(areaBox);

    gpsPoints.forEach((pt, idx) => {
      const item = el('div', 'list-item');
      item.appendChild(el('b', '', `Point ${idx + 1}`));
      item.appendChild(el('p', '', `${pt.lat.toFixed(6)}, ${pt.lon.toFixed(6)} (±${Math.round(pt.acc)} m)`));
      ptsBox.appendChild(item);
    });

    if (gpsPoints.length >= 3) {
      const m2 = UTILS.polygonAreaSqMeters(gpsPoints.map((p) => [p.lat, p.lon]));
      areaBox.appendChild(makeCallout(
        'callout-ok',
        'Estimated field area (not a legal survey)',
        `${m2.toFixed(1)} m² • ${(m2 / 10000).toFixed(4)} hectare • ${(m2 / 4046.8564224).toFixed(3)} acre`
      ));
    } else {
      areaBox.appendChild(makeCallout('callout-info', 'Need more points', `Add at least ${3 - gpsPoints.length} more corner point(s).`));
    }
  }

  function handleAddGpsPoint() {
    const status = $('gpsStatus');
    if (!navigator.geolocation) {
      status.textContent = 'GPS is not available on this device/browser.';
      return;
    }
    status.textContent = 'Requesting current GPS fix…';
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const acc = Number(pos.coords.accuracy) || 0;
        gpsPoints.push({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          acc
        });
        status.textContent = acc > CFG.limits.gpsAccuracyWarnMeters
          ? `Added point with weak accuracy (±${Math.round(acc)} m). Move outdoors for better accuracy.`
          : `Added point with accuracy ±${Math.round(acc)} m.`;
        renderGps();
      },
      (err) => {
        status.textContent = `Location permission/error: ${err && err.message ? err.message : 'denied'}.`;
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  }

  function handleAreaConvert(event) {
    event.preventDefault();
    const out = $('convResult');
    clearEl(out);
    const res = UTILS.convertLandArea(
      $('convValue').value,
      $('convUnit').value,
      $('localBighaSqm').value,
      $('localKathaPerBigha').value
    );
    if (!res.ok) {
      out.appendChild(makeCallout('callout-warning', 'Check input', res.error));
      return;
    }
    const card = el('div', 'list-item callout-ok');
    card.appendChild(el('b', '', res.usesLocalFactor ? 'Converted area (uses your local factor)' : 'Converted area (exact standard units)'));
    card.appendChild(el('p', '', `${res.sqm.toFixed(2)} sq.m • ${res.sqft.toFixed(1)} sq.ft`));
    card.appendChild(el('p', '', `${res.acre.toFixed(4)} acre • ${res.hectare.toFixed(4)} hectare`));
    if (res.bigha !== null) {
      const kathaText = res.katha !== null ? ` • ${res.katha.toFixed(3)} katha` : '';
      card.appendChild(el('p', '', `${res.bigha.toFixed(4)} bigha${kathaText} (verify against local revenue record)`));
    }
    out.appendChild(card);
  }

  function handleFertilizerCalc(event) {
    event.preventDefault();
    const out = $('fertResult');
    clearEl(out);
    const res = UTILS.calculateFertilizer($('areaHa').value, $('rateKg').value);
    if (!res.ok) {
      out.appendChild(makeCallout('callout-warning', 'Check input', res.error));
      return;
    }
    const src = $('fertSource').value.trim() || 'User-entered rate (verify with Soil Health Card / KVK)';
    out.appendChild(makeCallout(
      'callout-ok',
      `Estimated total: ${res.totalKg.toFixed(2)} kg`,
      `Formula: ${res.areaHa} ha × ${res.rateKgPerHa} kg/ha. Source: ${src}`
    ));
  }

  function handleSeedCalc(event) {
    event.preventDefault();
    const out = $('seedResult');
    clearEl(out);
    const res = UTILS.calculateSeedRate($('seedAreaHa').value, $('seedMinKg').value, $('seedMaxKg').value);
    if (!res.ok) {
      out.appendChild(makeCallout('callout-warning', 'Check input', res.error));
      return;
    }
    const rangeText = res.minKg === res.maxKg
      ? `${res.minKg.toFixed(2)} kg`
      : `${res.minKg.toFixed(2)} – ${res.maxKg.toFixed(2)} kg`;
    out.appendChild(makeCallout('callout-ok', `Estimated seed required: ${rangeText}`, 'Verify variety-specific seed rate with local KVK/agriculture department.'));
  }

  function handleWaterCalc(event) {
    event.preventDefault();
    const out = $('waterResult');
    clearEl(out);
    const res = UTILS.calculateWaterVolume($('waterArea').value, $('waterMm').value);
    if (!res.ok) {
      out.appendChild(makeCallout('callout-warning', 'Check input', res.error));
      return;
    }
    out.appendChild(makeCallout(
      'callout-ok',
      `${Math.round(res.liters).toLocaleString('en-IN')} litres (${res.cubicMeters.toFixed(1)} m³)`,
      `Formula: ${res.areaHa} ha × ${res.depthMm} mm × 10,000. Ideal flat-field estimate only.`
    ));
  }

  /* ---- Local Crop Drafts ---- */
  function renderDrafts() {
    const box = $('draftList');
    clearEl(box);
    const drafts = safeReadStorage(STORAGE_KEYS.drafts, []);
    if (!Array.isArray(drafts) || drafts.length === 0) {
      box.appendChild(makeCallout('callout-info', 'No local crop drafts yet', 'Use the form above to save a crop plan draft on this device.'));
      return;
    }
    drafts.forEach((draft, idx) => {
      const item = el('div', 'list-item');
      item.appendChild(el('span', 'pill', draft.season || 'Season'));
      item.appendChild(el('span', 'pill pill-accent', 'Local draft'));
      item.appendChild(el('h4', '', `${draft.fieldName} — ${draft.crop}`));
      const areaLabel = draft.area ? `${draft.area} ${draft.unit}` : 'Area not entered';
      const dateLabel = draft.sowingDate || 'No sowing date set';
      item.appendChild(el('p', '', `${areaLabel} • Sowing: ${dateLabel}`));
      if (draft.notes) item.appendChild(el('p', '', draft.notes));
      const delBtn = el('button', 'danger-btn mt-sm', 'Delete draft');
      delBtn.type = 'button';
      delBtn.addEventListener('click', () => {
        const next = drafts.filter((_, i) => i !== idx);
        safeWriteStorage(STORAGE_KEYS.drafts, next);
        renderDrafts();
        showToast('Draft deleted.');
      });
      item.appendChild(delBtn);
      box.appendChild(item);
    });
  }

  function handleDraftSave(event) {
    event.preventDefault();
    const fieldName = $('draftFieldName').value.trim();
    if (!fieldName) {
      showToast('Enter a field name.');
      return;
    }
    const rawArea = $('draftArea').value;
    const areaVal = rawArea ? UTILS.parsePositiveFinite(rawArea, 10000) : null;
    if (rawArea && areaVal === null) {
      showToast('Enter a valid positive field area.');
      return;
    }
    const drafts = safeReadStorage(STORAGE_KEYS.drafts, []);
    const next = Array.isArray(drafts) ? drafts.slice(0, 49) : [];
    next.unshift({
      id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
      fieldName: fieldName.slice(0, 60),
      crop: $('draftCrop').value,
      season: $('draftSeason').value,
      sowingDate: $('draftSowingDate').value,
      area: areaVal,
      unit: $('draftUnit').value,
      notes: $('draftNotes').value.trim().slice(0, 160),
      createdAt: new Date().toISOString()
    });
    safeWriteStorage(STORAGE_KEYS.drafts, next);
    $('draftForm').reset();
    renderDrafts();
    showToast('Crop plan draft saved locally.');
  }

  /* ---- Local Farm Expenses ---- */
  function renderExpenses() {
    const box = $('expenseSummary');
    clearEl(box);
    const expenses = safeReadStorage(STORAGE_KEYS.expenses, []);
    if (!Array.isArray(expenses) || expenses.length === 0) {
      box.appendChild(makeCallout('callout-info', 'No expenses recorded yet', 'Add seeds, irrigation, labour or diesel costs above.'));
      return;
    }
    let total = 0;
    expenses.forEach((exp) => {
      const amt = Number(exp.qty) * Number(exp.rate);
      if (Number.isFinite(amt)) total += amt;
    });
    box.appendChild(makeCallout('callout-ok', `Total recorded: ₹${total.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`, `${expenses.length} item(s) saved locally on this device.`));

    expenses.forEach((exp, idx) => {
      const row = el('div', 'list-item');
      const amt = Number(exp.qty) * Number(exp.rate);
      row.appendChild(el('b', '', `${exp.name} — ₹${Number.isFinite(amt) ? amt.toFixed(2) : '0.00'}`));
      row.appendChild(el('p', '', `${exp.date || 'No date'} • Qty ${exp.qty} × ₹${exp.rate}${exp.notes ? ` • ${exp.notes}` : ''}`));
      const del = el('button', 'secondary mt-sm', 'Remove');
      del.type = 'button';
      del.addEventListener('click', () => {
        safeWriteStorage(STORAGE_KEYS.expenses, expenses.filter((_, i) => i !== idx));
        renderExpenses();
      });
      row.appendChild(del);
      box.appendChild(row);
    });
  }

  function handleExpenseAdd(event) {
    event.preventDefault();
    const name = $('expName').value.trim();
    const qty = UTILS.parsePositiveFinite($('expQty').value, 100000);
    const rate = UTILS.parseNonNegativeFinite($('expRate').value, 10000000);
    if (!name || qty === null || rate === null) {
      showToast('Enter a valid item name, positive quantity, and non-negative rate.');
      return;
    }
    const expenses = safeReadStorage(STORAGE_KEYS.expenses, []);
    const next = Array.isArray(expenses) ? expenses.slice(0, 199) : [];
    next.unshift({
      name: name.slice(0, 60),
      date: $('expDate').value || new Date().toISOString().slice(0, 10),
      qty,
      rate,
      notes: $('expNotes').value.trim().slice(0, 100)
    });
    safeWriteStorage(STORAGE_KEYS.expenses, next);
    $('expenseForm').reset();
    renderExpenses();
    showToast('Expense added locally.');
  }

  function downloadFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function handleExportExpensesCsv() {
    const expenses = safeReadStorage(STORAGE_KEYS.expenses, []);
    if (!Array.isArray(expenses) || expenses.length === 0) {
      showToast('No expenses to export.');
      return;
    }
    const csv = UTILS.buildExpensesCsv(expenses);
    downloadFile('mone-farm-expenses.csv', csv, 'text/csv;charset=utf-8');
    showToast('Expenses exported safely (CSV).');
  }

  /* ---- Crop Calendar ---- */
  function renderCrop(cropKey) {
    const body = $('calendarBody');
    clearEl(body);
    const list = el('div', 'list');
    const steps = DATA.crops[cropKey] || [];
    steps.forEach((step, idx) => {
      const card = el('div', 'list-item');
      card.appendChild(el('span', 'pill', `Step ${idx + 1}`));
      card.appendChild(el('h4', '', step[0]));
      card.appendChild(el('p', '', step[1]));
      card.appendChild(el('p', 'small-note', `Timing: ${step[2]}`));
      list.appendChild(card);
    });
    body.appendChild(list);
    body.appendChild(el('p', 'small-note mt-sm', 'Offline planning aid (draft). Actual dates and inputs should follow local crop variety, soil test and current KVK advisories.'));
  }

  function renderCalendar() {
    const tabs = $('cropTabs');
    clearEl(tabs);
    const keys = Object.keys(DATA.crops);
    keys.forEach((cropKey, idx) => {
      const btn = el('button', idx === 0 ? 'active' : '', cropKey);
      btn.type = 'button';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', idx === 0 ? 'true' : 'false');
      btn.addEventListener('click', () => {
        tabs.querySelectorAll('button').forEach((b) => {
          b.classList.remove('active');
          b.setAttribute('aria-selected', 'false');
        });
        btn.classList.add('active');
        btn.setAttribute('aria-selected', 'true');
        renderCrop(cropKey);
      });
      tabs.appendChild(btn);
    });
    if (keys.length) renderCrop(keys[0]);
  }

  /* ---- Static Lists ---- */
  function renderNotices() {
    const box = $('noticeList');
    clearEl(box);
    DATA.notices.forEach((n) => {
      const card = el('div', 'list-item');
      card.appendChild(el('h4', '', `${n.icon} ${n.title}`));
      card.appendChild(el('p', '', n.description));
      const link = makeSafeLink('Open official portal ↗', n.url, 'secondary inline-link');
      if (link) card.appendChild(link);
      box.appendChild(card);
    });
  }

  function renderMarket() {
    const box = $('marketList');
    clearEl(box);
    DATA.marketResources.forEach((m) => {
      const card = el('div', 'list-item');
      card.appendChild(el('h4', '', m.title));
      card.appendChild(el('p', '', m.description));
      const link = makeSafeLink(`Open ${m.title} ↗`, m.url, 'secondary inline-link');
      if (link) card.appendChild(link);
      box.appendChild(card);
    });
  }

  function renderBroadcasts() {
    const box = $('broadcastList');
    clearEl(box);
    DATA.broadcasts.forEach((b) => {
      const cls = b.level === 'HIGH' ? 'callout-danger' : b.level === 'WARNING' ? 'callout-warning' : 'callout-ok';
      const card = el('div', `list-item ${cls}`);
      card.appendChild(el('span', 'pill', b.level));
      card.appendChild(el('h4', '', b.title));
      card.appendChild(el('p', '', b.description));
      if (b.url) {
        const link = makeSafeLink('Call 112 (Emergency)', b.url, 'danger-btn inline-link');
        if (link) card.appendChild(link);
      }
      box.appendChild(card);
    });
  }

  function renderSocial() {
    const box = $('socialList');
    clearEl(box);
    DATA.socialChannels.forEach((s) => {
      const card = el('div', 'list-item');
      card.appendChild(el('span', s.verified ? 'pill' : 'pill pill-warn', s.verified ? 'External site' : 'Link pending'));
      card.appendChild(el('h4', '', `${s.icon} ${s.title}`));
      card.appendChild(el('p', '', s.description));
      if (s.verified && s.url) {
        const link = makeSafeLink(`Open ${s.title} ↗`, s.url, 'secondary inline-link');
        if (link) card.appendChild(link);
      }
      box.appendChild(card);
    });
  }

  function renderAbout() {
    const box = $('aboutFacts');
    clearEl(box);
    DATA.aboutFacts.forEach((f) => {
      const card = el('div', 'list-item');
      card.appendChild(el('b', '', f.label));
      card.appendChild(el('p', '', f.value));
      box.appendChild(card);
    });
  }

  /* ---- Click-to-Load Map ---- */
  function loadInteractiveMap() {
    const box = $('mapContainer');
    clearEl(box);
    if (!navigator.onLine) {
      box.appendChild(makeCallout('callout-warning', 'Offline', 'Connect to the internet to load OpenStreetMap.'));
      return;
    }
    const iframe = document.createElement('iframe');
    iframe.title = 'Interactive map of Merahi Village';
    iframe.loading = 'lazy';
    iframe.referrerPolicy = 'no-referrer';
    iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups');
    iframe.src = 'https://www.openstreetmap.org/export/embed.html?bbox=84.398%2C26.067%2C84.410%2C26.077&layer=mapnik&marker=26.0720443%2C84.4041343';
    box.appendChild(iframe);
    box.appendChild(el('p', 'small-note', 'Map tiles © OpenStreetMap contributors. Approximate village center pin.'));
  }

  /* ---- Profile Data Export / Delete ---- */
  function exportLocalDataJson() {
    const payload = {
      exportedAt: new Date().toISOString(),
      appVersion: CFG.appVersion,
      preferences: {
        lang: readPref(STORAGE_KEYS.lang, 'en'),
        theme: readPref(STORAGE_KEYS.theme, 'light'),
        textSize: readPref(STORAGE_KEYS.textSize, 'normal')
      },
      cropDrafts: safeReadStorage(STORAGE_KEYS.drafts, []),
      expenses: safeReadStorage(STORAGE_KEYS.expenses, [])
    };
    downloadFile('mone-local-backup.json', JSON.stringify(payload, null, 2), 'application/json');
    showToast('Local data exported as JSON.');
  }

  function wipeLocalData() {
    try {
      Object.values(STORAGE_KEYS).forEach((k) => localStorage.removeItem(k));
    } catch {
      // ignore
    }
    gpsPoints = [];
    renderGps();
    renderDrafts();
    renderExpenses();
    applyTheme('light');
    applyLanguage('en');
    applyTextSize('normal');
    $('confirmDeleteBox').classList.add('hidden');
    showToast('All local mOne data deleted from this device.');
  }

  /* ---- Notifications ---- */
  async function handleNotifyPermission() {
    if (!('Notification' in window)) {
      showToast('Notifications are not supported in this browser/WebView.');
      return;
    }
    const permission = await Notification.requestPermission();
    showToast(permission === 'granted' ? 'Notification permission granted.' : 'Notification permission not granted.');
  }

  /* ---- Wire Events ---- */
  function bindEvents() {
    document.querySelectorAll('[data-nav]').forEach((node) => {
      node.addEventListener('click', () => showPage(node.getAttribute('data-nav')));
    });

    $('langToggle').addEventListener('click', () => {
      const next = document.documentElement.getAttribute('lang') === 'hi' ? 'en' : 'hi';
      applyLanguage(next);
    });
    $('settingsLangBtn').addEventListener('click', () => {
      const next = document.documentElement.getAttribute('lang') === 'hi' ? 'en' : 'hi';
      applyLanguage(next);
    });
    $('themeToggle').addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      applyTheme(next);
    });
    $('settingsThemeBtn').addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      applyTheme(next);
    });
    $('textSizeBtn').addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-text-size') === 'large' ? 'normal' : 'large';
      applyTextSize(next);
    });

    $('globalSearchForm').addEventListener('submit', (e) => {
      e.preventDefault();
      runGlobalSearch($('globalSearchInput').value);
    });
    $('globalSearchInput').addEventListener('input', (e) => runGlobalSearch(e.target.value));
    $('placesFilter').addEventListener('input', (e) => renderPlaces(e.target.value));
    $('plantSearch').addEventListener('input', (e) => renderPlantLibrary(e.target.value));

    $('cropFile').addEventListener('change', handlePhotoSelected);
    $('clearPhotoBtn').addEventListener('click', () => {
      resetPhotoSelection();
      clearEl($('scanResult'));
    });
    $('scanBtn').addEventListener('click', handleCloudScan);
    $('offlineScanInfoBtn').addEventListener('click', () => {
      const out = $('scanResult');
      clearEl(out);
      out.appendChild(makeCallout(
        'callout-info',
        'On-device Offline AI: Planned (Phase 3)',
        'A licensed lightweight model will be optional and tested on low-RAM Android devices before launch. Until then, use the curated Plant Library below offline.'
      ));
    });

    $('draftForm').addEventListener('submit', handleDraftSave);
    $('gpsAddBtn').addEventListener('click', handleAddGpsPoint);
    $('gpsUndoBtn').addEventListener('click', () => {
      gpsPoints.pop();
      renderGps();
    });
    $('gpsClearBtn').addEventListener('click', () => {
      gpsPoints = [];
      $('gpsStatus').textContent = 'GPS points cleared.';
      renderGps();
    });

    $('areaConvForm').addEventListener('submit', handleAreaConvert);
    $('fertForm').addEventListener('submit', handleFertilizerCalc);
    $('seedForm').addEventListener('submit', handleSeedCalc);
    $('waterForm').addEventListener('submit', handleWaterCalc);
    $('expenseForm').addEventListener('submit', handleExpenseAdd);
    $('exportExpensesBtn').addEventListener('click', handleExportExpensesCsv);

    $('weatherRefreshBtn').addEventListener('click', loadWeather);
    $('notifyBtn').addEventListener('click', handleNotifyPermission);
    $('loadMapBtn').addEventListener('click', loadInteractiveMap);

    $('exportDataBtn').addEventListener('click', exportLocalDataJson);
    $('deleteDataBtn').addEventListener('click', () => $('confirmDeleteBox').classList.remove('hidden'));
    $('confirmDeleteNo').addEventListener('click', () => $('confirmDeleteBox').classList.add('hidden'));
    $('confirmDeleteYes').addEventListener('click', wipeLocalData);

    window.addEventListener('online', updateNetworkBanner);
    window.addEventListener('offline', updateNetworkBanner);
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').catch(() => {
        // Non-fatal in environments without SW support.
      });
    }
  }

  function init() {
    $('appVersionText').textContent = CFG.appVersion;
    $('cloudAiBadge').textContent = CFG.enableCloudAi ? 'Cloud AI: Connected via Worker' : 'Cloud AI: Backend pending';

    applyTheme(readPref(STORAGE_KEYS.theme, 'light'));
    applyLanguage(readPref(STORAGE_KEYS.lang, 'en'));
    applyTextSize(readPref(STORAGE_KEYS.textSize, 'normal'));

    renderPlaces('');
    renderPlantLibrary('');
    renderCalendar();
    renderNotices();
    renderMarket();
    renderBroadcasts();
    renderSocial();
    renderAbout();
    renderDrafts();
    renderExpenses();
    renderGps();
    bindEvents();
    updateNetworkBanner();
    registerServiceWorker();
  }

  init();
}());