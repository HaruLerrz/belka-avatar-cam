import {frameRect, type FrameView} from './frame-view.js';

export interface SceneSize {readonly width:number; readonly height:number}
export interface FrameMotion {
  readonly generation:number;
  readonly revision:number;
  readonly from:FrameView;
  readonly to:FrameView;
  readonly startedAt:number;
  readonly duration:number;
}

// Use the same monotonic clock as the clip player. Even at 4 fps there is an
// intermediate sample. Direct manipulation never goes through this easing.
export const SHOT_SECONDS = 0.5;

export function sampleFrame(motion:FrameMotion, seconds:number):FrameView {
  if (!motion.duration || seconds >= motion.startedAt + motion.duration) return motion.to;
  if (seconds <= motion.startedAt) return motion.from;
  const t = (seconds - motion.startedAt) / motion.duration;
  const u = t * t * (3 - 2 * t);
  const mix = (a:number, b:number) => a + (b - a) * u;
  // Interpolate rectangle edges (width is proportional to 1 / zoom).
  // This keeps even two edge-aligned crops on the edge throughout the move.
  return {
    cx:mix(motion.from.cx, motion.to.cx),
    cy:mix(motion.from.cy, motion.to.cy),
    zoom:Math.max(1, Math.min(3, 1 / mix(1 / motion.from.zoom, 1 / motion.to.zoom)))
  };
}

export function replaceFrame(previous:FrameMotion, to:FrameView, seconds:number, smooth:boolean):FrameMotion {
  return {generation:previous.generation, revision:previous.revision + 1,
    from:smooth ? sampleFrame(previous, seconds) : to, to, startedAt:seconds,
    duration:smooth ? SHOT_SECONDS : 0};
}

export function newerFrame(value:FrameMotion, previous?:FrameMotion):boolean {
  return !previous || value.generation > previous.generation ||
    (value.generation === previous.generation && value.revision > previous.revision);
}

export function checkedView(size:SceneSize, value:unknown):FrameView {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 3 ||
      !['cx','cy','zoom'].every(k => Object.hasOwn(value,k))) throw Error('請重新選擇取景位置。');
  return frameRect(size.width, size.height, value as FrameView).view;
}

const clamp = (v:number, min=0, max=1) => Math.max(min, Math.min(max,v));

// Coordinates reported by the controller are fractions of its whole image,
// not of the crop. Only this local view has a horizontal reflection.
export function mirroredFrame(size:SceneSize, view:FrameView) {
  const r = frameRect(size.width, size.height, view);
  return {
    left:clamp(1 - (r.x + r.width) / size.width), top:r.y / size.height,
    width:r.width / size.width, height:r.height / size.height,
    horizontal:r.width < size.width - 1e-7, vertical:r.height < size.height - 1e-7
  };
}

export function dragFrame(size:SceneSize, anchor:FrameView, dx:number, dy:number):FrameView {
  return frameRect(size.width, size.height, {
    cx:clamp(anchor.cx - dx), cy:clamp(anchor.cy + dy), zoom:anchor.zoom
  }).view;
}

export type FrameDirection = 'left'|'right'|'up'|'down';
export function stepFrame(size:SceneSize, view:FrameView, direction:FrameDirection, fast=false):FrameView {
  const step = (fast ? 0.04 : 0.01) / view.zoom;
  return dragFrame(size, view, direction === 'right' ? step : direction === 'left' ? -step : 0,
    direction === 'down' ? step : direction === 'up' ? -step : 0);
}

export function zoomFrame(size:SceneSize, view:FrameView, delta:number):FrameView {
  const zoom = clamp(Math.round((view.zoom + delta) * 100) / 100, 1, 3);
  return frameRect(size.width, size.height, {...view, zoom}).view;
}
