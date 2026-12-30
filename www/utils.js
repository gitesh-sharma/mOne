'use strict';

/*
 * Pure utility functions for mOne frontend (also tested directly under Node).
 * Contains URL safety checks, numeric validation, farming calculations,
 * GPS polygon estimation, and CSV formula-injection protection.
 */
(function initMOneUtils(root) {
  const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const AREA_TO_SQM = Object.freeze({
    sqm: 1,
    sqft: 0.09290304,
    acre: 4046.8564224,
    hectare: 10000
  });

  function isSafeExternalUrl(raw, allowedProtocols = ['https:', 'http:']) {
    if (typeof raw !== 'string' || !raw.trim()) return false;
    try {
      const parsed = new URL(raw.trim());
      return allowedProtocols.includes(parsed.protocol);
    } catch {
      return false;
    }
  }

  function isSafeActionUrl(raw) {
    if (typeof raw !== 'string' || !raw.trim()) return false;
    const trimmed = raw.trim();
    if (/^tel:\+?[0-9-]{3,16}$/.test(trimmed)) return true;
    if (/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return true;
    return isSafeExternalUrl(trimmed, ['https:', 'http:']);
  }

  function parsePositiveFinite(raw, maxValue = 1e7) {
    if (raw === '' || raw === null || raw === undefined) return null;
    const num = Number(raw);
    if (!Number.isFinite(num) || num <= 0 || num > maxValue) return null;
    return num;
  }

  function parseNonNegativeFinite(raw, maxValue = 1e9) {
    if (raw === '' || raw === null || raw === undefined) return null;
    const num = Number(raw);
    if (!Number.isFinite(num) || num < 0 || num > maxValue) return null;
    return num;
  }

  function isValidImageFile(file, maxBytes = 5 * 1024 * 1024) {
    if (!file || typeof file.size !== 'number' || typeof file.type !== 'string') {
      return { ok: false, reason: 'Invalid file.' };
    }
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      return { ok: false, reason: 'Only JPEG, PNG, or WebP images are allowed (SVG/GIF/HTML blocked for safety).' };
    }
    if (file.size <= 0 || file.size > maxBytes) {
      const maxMb = (maxBytes / (1024 * 1024)).toFixed(1);
      return { ok: false, reason: `Image must be between 1 byte and ${maxMb} MB.` };
    }
    return { ok: true };
  }

  function calculateFertilizer(areaHaRaw, rateKgPerHaRaw) {
    const areaHa = parsePositiveFinite(areaHaRaw, 10000);
    const rateKgPerHa = parsePositiveFinite(rateKgPerHaRaw, 5000);
    if (areaHa === null || rateKgPerHa === null) {
      return { ok: false, error: 'Enter valid positive numbers for field area (ha) and recommended rate (kg/ha).' };
    }
    return {
      ok: true,
      areaHa,
      rateKgPerHa,
      totalKg: areaHa * rateKgPerHa
    };
  }

  function calculateWaterVolume(areaHaRaw, depthMmRaw) {
    const areaHa = parsePositiveFinite(areaHaRaw, 10000);
    const depthMm = parsePositiveFinite(depthMmRaw, 2000);
    if (areaHa === null || depthMm === null) {
      return { ok: false, error: 'Enter valid positive numbers for field area (ha) and water depth (mm).' };
    }
    // 1 hectare = 10,000 m²; 1 mm depth = 0.001 m → 10 m³ = 10,000 litres per ha-mm.
    const liters = areaHa * depthMm * 10000;
    const cubicMeters = liters / 1000;
    return { ok: true, areaHa, depthMm, liters, cubicMeters };
  }

  function calculateSeedRate(areaHaRaw, minRateRaw, maxRateRaw) {
    const areaHa = parsePositiveFinite(areaHaRaw, 10000);
    const minRate = parsePositiveFinite(minRateRaw, 2000);
    const maxRate = maxRateRaw === '' || maxRateRaw === null || maxRateRaw === undefined
      ? minRate
      : parsePositiveFinite(maxRateRaw, 2000);
    if (areaHa === null || minRate === null || maxRate === null) {
      return { ok: false, error: 'Enter valid positive numbers for area (ha) and seed rate (kg/ha).' };
    }
    if (maxRate < minRate) {
      return { ok: false, error: 'Maximum seed rate must be greater than or equal to minimum seed rate.' };
    }
    return {
      ok: true,
      areaHa,
      minKg: areaHa * minRate,
      maxKg: areaHa * maxRate
    };
  }

  function convertLandArea(valueRaw, fromUnit, customBighaSqmRaw, customKathaPerBighaRaw) {
    const value = parsePositiveFinite(valueRaw, 1e8);
    if (value === null) {
      return { ok: false, error: 'Enter a valid positive area value.' };
    }
    let sqm;
    let usesLocalFactor = false;
    const customBighaSqm = parsePositiveFinite(customBighaSqmRaw, 100000);
    const customKathaPerBigha = parsePositiveFinite(customKathaPerBighaRaw, 100);

    if (fromUnit in AREA_TO_SQM) {
      sqm = value * AREA_TO_SQM[fromUnit];
    } else if (fromUnit === 'bigha') {
      if (customBighaSqm === null) {
        return { ok: false, error: 'Enter your local Bigha size in sq.m (varies by district/record).' };
      }
      sqm = value * customBighaSqm;
      usesLocalFactor = true;
    } else if (fromUnit === 'katha') {
      if (customBighaSqm === null || customKathaPerBigha === null) {
        return { ok: false, error: 'Enter your local Bigha (sq.m) and Katha per Bigha values first.' };
      }
      sqm = value * (customBighaSqm / customKathaPerBigha);
      usesLocalFactor = true;
    } else {
      return { ok: false, error: 'Unsupported area unit.' };
    }

    const result = {
      ok: true,
      sqm,
      sqft: sqm / AREA_TO_SQM.sqft,
      acre: sqm / AREA_TO_SQM.acre,
      hectare: sqm / AREA_TO_SQM.hectare,
      bigha: customBighaSqm ? sqm / customBighaSqm : null,
      katha: customBighaSqm && customKathaPerBigha ? sqm / (customBighaSqm / customKathaPerBigha) : null,
      usesLocalFactor
    };
    return result;
  }

  function polygonAreaSqMeters(points) {
    if (!Array.isArray(points) || points.length < 3) return 0;
    const R = 6371000;
    let area = 0;
    for (let i = 0; i < points.length; i += 1) {
      const [lat1, lon1] = points[i];
      const [lat2, lon2] = points[(i + 1) % points.length];
      if (!Number.isFinite(lat1) || !Number.isFinite(lon1) || !Number.isFinite(lat2) || !Number.isFinite(lon2)) {
        return 0;
      }
      area += ((lon2 - lon1) * Math.PI) / 180 * (
        2 + Math.sin((lat1 * Math.PI) / 180) + Math.sin((lat2 * Math.PI) / 180)
      );
    }
    return Math.abs((area * R * R) / 2);
  }

  /*
   * Neutralizes spreadsheet formula injection (CWE-1236) in exported CSV cells.
   * Any cell starting with =, +, -, @, tab, or carriage return gets prefixed with '.
   */
  function sanitizeCsvCell(value) {
    const str = String(value ?? '');
    const dangerous = /^[=+\-@\t\r]/.test(str);
    const safe = dangerous ? `'${str}` : str;
    return `"${safe.replaceAll('"', '""')}"`;
  }

  function buildExpensesCsv(expenses) {
    const header = ['Date', 'Item', 'Quantity', 'Rate (INR)', 'Amount (INR)', 'Notes'];
    const lines = [header.map(sanitizeCsvCell).join(',')];
    for (const item of expenses) {
      const amount = Number(item.qty) * Number(item.rate);
      lines.push([
        item.date || '',
        item.name || '',
        item.qty,
        item.rate,
        Number.isFinite(amount) ? amount.toFixed(2) : '0.00',
        item.notes || ''
      ].map(sanitizeCsvCell).join(','));
    }
    return lines.join('\r\n');
  }

  const api = Object.freeze({
    ALLOWED_IMAGE_TYPES,
    AREA_TO_SQM,
    isSafeExternalUrl,
    isSafeActionUrl,
    parsePositiveFinite,
    parseNonNegativeFinite,
    isValidImageFile,
    calculateFertilizer,
    calculateWaterVolume,
    calculateSeedRate,
    convertLandArea,
    polygonAreaSqMeters,
    sanitizeCsvCell,
    buildExpensesCsv
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.MONE_UTILS = api;
  }
}(typeof globalThis !== 'undefined' ? globalThis : this));
