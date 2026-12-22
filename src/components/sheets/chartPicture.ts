/** Chart pictures: their colours, and saving one as a PNG file. */
import { readChart } from '../../lib/sheets/chartData';
import { autoTitles, buildScene, sceneSvg } from '../../lib/sheets/chartScene';
import type { ChartTheme, MeasureText } from '../../lib/sheets/chartScene';
import type { Chart } from '../../lib/sheets/chartTypes';
import type { Session } from '../../lib/sheets/session';
import { onDark, textOn } from './colors';
import { saveBlob } from './transfer';

// Both rows were checked for colour-blind readers, in this order, on their own background.
export const LIGHT: ChartTheme = {
  surface: '#ffffff', text: '#1f1f1f', muted: '#575b5f', grid: '#e4e6e8', axis: '#a9aeb4',
  series: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
  adapt: (color) => color, on: textOn,
};
export const DARK: ChartTheme = {
  surface: '#17191c', text: '#e8eaed', muted: '#b4bac0', grid: '#2e3237', axis: '#6a7178',
  series: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
  adapt: (color) => onDark(color, '#17191c'), on: textOn,
};

let context: CanvasRenderingContext2D | null = null;
export const measureChart: MeasureText = (text, size, bold) => {
  context ??= document.createElement('canvas').getContext('2d')!;
  context.font = `${bold ? '700 ' : ''}${size}px Arial, "Liberation Sans", Helvetica, sans-serif`;
  return context.measureText(text).width;
};

/** The chart on white, whatever the theme, for paper and for reports. */
export const chartSvg = (session: Session, chart: Chart): string =>
  sceneSvg(buildScene(chart, readChart(session.engine, session.activeSheetId, chart), LIGHT, measureChart), LIGHT.surface);

/** Twice the size on screen, so it stays sharp in a report. */
const PIXEL_RATIO = 2;

export const downloadChart = async (session: Session, chart: Chart): Promise<void> => {
  const url = URL.createObjectURL(new Blob([chartSvg(session, chart)], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = chart.width * PIXEL_RATIO;
    canvas.height = chart.height * PIXEL_RATIO;
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('No picture');
    const title = chart.title ?? autoTitles(chart, readChart(session.engine, session.activeSheetId, chart)).title;
    saveBlob(`${title || 'Chart'}.png`, blob);
  } catch {
    session.say('This browser could not make a picture of the chart.');
  } finally {
    URL.revokeObjectURL(url);
  }
};
