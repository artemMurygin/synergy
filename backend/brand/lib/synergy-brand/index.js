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

const mastersModule = require('./masters');

const mastersMap = Object.freeze(Object.fromEntries(mastersModule.NAMES.map((n) => [n, n])));
const LAYOUTS = Object.freeze({
  slide: { name: 'SYNERGY_16x9', width: layout.slide.widthIn, height: layout.slide.heightIn },
  a4: { name: 'SYNERGY_A4', width: 8.27, height: 11.69 },
});

// Формат задаётся на всю презентацию: размер листа, шрифты темы и только мастера своего формата.
function setupPresentation(pres, format) {
  if (format !== 'slide' && format !== 'a4') {
    throw new Error(`Неизвестный формат «${format}». Доступны: slide, a4`);
  }
  const l = LAYOUTS[format];
  pres.defineLayout({ name: l.name, width: l.width, height: l.height });
  pres.layout = l.name;
  pres.theme = { headFontFace: fonts.display, bodyFontFace: fonts.body };
  const brandForMasters = { hex, fontFace, assets, logoAspect: assets.logoAspect };
  const own = mastersModule.namesOf(format);
  for (const name of own) pres.defineSlideMaster(mastersModule.buildMaster(name, brandForMasters));

  const addSlide = pres.addSlide.bind(pres);
  pres.addSlide = (options) => {
    const name = typeof options === 'string' ? options : options && options.masterName;
    if (name) {
      const known = (pres.slideLayouts || []).map((x) => x._name);
      if (!own.includes(name) && !known.includes(name)) {
        throw new Error(`Мастер «${name}» недоступен в формате «${format}». Доступны: ${own.join(', ')}`);
      }
    }
    return addSlide(options);
  };
  return pres;
}

module.exports = Object.freeze({
  colors, fonts, type, layout, chartSeries, assets, hex, argb, tileColors, fontFace,
  logoAspect: assets.logoAspect, masters: mastersMap, masterArea: mastersModule.masterArea, setupPresentation,
});
