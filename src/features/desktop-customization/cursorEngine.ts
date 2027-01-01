import {
  getCursorPackMeta,
  type CursorConfig,
  type CursorStateId,
} from '../../types/desktopCustomization.ts';

export interface GeneratedCursorAsset {
  svg: string;
  dataUri: string;
  cssValue: string;
  hotspotX: number;
  hotspotY: number;
  size: number;
  fallback: string;
}

const CURSOR_FALLBACKS: Record<CursorStateId, string> = {
  default: 'auto',
  link: 'pointer',
  text: 'text',
  busy: 'wait',
  working: 'progress',
  precision: 'crosshair',
  move: 'move',
  horizontal: 'ew-resize',
  vertical: 'ns-resize',
  diagonal: 'nwse-resize',
};

function escapeXmlAttr(value: string): string {
  return value.replace(/[^#a-zA-Z0-9().%, -]/g, '');
}

function getHotspot(state: CursorStateId, size: number): [number, number] {
  const s = Math.max(16, Math.min(48, Math.round(size)));
  const scale = s / 32;
  switch (state) {
    case 'default':
    case 'working':
      return [Math.round(5 * scale), Math.round(4 * scale)];
    case 'link':
      return [Math.round(11 * scale), Math.round(3 * scale)];
    default:
      return [Math.round(16 * scale), Math.round(16 * scale)];
  }
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function computeVisualParams(config: CursorConfig) {
  const pack = getCursorPackMeta(config.pack);
  const accent = escapeXmlAttr(config.accentColor || pack.defaultAccent);
  const opacity = config.highVisibility || config.reduceTransparency
    ? 1
    : Math.max(0.45, Math.min(1, 1 - clampPercent(config.transparency) * 0.0048));
  const glowRatio = config.highVisibility
    ? 0
    : clampPercent(config.glowIntensity) / 100;
  const ringOpacity = pack.hasRing && !config.highVisibility
    ? Math.max(0.28, 0.35 + glowRatio * 0.55)
    : 0;
  const strokeWidth = config.highVisibility ? 2.6 : config.pack === 'minimal-orbit' ? 1.8 : 1.5;
  const bodyFill = config.highVisibility ? '#FFFFFF' : pack.bodyHex;
  const strokeColor = config.highVisibility ? '#020617' : config.pack === 'minimal-orbit' ? '#0F172A' : accent;
  const secondary = config.highVisibility ? '#020617' : pack.secondaryHex;
  const rim = config.highVisibility ? '#020617' : pack.rimHex;

  return {
    pack,
    accent,
    opacity: Number(opacity.toFixed(2)),
    glowRatio: Number(glowRatio.toFixed(2)),
    ringOpacity: Number(ringOpacity.toFixed(2)),
    strokeWidth,
    bodyFill,
    strokeColor,
    secondary,
    rim,
    showGlow: glowRatio > 0.08 && !config.highVisibility,
    animateSpinner: !config.reduceMotion && config.animationIntensity > 0,
  };
}

function buildGlowDefs(
  accent: string,
  secondary: string,
  glowRatio: number,
  showGlow: boolean,
): string {
  const stdDev = (0.8 + glowRatio * 2.2).toFixed(2);
  return `<defs>
    <linearGradient id="ocg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${accent}"/>
      <stop offset="100%" stop-color="${secondary}"/>
    </linearGradient>
    ${showGlow ? `<filter id="ocf" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="${stdDev}" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>` : ''}
  </defs>`;
}

function buildArrowMarkup(
  config: CursorConfig,
  params: ReturnType<typeof computeVisualParams>,
  withSpinnerBadge: boolean,
): string {
  const filterAttr = params.showGlow ? ' filter="url(#ocf)"' : '';
  const bodyGrad = config.highVisibility
    ? params.bodyFill
    : config.pack === 'aurora'
      ? 'url(#ocg)'
      : config.pack === 'singularity'
        ? params.bodyFill
        : params.bodyFill;
  const ringMarkup = params.ringOpacity > 0
    ? `<ellipse cx="14" cy="18" rx="10.5" ry="4.4" transform="rotate(-24 14 18)" fill="none" stroke="url(#ocg)" stroke-width="1.5" stroke-opacity="${params.ringOpacity}"/>`
    : '';
  const innerFacet = !config.highVisibility && config.pack !== 'minimal-orbit'
    ? `<path d="M7.2 7.4L19.4 13.8L13.1 15.2L10.3 21.1Z" fill="url(#ocg)" fill-opacity="${config.pack === 'singularity' ? '0.45' : '0.32'}"/>`
    : '';
  const spinnerMarkup = withSpinnerBadge
    ? `<circle cx="24" cy="9" r="5" fill="#0B1120" fill-opacity="0.88" stroke="${params.accent}" stroke-width="1.2" stroke-opacity="0.35"/>
       <path d="M24 4.8A4.2 4.2 0 0 1 28.2 9" fill="none" stroke="${params.accent}" stroke-width="1.8" stroke-linecap="round"/>`
    : '';

  return `${ringMarkup}
  <g${filterAttr} opacity="${params.opacity}">
    <path d="M5 4L22.5 13.2L14 15.5L10.6 24.4L5 4Z" fill="${bodyGrad}" stroke="${params.strokeColor}" stroke-width="${params.strokeWidth}" stroke-linejoin="round"/>
    ${innerFacet}
  </g>
  ${spinnerMarkup}`;
}

export function buildCursorSvg(config: CursorConfig, state: CursorStateId): string {
  const size = Math.max(16, Math.min(48, Math.round(config.size)));
  const p = computeVisualParams(config);
  const defs = buildGlowDefs(p.accent, p.secondary, p.glowRatio, p.showGlow);
  const filterAttr = p.showGlow ? ' filter="url(#ocf)"' : '';

  let body = '';
  switch (state) {
    case 'default':
      body = buildArrowMarkup(config, p, false);
      break;
    case 'working':
      body = buildArrowMarkup(config, p, true);
      break;
    case 'link': {
      const ring = p.ringOpacity > 0
        ? `<circle cx="11" cy="6" r="4.5" fill="none" stroke="${p.accent}" stroke-width="1.2" stroke-opacity="${(p.ringOpacity * 0.7).toFixed(2)}"/>`
        : '';
      body = `${ring}
      <g${filterAttr} opacity="${p.opacity}">
        <path d="M11 4.5v10.2l-1.9-1.9a2.1 2.1 0 0 0-3 0 2.1 2.1 0 0 0-.1 2.8l4.7 6.5c.7 1 1.9 1.6 3.1 1.6h4.9a4.4 4.4 0 0 0 4.4-4.4v-5.6a1.9 1.9 0 0 0-3.4-1.1 1.9 1.9 0 0 0-3.1-.7 1.9 1.9 0 0 0-2.6-.4V4.5a1.5 1.5 0 0 0-3 0Z" fill="${p.bodyFill}" stroke="${p.strokeColor}" stroke-width="${p.strokeWidth}" stroke-linejoin="round" stroke-linecap="round"/>
      </g>`;
      break;
    }
    case 'text': {
      const stroke = config.highVisibility ? '#020617' : p.bodyFill;
      const outline = config.highVisibility ? '#FFFFFF' : p.accent;
      body = `<g${filterAttr} opacity="${p.opacity}">
        <path d="M11 6h10M11 26h10M16 6v20" fill="none" stroke="${outline}" stroke-width="${config.highVisibility ? 5.2 : 3.8}" stroke-linecap="round" stroke-opacity="${config.highVisibility ? 1 : 0.65}"/>
        <path d="M11 6h10M11 26h10M16 6v20" fill="none" stroke="${stroke}" stroke-width="1.9" stroke-linecap="round"/>
      </g>`;
      break;
    }
    case 'busy': {
      const trackColor = config.highVisibility ? '#020617' : p.accent;
      const arcColor = config.highVisibility ? '#FFFFFF' : p.bodyFill;
      body = `<g${filterAttr} opacity="${p.opacity}">
        <circle cx="16" cy="16" r="10.5" fill="#0B1120" fill-opacity="${config.highVisibility ? 0.95 : 0.45}" stroke="${trackColor}" stroke-width="2.4" stroke-opacity="${config.highVisibility ? 1 : 0.35}"/>
        <path d="M16 5.5A10.5 10.5 0 0 1 26.5 16" fill="none" stroke="${arcColor}" stroke-width="2.6" stroke-linecap="round"/>
        <circle cx="16" cy="16" r="2.2" fill="${p.accent}"/>
      </g>`;
      break;
    }
    case 'precision': {
      body = `<g${filterAttr} opacity="${p.opacity}">
        <circle cx="16" cy="16" r="7.5" fill="none" stroke="${p.strokeColor}" stroke-width="${config.highVisibility ? 2.4 : 1.5}" stroke-opacity="0.85"/>
        <path d="M16 4v7M16 21v7M4 16h7M21 16h7" fill="none" stroke="${p.bodyFill}" stroke-width="${config.highVisibility ? 2.6 : 1.8}" stroke-linecap="round"/>
        <circle cx="16" cy="16" r="1.8" fill="${p.accent}"/>
      </g>`;
      break;
    }
    case 'move': {
      body = `<g${filterAttr} opacity="${p.opacity}">
        <path d="M16 5l-3.4 3.4M16 5l3.4 3.4M16 27l-3.4-3.4M16 27l3.4-3.4M5 16l3.4-3.4M5 16l3.4 3.4M27 16l-3.4-3.4M27 16l-3.4 3.4M16 5v22M5 16h22" fill="none" stroke="${p.strokeColor}" stroke-width="${config.highVisibility ? 3.8 : 2.8}" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M16 5l-3.4 3.4M16 5l3.4 3.4M16 27l-3.4-3.4M16 27l3.4-3.4M5 16l3.4-3.4M5 16l3.4 3.4M27 16l-3.4-3.4M27 16l-3.4 3.4M16 5v22M5 16h22" fill="none" stroke="${p.bodyFill}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
      </g>`;
      break;
    }
    case 'horizontal': {
      body = `<g${filterAttr} opacity="${p.opacity}">
        <path d="M5 16l4.2-4.2M5 16l4.2 4.2M27 16l-4.2-4.2M27 16l-4.2 4.2M5.5 16h21" fill="none" stroke="${p.strokeColor}" stroke-width="${config.highVisibility ? 4.2 : 3.2}" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M5 16l4.2-4.2M5 16l4.2 4.2M27 16l-4.2-4.2M27 16l-4.2 4.2M5.5 16h21" fill="none" stroke="${p.bodyFill}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      </g>`;
      break;
    }
    case 'vertical': {
      body = `<g${filterAttr} opacity="${p.opacity}">
        <path d="M16 5l-4.2 4.2M16 5l4.2 4.2M16 27l-4.2-4.2M16 27l4.2-4.2M16 5.5v21" fill="none" stroke="${p.strokeColor}" stroke-width="${config.highVisibility ? 4.2 : 3.2}" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M16 5l-4.2 4.2M16 5l4.2 4.2M16 27l-4.2-4.2M16 27l4.2-4.2M16 5.5v21" fill="none" stroke="${p.bodyFill}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      </g>`;
      break;
    }
    case 'diagonal': {
      body = `<g${filterAttr} opacity="${p.opacity}">
        <path d="M7.5 7.5h5.8M7.5 7.5v5.8M24.5 24.5h-5.8M24.5 24.5v-5.8M8 8l16 16" fill="none" stroke="${p.strokeColor}" stroke-width="${config.highVisibility ? 4.2 : 3.2}" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M7.5 7.5h5.8M7.5 7.5v5.8M24.5 24.5h-5.8M24.5 24.5v-5.8M8 8l16 16" fill="none" stroke="${p.bodyFill}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      </g>`;
      break;
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 32 32">${defs}${body}</svg>`;
}

export function encodeSvgDataUri(svg: string): string {
  const compact = svg.replace(/\s*\n\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
  return `data:image/svg+xml;utf8,${encodeURIComponent(compact)}`;
}

export function generateCursorAsset(
  config: CursorConfig,
  state: CursorStateId,
): GeneratedCursorAsset {
  const size = Math.max(16, Math.min(48, Math.round(config.size)));
  const svg = buildCursorSvg(config, state);
  const dataUri = encodeSvgDataUri(svg);
  const [hotspotX, hotspotY] = getHotspot(state, size);
  const fallback = CURSOR_FALLBACKS[state];
  return {
    svg,
    dataUri,
    cssValue: `url("${dataUri}") ${hotspotX} ${hotspotY}, ${fallback}`,
    hotspotX,
    hotspotY,
    size,
    fallback,
  };
}

export function generateAllCursorCssVars(
  config: CursorConfig,
): Record<string, string> {
  return {
    '--orbit-cursor-default': generateCursorAsset(config, 'default').cssValue,
    '--orbit-cursor-link': generateCursorAsset(config, 'link').cssValue,
    '--orbit-cursor-button': generateCursorAsset(config, 'link').cssValue,
    '--orbit-cursor-text': generateCursorAsset(config, 'text').cssValue,
    '--orbit-cursor-busy': generateCursorAsset(config, 'busy').cssValue,
    '--orbit-cursor-working': generateCursorAsset(config, 'working').cssValue,
    '--orbit-cursor-precision': generateCursorAsset(config, 'precision').cssValue,
    '--orbit-cursor-move': generateCursorAsset(config, 'move').cssValue,
    '--orbit-cursor-horizontal': generateCursorAsset(config, 'horizontal').cssValue,
    '--orbit-cursor-vertical': generateCursorAsset(config, 'vertical').cssValue,
    '--orbit-cursor-diagonal': generateCursorAsset(config, 'diagonal').cssValue,
  };
}

export function applyCursorConfigToDocument(config: CursorConfig): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  const root = document.documentElement;
  const vars = generateAllCursorCssVars(config);
  for (const [key, value] of Object.entries(vars)) {
    root.style.setProperty(key, value);
  }
}
