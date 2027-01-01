import { useEffect, useRef } from 'react';
import {
  getSingularityActivityMeta,
  getSingularityPresetMeta,
  type SingularityActivityState,
  type SingularityConfig,
} from '../../types/desktopCustomization.ts';

interface Particle {
  angle: number;
  radiusRatio: number;
  speed: number;
  size: number;
  alpha: number;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean;
  const num = Number.parseInt(full, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

function buildParticles(count: number): Particle[] {
  const list: Particle[] = [];
  for (let i = 0; i < count; i += 1) {
    // Deterministic distribution so re-renders never flicker.
    const seed = (i * 9301 + 49297) % 233280;
    const t = seed / 233280;
    const seed2 = (i * 4231 + 17293) % 233280;
    const t2 = seed2 / 233280;
    list.push({
      angle: t * Math.PI * 2,
      radiusRatio: 0.42 + t2 * 0.48,
      speed: 0.45 + (i % 7) * 0.14,
      size: 0.9 + (i % 3) * 0.65,
      alpha: 0.25 + t * 0.55,
    });
  }
  return list;
}

export interface SingularityCanvasProps {
  config: SingularityConfig;
  activityState?: SingularityActivityState;
  width: number;
  height: number;
  paused?: boolean;
  interactive?: boolean;
  className?: string;
}

/**
 * Lightweight 2D Canvas renderer for the ORBIT Singularity black hole and accretion disk.
 * Stops `requestAnimationFrame` completely when `paused`, `config.pauseAnimation`,
 * or `document.hidden` is true so idle CPU remains at 0%.
 */
export function SingularityCanvas({
  config,
  activityState,
  width,
  height,
  paused = false,
  interactive = true,
  className,
}: SingularityCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef<{ x: number; y: number; active: boolean }>({
    x: 0.5,
    y: 0.5,
    active: false,
  });
  const rippleRef = useRef<{ startedAt: number } | null>(null);
  const phaseRef = useRef(0);

  const effectiveActivity =
    activityState ?? config.previewActivityState ?? 'idle';
  const shouldPause = paused || config.pauseAnimation;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const preset = getSingularityPresetMeta(config.preset);
    const activity = getSingularityActivityMeta(effectiveActivity);
    const particleCount = config.ecoMode
      ? 14
      : Math.max(12, Math.round(16 + (config.visualEffects / 100) * 34));
    const particles = buildParticles(particleCount);
    const baseOpacity = Math.max(0.22, 1 - (config.transparency / 100) * 0.72);
    const diskStrength = config.accretionDiskIntensity / 100;
    const glowStrength = config.glowIntensity / 100;
    const fxStrength = config.visualEffects / 100;
    const speedFactor = 0.2 + (config.animationSpeed / 100) * 1.4;
    const activeTint =
      config.activityAwareness && effectiveActivity !== 'idle'
        ? activity.tintHex
        : preset.palette.diskInnerHex;

    let rafId: number | null = null;
    let lastFrameTs = 0;
    const frameIntervalMs = config.ecoMode ? 50 : 16;

    function drawFrame(ts: number) {
      if (!ctx) return;
      const cx = width / 2;
      const cy = height / 2;
      const baseRadius = Math.min(width, height) * 0.18;

      const proximityBoost =
        interactive && config.enableInteraction && config.cursorProximity && pointerRef.current.active
          ? 0.28
          : 0;
      const shiftX =
        interactive && config.enableInteraction && config.cursorProximity && pointerRef.current.active
          ? (pointerRef.current.x - 0.5) * 10
          : 0;
      const shiftY =
        interactive && config.enableInteraction && config.cursorProximity && pointerRef.current.active
          ? (pointerRef.current.y - 0.5) * 8
          : 0;

      ctx.clearRect(0, 0, width, height);
      ctx.save();
      ctx.globalAlpha = baseOpacity;
      ctx.translate(cx + shiftX, cy + shiftY);

      // Outer gravitational halo
      const haloRadius = baseRadius * (2.4 + glowStrength * 1.3 + proximityBoost * 0.4);
      const haloGrad = ctx.createRadialGradient(0, 0, baseRadius * 0.85, 0, 0, haloRadius);
      haloGrad.addColorStop(
        0,
        hexToRgba(activeTint, (0.28 + glowStrength * 0.35 + proximityBoost * 0.18) * (0.65 + diskStrength * 0.35)),
      );
      haloGrad.addColorStop(
        0.42,
        hexToRgba(preset.palette.diskOuterHex, (0.14 + glowStrength * 0.18) * diskStrength),
      );
      haloGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      ctx.arc(0, 0, haloRadius, 0, Math.PI * 2);
      ctx.fill();

      // Rear tilted accretion disk arcs
      const diskTilt = -0.34;
      ctx.save();
      ctx.rotate(diskTilt);

      const diskRx = baseRadius * (2.25 + diskStrength * 0.75);
      const diskRy = baseRadius * (0.56 + fxStrength * 0.18);

      const diskGrad = ctx.createRadialGradient(0, 0, baseRadius * 0.78, 0, 0, diskRx);
      diskGrad.addColorStop(0, hexToRgba(preset.palette.ringHex, 0.72 * diskStrength));
      diskGrad.addColorStop(0.28, hexToRgba(activeTint, 0.62 * diskStrength));
      diskGrad.addColorStop(0.65, hexToRgba(preset.palette.diskOuterHex, 0.32 * diskStrength));
      diskGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');

      ctx.strokeStyle = diskGrad;
      ctx.lineWidth = baseRadius * (0.24 + diskStrength * 0.18);
      ctx.beginPath();
      ctx.ellipse(0, 0, diskRx * 0.72, diskRy * 0.85, 0, Math.PI, Math.PI * 2);
      ctx.stroke();

      // Subtle swirling dust bands
      if (!config.ecoMode) {
        for (let b = 0; b < 3; b += 1) {
          const factor = 0.58 + b * 0.18;
          ctx.strokeStyle = hexToRgba(
            b === 0 ? activeTint : preset.palette.diskOuterHex,
            (0.26 - b * 0.06) * diskStrength,
          );
          ctx.lineWidth = Math.max(1, baseRadius * (0.055 - b * 0.01));
          ctx.beginPath();
          ctx.ellipse(
            0,
            0,
            diskRx * factor,
            diskRy * factor,
            0,
            phaseRef.current * (0.4 + b * 0.12),
            phaseRef.current * (0.4 + b * 0.12) + Math.PI * 1.45,
          );
          ctx.stroke();
        }
      }

      // Orbiting particles
      for (const p of particles) {
        const ang = p.angle + phaseRef.current * p.speed;
        const px = Math.cos(ang) * diskRx * p.radiusRatio;
        const py = Math.sin(ang) * diskRy * p.radiusRatio;
        if (py > 0) continue; // draw back half behind core
        ctx.fillStyle = hexToRgba(
          config.activityAwareness && effectiveActivity !== 'idle'
            ? activity.tintHex
            : preset.palette.particleHex,
          p.alpha * (0.4 + fxStrength * 0.6),
        );
        ctx.beginPath();
        ctx.arc(px, py, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Vertical gravitational lensing crescent
      ctx.strokeStyle = hexToRgba(
        preset.palette.ringHex,
        (0.2 + glowStrength * 0.35) * diskStrength,
      );
      ctx.lineWidth = Math.max(1.2, baseRadius * 0.075);
      ctx.beginPath();
      ctx.arc(0, 0, baseRadius * 1.12, -Math.PI * 0.85, -Math.PI * 0.15);
      ctx.stroke();

      // Event horizon core
      const coreGrad = ctx.createRadialGradient(
        -baseRadius * 0.16,
        -baseRadius * 0.16,
        baseRadius * 0.1,
        0,
        0,
        baseRadius,
      );
      coreGrad.addColorStop(0, preset.palette.coreHex);
      coreGrad.addColorStop(0.86, preset.palette.coreHex);
      coreGrad.addColorStop(1, hexToRgba(activeTint, 0.32));
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(0, 0, baseRadius, 0, Math.PI * 2);
      ctx.fill();

      // Photon ring
      ctx.strokeStyle = hexToRgba(
        preset.palette.ringHex,
        0.55 + glowStrength * 0.35 + proximityBoost * 0.15,
      );
      ctx.lineWidth = Math.max(1.4, baseRadius * (0.065 + glowStrength * 0.03));
      ctx.beginPath();
      ctx.arc(0, 0, baseRadius * 1.02, 0, Math.PI * 2);
      ctx.stroke();

      // Foreground half of accretion disk
      ctx.save();
      ctx.rotate(diskTilt);
      ctx.strokeStyle = diskGrad;
      ctx.lineWidth = baseRadius * (0.28 + diskStrength * 0.2);
      ctx.beginPath();
      ctx.ellipse(0, 0, diskRx * 0.72, diskRy * 0.85, 0, 0, Math.PI);
      ctx.stroke();

      // Foreground particles
      for (const p of particles) {
        const ang = p.angle + phaseRef.current * p.speed;
        const px = Math.cos(ang) * diskRx * p.radiusRatio;
        const py = Math.sin(ang) * diskRy * p.radiusRatio;
        if (py <= 0) continue;
        ctx.fillStyle = hexToRgba(
          config.activityAwareness && effectiveActivity !== 'idle'
            ? activity.tintHex
            : preset.palette.particleHex,
          p.alpha * (0.5 + fxStrength * 0.5),
        );
        ctx.beginPath();
        ctx.arc(px, py, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Click ripple effect
      if (rippleRef.current && config.enableInteraction && config.clickResponse) {
        const age = (ts - rippleRef.current.startedAt) / 720;
        if (age >= 0 && age < 1) {
          const r = baseRadius * (1.05 + age * 1.85);
          ctx.strokeStyle = hexToRgba(activeTint, (1 - age) * 0.7);
          ctx.lineWidth = Math.max(1, 2.4 * (1 - age));
          ctx.beginPath();
          ctx.arc(0, 0, r, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          rippleRef.current = null;
        }
      }

      ctx.restore();
    }

    // Draw initial static frame immediately (handles paused state cleanly).
    drawFrame(performance.now());

    if (shouldPause) {
      return undefined;
    }

    function loop(ts: number) {
      if (document.hidden) {
        rafId = null;
        return;
      }
      if (lastFrameTs === 0 || ts - lastFrameTs >= frameIntervalMs) {
        const dtSec = lastFrameTs === 0 ? 0.016 : Math.min(0.1, (ts - lastFrameTs) / 1000);
        phaseRef.current += dtSec * speedFactor;
        lastFrameTs = ts;
        drawFrame(ts);
      }
      rafId = window.requestAnimationFrame(loop);
    }

    function handleVisibilityChange() {
      if (document.hidden) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else if (rafId === null && !shouldPause) {
        lastFrameTs = 0;
        rafId = window.requestAnimationFrame(loop);
      }
    }

    rafId = window.requestAnimationFrame(loop);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [
    config,
    effectiveActivity,
    width,
    height,
    shouldPause,
    interactive,
  ]);

  function handlePointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!interactive || !config.enableInteraction || !config.cursorProximity) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    pointerRef.current = {
      x: (event.clientX - rect.left) / rect.width,
      y: (event.clientY - rect.top) / rect.height,
      active: true,
    };
  }

  function handlePointerLeave() {
    pointerRef.current.active = false;
  }

  function handleClick() {
    if (!interactive || !config.enableInteraction || !config.clickResponse) return;
    rippleRef.current = { startedAt: performance.now() };
  }

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onClick={handleClick}
      aria-label="ORBIT Singularity visual preview"
      className={className}
      style={{ width: `${width}px`, height: `${height}px` }}
    />
  );
}
