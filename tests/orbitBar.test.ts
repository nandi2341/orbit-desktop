import { describe, expect, it } from 'vitest';
import {
  clampVolumePercent,
  formatOrbitBarDate,
  formatOrbitBarTime,
  formatPresetDuration,
  isEditableEventTarget,
  isOrbitBarToggleShortcut,
  ORBIT_BAR_FOCUS_PRESETS,
} from '../src/features/orbit-bar/orbitBarHelpers.ts';

describe('orbit bar helpers and shortcut guards', () => {
  it('formats focus preset durations consistently', () => {
    expect(ORBIT_BAR_FOCUS_PRESETS).toEqual([25, 45, 60]);
    expect(formatPresetDuration(25)).toBe('25:00');
    expect(formatPresetDuration(45)).toBe('45:00');
    expect(formatPresetDuration(60)).toBe('60:00');
    expect(formatPresetDuration(5)).toBe('05:00');
    expect(formatPresetDuration(-10)).toBe('00:00');
  });

  it('formats orbit bar clock and short date cleanly', () => {
    const sample = new Date(2026, 11, 22, 12, 47);
    expect(formatOrbitBarTime(sample)).toBe('12:47');
    expect(formatOrbitBarDate(sample)).toBe('Tue, December 22');

    const earlyMorning = new Date(2026, 11, 22, 8, 5);
    expect(formatOrbitBarTime(earlyMorning)).toBe('08:05');
  });

  it('clamps preview volume percent to integer range 0–100', () => {
    expect(clampVolumePercent(-12)).toBe(0);
    expect(clampVolumePercent(64.6)).toBe(65);
    expect(clampVolumePercent(150)).toBe(100);
    expect(clampVolumePercent(Number.NaN)).toBe(0);
  });

  it('matches Ctrl+K / Cmd+K and rejects conflicting modifier combinations', () => {
    expect(
      isOrbitBarToggleShortcut({
        key: 'k',
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        shiftKey: false,
      }),
    ).toBe(true);
    expect(
      isOrbitBarToggleShortcut({
        key: 'K',
        ctrlKey: false,
        metaKey: true,
        altKey: false,
        shiftKey: false,
      }),
    ).toBe(true);
    expect(
      isOrbitBarToggleShortcut({
        key: 'k',
        ctrlKey: true,
        metaKey: false,
        altKey: true,
        shiftKey: false,
      }),
    ).toBe(false);
    expect(
      isOrbitBarToggleShortcut({
        key: 'k',
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        shiftKey: true,
      }),
    ).toBe(false);
    expect(
      isOrbitBarToggleShortcut({
        key: ' ',
        ctrlKey: false,
        metaKey: false,
        altKey: true,
        shiftKey: false,
      }),
    ).toBe(false);
  });

  it('identifies editable targets so shortcuts do not hijack typing', () => {
    expect(isEditableEventTarget({ tagName: 'INPUT' } as unknown as EventTarget)).toBe(true);
    expect(isEditableEventTarget({ tagName: 'textarea' } as unknown as EventTarget)).toBe(true);
    expect(isEditableEventTarget({ tagName: 'SELECT' } as unknown as EventTarget)).toBe(true);
    expect(
      isEditableEventTarget({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget),
    ).toBe(true);
    expect(isEditableEventTarget({ tagName: 'BUTTON' } as unknown as EventTarget)).toBe(false);
    expect(isEditableEventTarget(null)).toBe(false);
  });
});
