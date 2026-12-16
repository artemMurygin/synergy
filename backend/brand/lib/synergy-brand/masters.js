'use strict';
// Фирменные мастера pptxgenjs. Координаты сняты с макета design/design-kit.lib.pen,
// фрейм «Мастер-слайды»: слайды 1920x1080 px (144 px = 1 in, 2 px = 1 pt), A4 794x1123 px (96 px = 1 in, 0,75 px = 1 pt).

const SLIDE = Object.freeze({ inch: (px) => px / 144, pt: (px) => px / 2 });
const A4 = Object.freeze({ inch: (px) => px / 96, pt: (px) => px * 0.75 });
const SCALES = Object.freeze({ slide: SLIDE, a4: A4 });

// Описание мастера: { format, bg, objects: [...], slideNumber?, area }.
// Все числа в макетных px, перевод в дюймы и pt делает build().
// Текст с прозрачностью в макете заменён сплошным цветом (прозрачность не поддерживается номером слайда).
const NUMBER_ON_DARK = 'A4A4A4'; // белый 60% на ink
const NUMBER_ON_RED = 'F8A1A4'; // белый 60% на brandRed

function defs() {
  const slideNumber = (color) => ({ x: 1740, y: 996, w: 72, h: 28, role: 'body', weight: 500, size: 24, color, align: 'right' });
  const footerLogo = (white) => ({ kind: 'logo', x: 108, y: 1000, w: 208, white });
  const marker = (x, y, w, h) => ({ kind: 'rect', x, y, w, h, color: 'brandRed' });
  const text = (name, x, y, w, h, role, weight, size, color, extra) => ({
    kind: 'ph', name, type: 'body', x, y, w, h, role, weight, size, color, ...extra,
  });
  const title = (x, y, w, h, size, color) => ({ ...text('title', x, y, w, h, 'display', 600, size, color), type: 'title' });

  const content = (area) => ({ x: 108, y: area.y, w: 1704, h: area.h });

  return {
    TITLE: {
      format: 'slide',
      bg: 'ink',
      area: { x: 108, y: 466, w: 1100, h: 534 },
      objects: [
        { kind: 'sign', asset: 'sign', x: 1240, y: -140, w: 860 },
        { kind: 'logo', x: 108, y: 96, w: 320, white: true },
        marker(108, 430, 64, 8),
        title(108, 466, 1100, 264, 84, 'surface'),
        text('subtitle', 108, 800, 1000, 47, 'body', 500, 36, 'ink40'),
        text('meta', 108, 972, 1000, 28, 'body', 500, 24, 'ink60'),
      ],
    },
    SECTION: {
      format: 'slide',
      bg: 'surfaceAlt',
      area: { x: 108, y: 300, w: 1400, h: 443 },
      slideNumber: slideNumber('ink40'),
      objects: [
        text('number', 108, 300, 400, 255, 'display', 500, 200, 'brandRed'),
        title(108, 560, 1400, 84, 80, 'ink'),
        text('subtitle', 108, 680, 1300, 43, 'body', 500, 32, 'ink60'),
        footerLogo(false),
      ],
    },
    SECTION_RED: {
      format: 'slide',
      bg: 'brandRed',
      area: { x: 108, y: 300, w: 1100, h: 428 },
      slideNumber: slideNumber(NUMBER_ON_RED),
      objects: [
        { kind: 'sign', asset: 'signWhite15', x: 1180, y: 300, w: 980 },
        text('number', 108, 300, 400, 255, 'display', 500, 200, 'surface'),
        title(108, 560, 1100, 168, 80, 'surface'),
        footerLogo(true),
      ],
    },
    CONTENT: {
      format: 'slide',
      bg: 'surface',
      area: content({ y: 330, h: 600 }),
      slideNumber: slideNumber('ink40'),
      objects: [
        marker(108, 108, 48, 6),
        title(108, 138, 1704, 140, 64, 'ink'),
        text('body', 108, 330, 1704, 600, 'body', 400, 36, 'ink80'),
        footerLogo(false),
      ],
    },
    CONTENT_DARK: {
      format: 'slide',
      bg: 'ink',
      area: { x: 108, y: 360, w: 1500, h: 252 },
      slideNumber: slideNumber(NUMBER_ON_DARK),
      objects: [
        { kind: 'sign', asset: 'signWhite06', x: 1520, y: 640, w: 560 },
        marker(108, 108, 48, 6),
        title(108, 138, 1500, 140, 64, 'surface'),
        text('body', 108, 360, 1500, 252, 'body', 400, 30, 'ink40'),
        footerLogo(true),
      ],
    },
    TWO_COLUMNS: {
      format: 'slide',
      bg: 'surface',
      area: content({ y: 300, h: 620 }),
      slideNumber: slideNumber('ink40'),
      objects: [
        marker(108, 108, 48, 6),
        title(108, 138, 1704, 140, 64, 'ink'),
        text('left', 108, 300, 820, 620, 'body', 400, 32, 'ink80'),
        text('right', 992, 300, 820, 620, 'body', 400, 32, 'ink80'),
        footerLogo(false),
      ],
    },
    KEY_NUMBERS: {
      format: 'slide',
      bg: 'surface',
      area: content({ y: 380, h: 214 }),
      slideNumber: slideNumber('ink40'),
      objects: [
        marker(108, 108, 48, 6),
        title(108, 138, 1704, 140, 64, 'ink'),
        text('numbers', 108, 380, 1704, 214, 'display', 500, 96, 'ink'),
        text('source', 108, 900, 1000, 26, 'body', 400, 22, 'ink40'),
        footerLogo(false),
      ],
    },
    KEY_NUMBERS_TILES: {
      format: 'slide',
      bg: 'surface',
      area: content({ y: 320, h: 560 }),
      objects: [
        marker(108, 108, 48, 6),
        title(108, 138, 1704, 140, 64, 'ink'),
        text('numbers', 108, 320, 1704, 560, 'display', 500, 96, 'ink'),
        footerLogo(false),
      ],
    },
    IMAGE_SPLIT: {
      format: 'slide',
      bg: 'surface',
      area: { x: 108, y: 560, w: 740, h: 138 },
      slideNumber: slideNumber('ink40'),
      objects: [
        { kind: 'pic', name: 'pic', x: 960, y: 0, w: 960, h: 1080 },
        { kind: 'rect', x: 960, y: 0, w: 16, h: 1080, color: 'brandRed' },
        marker(108, 220, 48, 6),
        title(108, 250, 740, 280, 56, 'ink'),
        text('body', 108, 560, 740, 360, 'body', 400, 32, 'ink80'),
        footerLogo(false),
      ],
    },
    STATEMENT: {
      format: 'slide',
      bg: 'brandRedSoft',
      area: { x: 108, y: 380, w: 1500, h: 395 },
      slideNumber: slideNumber('ink40'),
      objects: [
        text('mark', 96, 110, 300, 280, 'display', 600, 280, 'brandRed', { literal: '«' }),
        text('quote', 108, 380, 1500, 300, 'display', 500, 72, 'ink'),
        text('attribution', 108, 740, 1000, 35, 'body', 500, 30, 'ink60'),
        footerLogo(false),
      ],
    },
    CLOSING: {
      format: 'slide',
      bg: 'brandRed',
      area: { x: 108, y: 420, w: 1100, h: 545 },
      objects: [
        { kind: 'sign', asset: 'signWhite15', x: 1240, y: -140, w: 860 },
        { kind: 'logo', x: 108, y: 96, w: 320, white: true },
        text('headline', 108, 420, 1100, 360, 'display', 600, 84, 'surface'),
        text('contacts', 108, 930, 1300, 35, 'body', 500, 30, 'surface'),
      ],
    },
    A4_COVER: {
      format: 'a4',
      bg: 'surface',
      area: { x: 60, y: 336, w: 674, h: 700 },
      objects: [
        { kind: 'rect', x: 0, y: 0, w: 794, h: 300, color: 'brandRed' },
        { kind: 'sign', asset: 'signWhite15', x: 520, y: -40, w: 340 },
        { kind: 'logo', x: 60, y: 48, w: 168, white: true },
        { ...title(60, 150, 520, 80, 36, 'surface') },
        text('subtitle', 60, 244, 520, 36, 'body', 500, 14, 'surface'),
        text('body', 60, 336, 674, 700, 'body', 400, 14, 'ink80'),
        { kind: 'rect', x: 60, y: 1064, w: 674, h: 1, color: 'border' },
        text('footer', 60, 1076, 400, 13, 'body', 500, 11, 'ink40', { literal: 'Университет «Синергия»' }),
      ],
    },
    A4_PAGE: {
      format: 'a4',
      bg: 'surface',
      area: { x: 60, y: 236, w: 674, h: 800 },
      slideNumber: { x: 674, y: 1076, w: 60, h: 13, role: 'body', weight: 500, size: 11, color: 'ink40', align: 'right' },
      objects: [
        { kind: 'logo', x: 60, y: 52, w: 168, white: false },
        text('meta', 434, 54, 300, 15, 'body', 500, 13, 'ink60', { align: 'right' }),
        marker(60, 120, 32, 4),
        title(60, 136, 674, 40, 32, 'ink'),
        text('subtitle', 60, 184, 674, 21, 'body', 500, 15, 'ink60'),
        text('body', 60, 236, 674, 800, 'body', 400, 14, 'ink80'),
        { kind: 'rect', x: 60, y: 1064, w: 674, h: 1, color: 'border' },
        text('footer', 60, 1076, 400, 13, 'body', 500, 11, 'ink40', { literal: 'Университет «Синергия»' }),
      ],
    },
  };
}

