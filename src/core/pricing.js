// src/core/pricing.js
// Persistent workshop unit pricing store for joints, accessories, rails (/m), and sheets (/sheet).

const STORAGE_KEY = 'pietmondrian_pricing_v1';
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export const CURRENCY_OPTIONS = ['$', '¥', '€', '£'];

export function createDefaultPricing() {
  return {
    currency: '$',
    joints: {},        // { [jointId]: unitPrice }
    accessories: {},   // { [accessoryId | 'foot_cup_adapter']: unitPrice }
    railsPerMeter: {   // { '20': $/m, '30': $/m, '40': $/m }
      20: 0,
      30: 0,
      40: 0,
    },
    sheetsByGroup: {}, // { [groupKey]: pricePerSheet }
  };
}

let memoryPricing = null;

function readStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const base = createDefaultPricing();
        return {
          currency: CURRENCY_OPTIONS.includes(parsed?.currency) ? parsed.currency : base.currency,
          joints: { ...(parsed?.joints || {}) },
          accessories: { ...(parsed?.accessories || {}) },
          railsPerMeter: { ...base.railsPerMeter, ...(parsed?.railsPerMeter || {}) },
          sheetsByGroup: { ...(parsed?.sheetsByGroup || {}) },
        };
      }
    }
  } catch {
    // ignore storage errors in private mode or Node tests
  }
  return createDefaultPricing();
}

function writeStorage(data) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    }
  } catch {
    // ignore
  }
}

export function getPricing() {
  if (!memoryPricing) memoryPricing = readStorage();
  return memoryPricing;
}

export function setPricing(next) {
  const base = createDefaultPricing();
  memoryPricing = {
    currency: CURRENCY_OPTIONS.includes(next?.currency) ? next.currency : base.currency,
    joints: { ...(next?.joints || {}) },
    accessories: { ...(next?.accessories || {}) },
    railsPerMeter: { ...base.railsPerMeter, ...(next?.railsPerMeter || {}) },
    sheetsByGroup: { ...(next?.sheetsByGroup || {}) },
  };
  writeStorage(memoryPricing);
  return memoryPricing;
}

function cleanPrice(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return round2(n);
}

export function setCurrency(symbol) {
  const p = getPricing();
  if (CURRENCY_OPTIONS.includes(symbol)) {
    p.currency = symbol;
    writeStorage(p);
  }
  return p;
}

export function setJointUnitPrice(jointId, price) {
  const p = getPricing();
  p.joints[jointId] = cleanPrice(price);
  writeStorage(p);
  return p;
}

export function getJointUnitPrice(jointId, pricing = getPricing()) {
  return cleanPrice(pricing?.joints?.[jointId]);
}

export function setAccessoryUnitPrice(accId, price) {
  const p = getPricing();
  p.accessories[accId] = cleanPrice(price);
  writeStorage(p);
  return p;
}

export function getAccessoryUnitPrice(accId, pricing = getPricing()) {
  return cleanPrice(pricing?.accessories?.[accId]);
}

export function setRailUnitPrice(profile, pricePerMeter) {
  const p = getPricing();
  const key = Number(profile) >= 35 ? 40 : Number(profile) >= 25 ? 30 : 20;
  p.railsPerMeter[key] = cleanPrice(pricePerMeter);
  writeStorage(p);
  return p;
}

export function getRailUnitPrice(profile, pricing = getPricing()) {
  const key = Number(profile) >= 35 ? 40 : Number(profile) >= 25 ? 30 : 20;
  return cleanPrice(pricing?.railsPerMeter?.[key]);
}

export function setSheetUnitPrice(groupKey, pricePerSheet) {
  const p = getPricing();
  p.sheetsByGroup[groupKey] = cleanPrice(pricePerSheet);
  writeStorage(p);
  return p;
}

export function getSheetUnitPrice(groupKey, pricing = getPricing()) {
  return cleanPrice(pricing?.sheetsByGroup?.[groupKey]);
}

export function formatMoney(amount, currency = getPricing().currency) {
  const val = round2(amount);
  return `${currency || '$'}${val.toFixed(2)}`;
}
