/** A chart as plain data, stored with its sheet. Whatever is absent is worked out from the cells. */

export type ChartType = 'scatter' | 'line' | 'column' | 'bar' | 'histogram' | 'pie';
export type PointShape = 'circle' | 'square' | 'triangle' | 'diamond' | 'cross' | 'plus';
export type TrendType = 'linear' | 'polynomial' | 'exponential' | 'power' | 'logarithmic';
export type LegendPlace = 'top' | 'bottom' | 'right' | 'inside' | 'none';

export interface Trendline {
  type: TrendType;
  /** Of a polynomial, 2 to 6. */
  degree?: number;
  equation: boolean;
  rSquared: boolean;
}

export type ErrorBars = { type: 'constant' | 'percent'; value: number } | { type: 'cells'; source: string };

export interface ChartSeries {
  /** Like every reference in a chart, a formula: "=$B$1:$B$10". Without a sheet name it means the chart's own sheet. */
  values: string;
  name?: string;
  color?: string;
  shape?: PointShape;
  /** Width of a point in pixels; 0 hides the points. */
  pointSize?: number;
  /** Joins the points; the default for line charts only. */
  joined?: boolean;
  labels?: boolean;
  trend?: Trendline;
  xError?: ErrorBars;
  yError?: ErrorBars;
}

export interface ChartAxis {
  /** Empty for no title. */
  title?: string;
  min?: number;
  max?: number;
  log?: boolean;
  hideGrid?: boolean;
}

export interface Chart {
  id: string;
  type: ChartType;
  /** The cell under the top left corner, and how far into it the corner is. */
  row: number;
  col: number;
  dx: number;
  dy: number;
  width: number;
  height: number;
  /** The x values of a scatter chart, or the names of the categories. null counts 1, 2, 3… */
  labels: string | null;
  /** The first cell of each range is its heading. */
  headings: boolean;
  series: readonly ChartSeries[];
  /** Empty for no title. */
  title?: string;
  subtitle?: string;
  xAxis: ChartAxis;
  yAxis: ChartAxis;
  legend?: LegendPlace;
  stacked?: boolean;
  /** Spaces numbers evenly on a line chart, as if they were names. */
  textLabels?: boolean;
  /** Width of the groups of a histogram. */
  bucket?: number;
  /** Turns a pie into a ring. */
  hole?: boolean;
}

export const CHART_WIDTH = 560;
export const CHART_HEIGHT = 350;
export const MIN_CHART_WIDTH = 160;
export const MIN_CHART_HEIGHT = 120;
