export {
  DesktopCustomizationTab,
  type DesktopCustomizationSubTab,
} from './DesktopCustomizationTab.tsx';
export { CursorStudioSubTab } from './CursorStudioSubTab.tsx';
export { OrbitSingularitySubTab } from './OrbitSingularitySubTab.tsx';
export { SingularityCanvas } from './SingularityCanvas.tsx';
export { SingularityCompanion } from './SingularityCompanion.tsx';
export {
  applyCursorConfigToDocument,
  buildCursorSvg,
  encodeSvgDataUri,
  generateAllCursorCssVars,
  generateCursorAsset,
  type GeneratedCursorAsset,
} from './cursorEngine.ts';
