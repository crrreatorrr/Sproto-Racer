import { readFileSync } from 'node:fs';

// The stylesheets on phone screens. happy-dom lays nothing out, so this reads the rules themselves:
// which one wins for an element at a screen size, and what its lengths come to in pixels.

/** [{ selector, weight, media: [...], declarations: Map }] in source order. */
function parse(css) {
  const rules = [];
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^@import[^;]*;/gm, '');
  const block = (from) => {
    for (let i = from, depth = 0; i < text.length; i += 1) {
      if (text[i] === '{') depth += 1;
      else if (text[i] === '}' && --depth === 0) return i;
    }
    throw new Error('unbalanced css');
  };
  const read = (start, stop, media) => {
    for (let at = start; at < stop;) {
      const open = text.indexOf('{', at);
      if (open < 0 || open >= stop) return;
      const head = text.slice(at, open).trim(), close = block(open);
      if (head.startsWith('@media')) read(open + 1, close, [...media, head.slice(6).trim()]);
      else if (!head.startsWith('@')) {
        const declarations = new Map(split(text.slice(open + 1, close), ';').map((line) => line.trim()).filter(Boolean).map((line) => {
          const colon = line.indexOf(':');
          return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()];
        }));
        for (const selector of split(head, ',')) rules.push({ selector: selector.trim(), weight: weigh(selector), media, declarations });
      }
      at = close + 1;
    }
  };
  read(0, text.length, []);
  return rules;
}
/** Splits at a separator that is not inside brackets. */
export function split(text, separator) {
  const parts = [''];
  let depth = 0;
  for (const char of text) {
    if ('(['.includes(char)) depth += 1;
    if (')]'.includes(char)) depth -= 1;
    if (char === separator && !depth) parts.push('');
    else parts[parts.length - 1] += char;
  }
  return parts;
}
/** Specificity as one number. */
function weigh(selector) {
  let sum = 0;
  const plain = selector.replace(/:(is|not|has|where)\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)/g, (_, kind, inside) => {
    if (kind !== 'where') sum += Math.max(...split(inside, ',').map(weigh));
    return '';
  });
  return sum + 10000 * (plain.match(/#[\w-]+/g)?.length ?? 0)
    + 100 * (plain.match(/\.[\w-]+|\[[^\]]*\]|(?<!:):(?!:)[\w-]+/g)?.length ?? 0)
    + (plain.match(/(?:^|[\s>+~])[a-z][\w-]*|::[\w-]+/g)?.length ?? 0);
}

/** The rules of the stylesheets that were loaded last. */
export let rules;
export function loadStyles(paths) {
  rules = paths.flatMap((path) => parse(readFileSync(path, 'utf8')));
}
function applies(media, screen) {
  return media.every((list) => split(list, ',').some((query) => query.split(/\band\b/).every((part) => {
    const [, name, value] = part.match(/\(\s*([\w-]+)\s*:\s*([^)]+?)\s*\)/) ?? [];
    const px = parseFloat(value);
    switch (name) {
      case 'max-width': return screen.width <= px;
      case 'min-width': return screen.width >= px;
      case 'max-height': return screen.height <= px;
      case 'min-height': return screen.height >= px;
      case 'orientation': return value === (screen.width >= screen.height ? 'landscape' : 'portrait');
      case 'pointer': case 'any-pointer': return value === (screen.mouse ? 'fine' : 'coarse');
      case 'prefers-reduced-motion': return false;
      default: throw new Error('unknown media query ' + part);
    }
  })));
}
/** The winning value of the first of `names` that any rule sets, as written; with `drawn`, for its ::before or ::after. */
export function value(element, names, screen, drawn = '') {
  let best = null;
  rules.forEach((rule, order) => {
    if (!rule.selector.endsWith(drawn)) return;
    const selector = rule.selector.slice(0, rule.selector.length - drawn.length);
    if (!applies(rule.media, screen) || /::|:(hover|focus|active|disabled|focus-within|focus-visible)\b/.test(selector)) return;
    for (const name of names) {
      const raw = rule.declarations.get(name);
      if (raw === undefined || !element.matches(selector)) continue;
      const weight = rule.weight + (raw.endsWith('!important') ? 1e9 : 0);
      if (!best || weight > best.weight || (weight === best.weight && order >= best.order)) best = { weight, order, name, raw: raw.replace(/\s*!important$/, '') };
    }
  });
  return best;
}
export function pixels(raw, screen, percentOf = 0) {
  const game = document.getElementById('game');
  let text = raw;
  while (/var\(/.test(text)) text = text.replace(/var\((--[\w-]+)\)/g, (_, name) => '(' + value(game, [name], screen).raw + ')');
  text = text.replace(/env\(safe-area-inset-(\w+)(?:,[^)]*)?\)/g, (_, side) => String(screen.inset?.[side] ?? 0))
    .replace(/calc/g, '').replace(/\b(min|max|clamp)\(/g, 'f.$1(')
    .replace(/(-?[\d.]+)(px|vw|svh|dvh|vh|%)/g, (_, n, unit) => '(' + n * ({ px: 1, vw: screen.width / 100, '%': percentOf / 100 }[unit] ?? screen.height / 100) + ')');
  const f = { min: Math.min, max: Math.max, clamp: (low, x, high) => Math.max(low, Math.min(x, high)) };
  return new Function('f', 'return ' + text)(f);
}
export const px = (element, name, screen, percentOf) => {
  const found = value(element, [name], screen);
  return found && found.raw !== 'auto' ? pixels(found.raw, screen, percentOf) : null;
};
/** The font size, from `font` or `font-size`, whichever wins; inherited when neither is set. */
export function fontSize(element, screen) {
  for (let at = element; at; at = at.parentElement) {
    const found = value(at, ['font', 'font-size'], screen);
    if (!found || /inherit|\dem/.test(found.raw)) continue;
    return pixels(found.name === 'font' ? split(found.raw, ' ').find((part) => /^(clamp\(|max\(|[\d.]+px)/.test(part)).replace(/\/[^/)]*$/, '') : found.raw, screen);
  }
  return 16;
}
export const taller = (element, screen) => Math.max(px(element, 'min-height', screen) ?? 0, px(element, 'height', screen) ?? 0);

const NOTCH = { left: 47, right: 47, top: 0, bottom: 21 };
export const SIDEWAYS = [
  { name: '667x375', width: 667, height: 375 },
  { name: '844x390', width: 844, height: 390, inset: NOTCH },
  { name: '932x430', width: 932, height: 430, inset: { ...NOTCH, left: 59, right: 59 } },
  // The same phones with the browser's bars showing.
  { name: '667x331', width: 667, height: 331 },
  { name: '844x340', width: 844, height: 340, inset: NOTCH },
];
/** The first iPhone SE held sideways: narrower than every other phone in that position. */
export const SMALLEST = { name: '568x320', width: 568, height: 320 };
export const UPRIGHT = [
  { name: '375x667', width: 375, height: 667 },
  { name: '390x844', width: 390, height: 844, inset: { left: 0, right: 0, top: 47, bottom: 34 } },
  { name: '320x568', width: 320, height: 568 },
];
export const TABLET = [{ name: '1024x768', width: 1024, height: 768 }, { name: '768x1024', width: 768, height: 1024 }];
/** Windows on a desktop, some of them low, and the smallest ones that are no phone. */
export const DESKTOP = [[1280, 800], [1280, 580], [1024, 552], [1280, 500], [1000, 500], [680, 700]].map(([width, height]) => ({ name: `a window of ${width}x${height}`, width, height, mouse: true }));
