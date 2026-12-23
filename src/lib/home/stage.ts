// The size every home page picture is drawn at. The ink line enters and leaves each
// one at the same height, so neighbours join into a single line at any screen size.

export const STAGE_W = 320;
export const STAGE_H = 180;
export const LINE_Y = 110;

export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