const DEFS = defs();
const NAMES = Object.freeze(Object.keys(DEFS));

function masterFormat(name) {
  return DEFS[name] ? DEFS[name].format : undefined;
}

function namesOf(format) {
  return NAMES.filter((n) => DEFS[n].format === format);
}

// Поле контента мастера в дюймах: туда агент кладёт свои объекты.
function masterArea(name) {
  const def = DEFS[name];
  if (!def) throw new Error(`Неизвестный мастер «${name}». Доступны: ${NAMES.join(', ')}`);
  const s = SCALES[def.format];
  const r = (v) => Math.round(s.inch(v) * 1000) / 1000;
  return Object.freeze({ x: r(def.area.x), y: r(def.area.y), w: r(def.area.w), h: r(def.area.h) });
}

// Строит параметры pres.defineSlideMaster для одного мастера. brand: { hex, fontFace, assets, logoAspect }.
function buildMaster(name, brand) {
  const def = DEFS[name];
  const s = SCALES[def.format];
  const inch = (v) => Math.round(s.inch(v) * 10000) / 10000;
  const font = (o) => {
    const f = brand.fontFace(o.role, o.weight);
    return { fontFace: f.fontFace, bold: f.bold, fontSize: s.pt(o.size), color: /^[0-9A-F]{6}$/.test(o.color) ? o.color : brand.hex(o.color) };
  };
  const objects = [];
  for (const o of def.objects) {
    if (o.kind === 'rect') {
      objects.push({ rect: { x: inch(o.x), y: inch(o.y), w: inch(o.w), h: inch(o.h), fill: { color: brand.hex(o.color) }, line: { type: 'none' } } });
    } else if (o.kind === 'logo') {
      const path = o.white ? brand.assets.logoWhite : brand.assets.logo;
      objects.push({ image: { x: inch(o.x), y: inch(o.y), w: inch(o.w), h: Math.round((inch(o.w) / brand.assets.logoAspect) * 10000) / 10000, path } });
    } else if (o.kind === 'sign') {
      // Знак выходит за край слайда: обрезка краем.
      objects.push({ image: { x: inch(o.x), y: inch(o.y), w: inch(o.w), h: inch(o.w), path: brand.assets[o.asset] } });
    } else if (o.kind === 'pic') {
      objects.push({ placeholder: { options: { name: o.name, type: 'pic', x: inch(o.x), y: inch(o.y), w: inch(o.w), h: inch(o.h) }, text: '' } });
    } else if (o.literal !== undefined) {
      // Постоянный текст мастера (кавычка-мотив, колонтитул), не плейсхолдер.
      objects.push({ text: { text: o.literal, options: { x: inch(o.x), y: inch(o.y), w: inch(o.w), h: inch(o.h), margin: 0, valign: 'top', align: o.align || 'left', ...font(o) } } });
    } else {
      objects.push({
        placeholder: {
          options: { name: o.name, type: o.type, x: inch(o.x), y: inch(o.y), w: inch(o.w), h: inch(o.h), margin: 0, valign: 'top', align: o.align || 'left', ...font(o) },
          text: '',
        },
      });
    }
  }
  const master = { title: name, background: { color: brand.hex(def.bg) }, objects };
  if (def.slideNumber) {
    const n = def.slideNumber;
    master.slideNumber = { x: inch(n.x), y: inch(n.y), w: inch(n.w), h: inch(n.h), margin: 0, align: n.align, ...font(n) };
  }
  return master;
}

module.exports = Object.freeze({ NAMES, masterFormat, namesOf, masterArea, buildMaster });
