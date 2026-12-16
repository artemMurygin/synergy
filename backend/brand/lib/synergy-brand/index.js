'use strict';
// Значения бренда для скриптов: читает ../../brand.json, ничего не пишет.
const fs = require('node:fs');
const path = require('node:path');

const brandRoot = path.resolve(__dirname, '..', '..');
const raw = JSON.parse(fs.readFileSync(path.join(brandRoot, 'brand.json'), 'utf8'));

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

const assets = {};
for (const [key, value] of Object.entries(raw.assets)) {
  assets[key] = typeof value === 'string' ? path.join(brandRoot, value) : value;
}

const colors = deepFreeze({ ...raw.colors });
const fonts = deepFreeze({ ...raw.fonts });
const type = deepFreeze(raw.typeScale);
const layout = deepFreeze(raw.layout);
const chartSeries = deepFreeze([...raw.chartSeries]);
const tilePalette = deepFreeze(raw.tilePalette);
deepFreeze(assets);

function hex(token) {
  const value = colors[token];
  if (value === undefined) {
    throw new Error(`Неизвестный цвет бренда «${token}». Доступны: ${Object.keys(colors).join(', ')}`);
  }
  return value.replace(/^#/, '').toUpperCase();
}

function argb(token) {
  return `FF${hex(token)}`;
}

function tileColors(index) {
  const tile = tilePalette[((index % tilePalette.length) + tilePalette.length) % tilePalette.length];
  return { bg: hex(tile.bg), fg: hex(tile.fg) };
}

// D6: пока спайк на образе не зафиксировал имена начертаний, Medium -> Regular, SemiBold -> Bold через bold.
const WEIGHT_TO_BOLD = Object.freeze({ 400: false, 500: false, 600: true, 700: true });

function fontFace(role, weight) {
  if (role !== 'display' && role !== 'body') {
    throw new Error(`Неизвестная роль шрифта «${role}». Доступны: display, body`);
  }
  if (!(weight in WEIGHT_TO_BOLD)) {
    throw new Error(`Неизвестный вес «${weight}». Доступны: ${Object.keys(WEIGHT_TO_BOLD).join(', ')}`);
  }
  return { fontFace: fonts[role], bold: WEIGHT_TO_BOLD[weight] };
}

module.exports = Object.freeze({
  colors, fonts, type, layout, chartSeries, assets, hex, argb, tileColors, fontFace,
});
