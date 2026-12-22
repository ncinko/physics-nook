import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Cable, PanelRight, Plus, X } from 'lucide-react';
import { type PlotPin, type PlotSeries } from '../kinematics/videoAnalysis/AnalysisPlot';
import { downloadBlob, savePlotWithCaption } from '../kinematics/videoAnalysis/exportPlot';
import { trackColor, trackShape } from '../kinematics/videoAnalysis/trackColors';
import { Button } from '../shared/InlineControls';
import { openInSheets, openMotionLesson, type OpenResult } from '../sheets/openInSheets';
import GuidePanel from './GuidePanel';
import { useLabGuide } from './useLabGuide';
import { GUIDE_NOTES, type LabState } from '../../lib/sensors/guide';
import { RUN_SECONDS, sampleRun } from '../../lib/sensors/sampleRuns';
import AnalysisStrip from './AnalysisStrip';
import ConnectionControl from './ConnectionControl';
import Divider from './Divider';
import PlotFrame from './PlotFrame';
import RecordControls from './RecordControls';
import RunPicker from './RunPicker';
import SensorTile from './SensorTile';
import { ToolButton } from './toolbar';
import { baseId, isDerived, velocity, withDerived } from '../../lib/sensors/derived';
import {
  DEFAULT_LAYOUT,
  LAYOUT_STORAGE_KEY,
  dragDivider,
  parseLayout,
  plotHeight,
  withSensorsWidth,
  type LabLayout,
} from '../../lib/sensors/layout';
import { MAX_PLOTS, nextPlot, shownIds, toggled, type PlotSpec } from '../../lib/sensors/plots';
import MenuBar, { type MenuDef } from './MenuBar';
import './sensorLab.css';
import { copyText } from '../../utils/clipboard';
import { boundsOf, clampWindow, type AxisRange } from '../../lib/sensors/axis';
import {
  computeFit,
  integrate,
  sampleFit,
  seriesStats,
  type FitKind,
} from '../../lib/sensors/analysis';
import {
  FORCE_GAIN_STORAGE_KEY,
  calibrateForce,
  readStoredGain,
} from '../../lib/sensors/forceCalibration';
import { DEFAULT_RATE_HZ, IDLE_PERIOD_S, rateChoices } from '../../lib/sensors/rates';
import { convertValue, type Scale } from '../../lib/sensors/units';
import { serializeSensorRuns, type ExportLayout } from '../../lib/sensors/export';
import { sheetTable } from '../../lib/sensors/sheetTable';
import { SHEETS_NAME } from '../../lib/sheets/appName';
import { isProbeSupported, runHardwareProbe } from '../../lib/sensors/hardwareProbe';
import { SENSOR_LABS, findLab, resolveLab } from '../../lib/sensors/labs';
import {
  createRecorder,
  nextRunLabel,
  tareOffset,
  type Recorder,
  type TriggerMode,
} from '../../lib/sensors/recording';
import type { SensorSource, SensorSourceStatus } from '../../lib/sensors/source';
import { createSimulatedSource } from '../../lib/sensors/simulatedSource';
import { createWebUsbSensorSource } from '../../lib/sensors/webUsbSource';
import type { SensorChannel, SensorRun, TimeRange } from '../../lib/sensors/types';

const STORAGE_KEY = 'physics-nook-sensor-lab-runs-v1';
const MAX_RUNS = 12;
const LIVE_WINDOW_S = 10;
const LIVE_REFRESH_MS = 100;
const MAX_PLOT_POINTS = 700;
/** Beside the guide, graphs narrower than this hide the readings. */
const GUIDE_WIDTH = 320;
const LEAST_PLOT_WIDTH = 480;
/** The margin the plot adds around automatic bounds, so shared time axes match. */
const paddedRange = ({ min, max }: AxisRange): AxisRange => {
  const pad = (max - min || 1) * 0.06;
  return { min: min - pad, max: max + pad };
};
const MAX_LIVE_SAMPLES = 12000;

type Mode = 'explore' | 'analyze';

const gainKey = (id: string) => `${FORCE_GAIN_STORAGE_KEY}-${id}`;

const FORCE_CHANNEL_IDS = ['ch1', 'ch2', 'ch3'];

const loadRuns = (): SensorRun[] => {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(parsed) ? (parsed as SensorRun[]) : [];
  } catch {
    return [];
  }
};

const saveRuns = (runs: SensorRun[]) => {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(runs));
  } catch {
    /* storage full or blocked: runs simply do not persist */
  }
};

const decimate = <T,>(items: T[]): T[] => {
  if (items.length <= MAX_PLOT_POINTS) return items;
  const stride = Math.ceil(items.length / MAX_PLOT_POINTS);
  return items.filter((_, index) => index % stride === 0);
};

const fmt = (value: number | null | undefined, digits = 3) =>
  value === null || value === undefined || !Number.isFinite(value) ? '—' : value.toFixed(digits);

export default function SensorLab() {
  const sourceRef = useRef<SensorSource | null>(null);
  const recorderRef = useRef<Recorder | null>(null);
  const liveRef = useRef<{ t: number[]; v: Record<string, number[]> }>({ t: [], v: {} });
  const latestRef = useRef<Record<string, number>>({});
  const offsetsRef = useRef<Record<string, number>>({});
  /** Slope corrections by channel id, applied after the zero offset. */
  const gainsRef = useRef<Record<string, number>>({});
  /** Channels whose chosen unit differs from the one the source emits. */
  const convertRef = useRef<Record<string, { from: Scale; to: Scale }>>({});
  /** The source's channels, to tell which ones a sensor swap replaced. */
  const channelsRef = useRef<SensorChannel[]>([]);
  const plotsRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  /** Stream time at which the guide's current step opened. */
  const stepFromRef = useRef<{ step: string | null; t: number }>({ step: null, t: 0 });
  /** Sizes when a divider was picked up. */
  const dragRef = useRef({ width: 0, heights: [] as number[], total: 1, trade: false });
  /** The fit a loaded lab starts its analysis with, read when a run finishes. */
  const labFitRef = useRef<FitKind>('none');
  /** Stream time at which the current recording began; null when not recording. */
  const recStartRef = useRef<number | null>(null);
  /** Stream time at which the current recording triggered. */
  const firedAtRef = useRef<number | null>(null);

  /** Latest source status, readable inside the connect routine's awaits. */
  const statusRef = useRef<SensorSourceStatus>({ kind: 'idle', message: 'Not connected' });
  const [status, setStatus] = useState<SensorSourceStatus>({ kind: 'idle', message: 'Not connected' });
  const [channels, setChannels] = useState<SensorChannel[]>([]);
  const [channelId, setChannelId] = useState<string>('');
  const [runs, setRuns] = useState<SensorRun[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [duration, setDuration] = useState('manual');
  const [rateHz, setRateHz] = useState(String(DEFAULT_RATE_HZ));
  /** Between pressing Collect and the stream running at the chosen rate. */
  const [starting, setStarting] = useState(false);
  const [triggerMode, setTriggerMode] = useState<TriggerMode>('immediate');
  const [triggerLevel, setTriggerLevel] = useState('1');
  /** The sensor a trigger watches; null follows the graph. */
  const [triggerId, setTriggerId] = useState<string | null>(null);
  const [overlay, setOverlay] = useState(false);
  const [plots, setPlots] = useState<PlotSpec[]>([{ key: 1, show: null }]);
  /** The graph being analyzed, and the one a lab sets up. */
  const [activeKey, setActiveKey] = useState(1);
  const [mode, setMode] = useState<Mode>('explore');
  const [fitRange, setFitRange] = useState<TimeRange | null>(null);
  const [fitKind, setFitKind] = useState<FitKind>('none');
  /** Pinned points by plot key. */
  const [pins, setPins] = useState<Record<number, PlotPin[]>>({});
  const [xRange, setXRange] = useState<AxisRange | null>(null);
  /** Fixed vertical ranges by plot key; absent means automatic. */
  const [yRanges, setYRanges] = useState<Record<number, AxisRange | null>>({});
  const [exportLayout, setExportLayout] = useState<ExportLayout>('wide');
  const [layout, setLayout] = useState<LabLayout>(DEFAULT_LAYOUT);
  const [sentRunId, setSentRunId] = useState<string | null>(null);
  /** Set by the readings button while the guide is open, until the next step. */
  const [readingsChoice, setReadingsChoice] = useState<boolean | null>(null);
  const [hasRoom, setHasRoom] = useState(true);
  const [labId, setLabId] = useState<string | null>(null);
  const [notice, setNotice] = useState<ReactNode>(null);
  const [, setTick] = useState(0);
  const [probing, setProbing] = useState(false);
  /** Force Plate calibration by channel id; each plate has its own slope. */
  const [units, setUnits] = useState<Record<string, string>>({});
  const [forceGains, setForceGains] = useState<Record<string, number>>({});
  const [probeProgress, setProbeProgress] = useState('');
  const [probeText, setProbeText] = useState<string | null>(null);

  useEffect(() => {
    setRuns(loadRuns());
    try {
      setLayout(parseLayout(window.localStorage.getItem(LAYOUT_STORAGE_KEY)));
      setForceGains(
        Object.fromEntries(
          FORCE_CHANNEL_IDS.map((id) => [id, readStoredGain(window.localStorage.getItem(gainKey(id)))]),
        ),
      );
    } catch {
      /* storage blocked: start uncalibrated */
    }
    setLoaded(true);
  }, []);
  useEffect(() => {
    if (loaded) saveRuns(runs);
  }, [runs, loaded]);
  useEffect(() => {
    if (!loaded) return;
    try {
      window.localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(layout));
    } catch {
      /* storage blocked: the sizes last until the page closes */
    }
  }, [layout, loaded]);

  useEffect(() => {
    // Pins are points on one particular view of one run.
    setPins({});
  }, [activeRunId, overlay]);

  // The run extent, so a zoomed view can be turned into an analysis window.
  const runExtent = (): AxisRange | null =>
    activeRun ? { min: activeRun.t[0] ?? 0, max: activeRun.t[activeRun.t.length - 1] ?? 1 } : null;

  const enterAnalyze = () => {
    const extent = runExtent();
    // Start the window on what is on screen, so the handles are reachable.
    if (xRange && extent) setFitRange(clampWindow(xRange, extent));
    setMode('analyze');
  };

  useEffect(() => {
    // Zooming time while analysing moves the window with the view.
    const extent = runExtent();
    if (analyzing && xRange && extent) setFitRange(clampWindow(xRange, extent));
    // Only a change of the zoom should move the window.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [xRange]);

  const activeRun = runs.find((run) => run.id === activeRunId) ?? null;
  // Connected sensors in their chosen units.
  const liveChannels = channels.map((entry) => {
    const scale = entry.scales?.find((candidate) => candidate.unit === units[entry.id]);
    return scale ? { ...entry, unit: scale.unit } : entry;
  });
  // A saved run is read by its own channels, whatever is plugged in now.
  const viewChannels = withDerived(activeRun && !overlay ? activeRun.channels : liveChannels);
  const activePlot = plots.find((plot) => plot.key === activeKey) ?? plots[0];
  const activeShown = shownIds(activePlot, viewChannels, channelId);
  const channel =
    viewChannels.find((entry) => entry.id === (activeShown.includes(channelId) ? channelId : activeShown[0])) ??
    null;
  /** The measured sensor that a recording triggers on. */
  const triggerChannel =
    liveChannels.find((entry) => entry.id === triggerId) ??
    liveChannels.find((entry) => entry.id === baseId(channel?.id ?? '')) ?? liveChannels[0] ?? null;

  /** Changes what a graph shows; its range and pins belonged to the old data. */
  const showOn = (key: number, show: string[]) => {
    setPlots((current) => current.map((plot) => (plot.key === key ? { ...plot, show } : plot)));
    setYRanges((current) => ({ ...current, [key]: null }));
    setPins((current) => ({ ...current, [key]: [] }));
  };
  const connected = status.kind === 'ready' || status.kind === 'streaming';
  /** A real interface is identifying its sensors; the stream has not begun. */
  const linking = status.kind === 'connecting';
  const canAnalyze = activeRun !== null && !overlay;
  const analyzing = mode === 'analyze' && canAnalyze;

  const finishRecording = useCallback(() => {
    const recorder = recorderRef.current;
    if (!recorder) return;
    recorderRef.current = null;
    recStartRef.current = null;
    setRecording(false);
    void sourceRef.current?.collect(null);
    setRuns((previous) => {
      const run = recorder.finish(nextRunLabel(previous), `run-${Date.now()}`, Date.now());
      if (run.t.length === 0) {
        setNotice('No samples were recorded. If a trigger was set, the signal never crossed its level.');
        return previous;
      }
      setNotice(null);
      setActiveRunId(run.id);
      setFitRange(null);
      setFitKind(labFitRef.current);
      return [...previous, run].slice(-MAX_RUNS);
    });
  }, []);

  const connectSource = async (source: SensorSource) => {
    await sourceRef.current?.disconnect();
    sourceRef.current = source;
    // Whatever channels the last source announced belong to it, not this one.
    setChannels([]);
    setUnits({});
    channelsRef.current = [];
    convertRef.current = {};
    statusRef.current = { kind: 'idle', message: '' };
    source.onStatus((next) => {
      statusRef.current = next;
      setStatus(next);
    });
    source.subscribeChannels((next) => {
      // A swapped sensor restarts the stream: end any recording, drop the live
      // buffer, and forget the zero and unit of ports that now hold something else.
      if (recorderRef.current) finishRecording();
      const kept = new Set(
        next
          .filter((entry) => channelsRef.current.some((old) => old.id === entry.id && old.name === entry.name))
          .map((entry) => entry.id),
      );
      channelsRef.current.forEach((old) => {
        if (kept.has(old.id)) return;
        delete offsetsRef.current[old.id];
        delete convertRef.current[old.id];
      });
      setUnits((current) => Object.fromEntries(Object.entries(current).filter(([id]) => kept.has(id))));
      channelsRef.current = next;
      liveRef.current = { t: [], v: {} };
      latestRef.current = {};
      setChannels(next);
      setChannelId((current) => (next.some((entry) => entry.id === current) ? current : (next[0]?.id ?? '')));
    });
    source.subscribe((sample) => {
      const live = liveRef.current;
      live.t.push(sample.t);
      Object.entries(sample.channels).forEach(([id, raw]) => {
        const unit = convertRef.current[id];
        const inUnit = unit ? convertValue(raw, unit.from, unit.to) : raw;
        const value = (inUnit - (offsetsRef.current[id] ?? 0)) * (gainsRef.current[id] ?? 1);
        latestRef.current[id] = value;
        (live.v[id] ??= []).push(value);
      });
      // While recording, keep everything since the run began so the live plot
      // can show it growing; otherwise only a sliding window.
      const isRecording = recStartRef.current !== null;
      while (
        live.t.length > 0 &&
        (isRecording ? live.t.length > MAX_LIVE_SAMPLES : sample.t - live.t[0] > LIVE_WINDOW_S)
      ) {
        live.t.shift();
        Object.values(live.v).forEach((series) => series.shift());
      }
      const recorder = recorderRef.current;
      if (recorder) {
        recorder.push({
          t: sample.t,
          channels: Object.fromEntries(
            Object.keys(sample.channels).map((id) => [id, latestRef.current[id]]),
          ),
        });
        if (recorder.triggered()) firedAtRef.current ??= sample.t;
        if (recorder.finished()) finishRecording();
      }
    });
    liveRef.current = { t: [], v: {} };
    latestRef.current = {};
    // Zero offsets are per channel id, and ids like "dig1" can name a different
    // sensor on the next connection.
    offsetsRef.current = {};
    await source.connect();
    // A refused picker, a wrong device or a failed claim reports itself through
    // the status; starting anyway would overwrite that message.
    if (statusRef.current.kind !== 'ready') return;
    await source.start(IDLE_PERIOD_S);
  };
  const connectSimulated = () => connectSource(createSimulatedSource());
  const connectLabQuest = () => connectSource(createWebUsbSensorSource());

  const disconnect = async () => {
    if (recorderRef.current) finishRecording();
    await sourceRef.current?.disconnect();
    sourceRef.current = null;
    setChannels([]);
    channelsRef.current = [];
  };

  useEffect(() => () => void sourceRef.current?.disconnect(), []);

  // The stream is not routed through React state: the plot refreshes on a timer.
  useEffect(() => {
    if (!connected) return undefined;
    const id = window.setInterval(() => setTick((value) => value + 1), LIVE_REFRESH_MS);
    return () => window.clearInterval(id);
  }, [connected]);

  const startRecording = async () => {
    const source = sourceRef.current;
    if (!triggerChannel || !source) return;
    setStarting(true);
    await source.collect(1 / Number(rate));
    setStarting(false);
    if (sourceRef.current !== source || statusRef.current.kind === 'error') return;
    const level = Number.parseFloat(triggerLevel);
    recorderRef.current = createRecorder({
      channels: liveChannels,
      trigger: {
        mode: Number.isFinite(level) ? triggerMode : 'immediate',
        channelId: triggerChannel.id,
        level: Number.isFinite(level) ? level : 0,
      },
      preTriggerSeconds: 0.5,
      durationSeconds: duration === 'manual' ? null : Number(duration),
    });
    firedAtRef.current = null;
    const liveT = liveRef.current.t;
    recStartRef.current = liveT.length > 0 ? liveT[liveT.length - 1] : 0;
    // Collecting always returns to the quiet live view, so the run draws as it grows.
    setActiveRunId(null);
    setOverlay(false);
    setMode('explore');
    setFitRange(null);
    setPins({});
    setRecording(true);
    setNotice(null);
  };

  const rates = rateChoices(sourceRef.current?.isReal === true && liveChannels.some((entry) => entry.quantity === 'Position'));
  const rate = rates.includes(Number(rateHz)) ? rateHz : String(rates[rates.length - 1]);

  // Refs, not state, feed the stream; keep them in step with the stored gains.
  gainsRef.current = forceGains;

  const clearLive = () => {
    liveRef.current = { t: [], v: {} };
    latestRef.current = {};
  };

  const applyForceGain = (id: string, gain: number) => {
    // Buffered readings carry the old gain; drop them so Zero cannot mix the two.
    clearLive();
    gainsRef.current = { ...forceGains, [id]: gain };
    setForceGains(gainsRef.current);
    try {
      window.localStorage.setItem(gainKey(id), String(gain));
    } catch {
      /* storage blocked: the calibration lasts until the page closes */
    }
  };

  /** The mean over the last `seconds` of live readings, at least one of them. */
  const recentMean = (id: string, seconds: number) => {
    const { t, v } = liveRef.current;
    const from = (t[t.length - 1] ?? 0) - seconds;
    const recent = (v[id] ?? []).filter((_, index) => t[index] > from);
    return recent.some(Number.isFinite) ? tareOffset(recent) : Number.NaN;
  };

  const calibrate = (entry: SensorChannel, massKg: number): string => {
    // The calibration is solved in newtons; the card may be showing pounds.
    const shown = entry.scales?.find((scale) => scale.unit === entry.unit);
    const newtons = entry.scales?.find((scale) => scale.unit === 'N');
    const toNewtons = shown && newtons ? newtons.b / shown.b : 1;
    const result = calibrateForce(recentMean(entry.id, 1) * toNewtons, massKg, forceGains[entry.id] ?? 1);
    if (!result.ok) return result.message;
    applyForceGain(entry.id, result.gain);
    return 'Calibrated and saved in this browser.';
  };

  const tare = (id: string) => {
    const mean = recentMean(id, 0.5);
    if (!Number.isFinite(mean)) return;
    // Live values already have the old offset removed; add it back.
    offsetsRef.current[id] = (offsetsRef.current[id] ?? 0) + mean / (gainsRef.current[id] ?? 1);
  };

  const chooseUnit = (id: string, unit: string) => {
    const scales = channels.find((entry) => entry.id === id)?.scales;
    const to = scales?.find((scale) => scale.unit === unit);
    if (!scales || !to) return;
    const from = scales[0];
    const previous = convertRef.current[id]?.to ?? from;
    // The zero is a reading in the old unit; carry it across.
    if (offsetsRef.current[id] !== undefined) {
      offsetsRef.current[id] = convertValue(offsetsRef.current[id], previous, to);
    }
    convertRef.current[id] = { from, to };
    setUnits((current) => ({ ...current, [id]: unit }));
    clearLive();
    setYRanges({});
  };

  const showLive = () => {
    setActiveRunId(null);
    setOverlay(false);
    setFitRange(null);
    setFitKind('none');
  };
  const showRun = (id: string) => {
    setActiveRunId(id);
    setOverlay(false);
    setFitRange(null);
    setFitKind('none');
  };

  const channelIndex = (run: SensorRun, id: string) => run.channels.findIndex((c) => c.id === id);

  // --- plotting -------------------------------------------------------------
  /** A channel's values along a saved run, or null if the run lacks its sensor. */
  const runValues = (run: SensorRun, id: string): number[] | null => {
    const index = channelIndex(run, baseId(id));
    if (index === -1) return null;
    return isDerived(id) ? velocity(run.t, run.values[index]) : run.values[index];
  };

  const analysisY = useMemo(
    () => (activeRun && channel ? runValues(activeRun, channel.id) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeRun, channel?.id],
  );

  const windowRange: TimeRange | null = activeRun
    ? (fitRange ?? { min: 0, max: activeRun.t[activeRun.t.length - 1] ?? 1 })
    : null;

  const fitSummary = useMemo(
    () =>
      analyzing && activeRun && analysisY && windowRange && channel
        ? computeFit(fitKind, activeRun.t, analysisY, windowRange, { x: 't', y: channel.quantity })
        : null,
    // windowRange is derived from fitRange and activeRun.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [analyzing, activeRun, analysisY, fitRange, fitKind, channel?.id, channel?.unit],
  );
  const fitCurve = fitSummary && windowRange ? sampleFit(fitSummary, windowRange) : null;

  const buildSeries = (ids: readonly string[]): PlotSeries[] => {
    // A channel keeps its colour and marker on every graph it appears on.
    const chosen = viewChannels
      .map((entry, order) => ({ entry, order }))
      .filter(({ entry }) => ids.includes(entry.id));
    const styled = (order: number) => ({ color: trackColor(order), shape: trackShape(order) });
    if (!activeRun && !overlay) {
      const live = liveRef.current;
      const origin = recStartRef.current;
      return chosen.map(({ entry, order }) => {
        const measured = live.v[baseId(entry.id)] ?? [];
        const y = isDerived(entry.id) ? velocity(live.t, measured) : measured;
        const points = live.t
          .map((t, i) => ({ x: origin === null ? t : t - origin, y: y[i], sigmaX: null, sigmaY: null }))
          .filter((point) => Number.isFinite(point.y) && (origin === null || point.x >= 0));
        return {
          key: `live-${entry.id}`,
          label: `${entry.name} (live)`,
          ...styled(order),
          points: decimate(points),
        };
      });
    }
    const shown = overlay ? runs : activeRun ? [activeRun] : [];
    return shown
      .flatMap((run) =>
        chosen.flatMap(({ entry, order }) => {
          const values = runValues(run, entry.id);
          return values ? [{ run, entry, order, values }] : [];
        }),
      )
      .map(({ run, entry, order, values }, index) => ({
        key: `${run.id}-${entry.id}`,
        label: chosen.length > 1 ? `${run.label}, ${entry.name}` : run.label,
        ...styled(overlay ? index : order),
        // A NaN is a dropout (an echo out of range): leave a gap, not a point.
        points: decimate(
          run.t
            .map((x, i) => ({ x, y: values[i], sigmaX: null, sigmaY: null }))
            .filter((point) => Number.isFinite(point.y)),
        ),
        faded: false,
      }));
  };

  const axisNames = (ids: readonly string[]) => {
    const names = viewChannels
      .filter((entry) => ids.includes(entry.id))
      .map((entry) => `${entry.quantity} (${entry.unit})`);
    return [...new Set(names)].join(', ') || 'Choose data';
  };

  // Not memoised: the live branch reads refs and must follow every tick render.
  const graphs = plots.map((plot) => {
    const ids = shownIds(plot, viewChannels, channelId);
    return { plot, ids, series: buildSeries(ids), yLabel: axisNames(ids) };
  });
  const allPoints = graphs.flatMap((graph) => graph.series.flatMap((entry) => entry.points));
  // One time axis for every graph, so events line up down the page.
  const autoX = boundsOf(allPoints.map((point) => point.x)) ?? { min: 0, max: 1 };
  const shownX = xRange ?? autoX;
  const sharedX = xRange ?? (graphs.length > 1 ? paddedRange(autoX) : null);

  const stats =
    analyzing && activeRun && analysisY ? seriesStats(activeRun.t, analysisY, windowRange) : null;
  const area =
    analyzing && activeRun && analysisY ? integrate(activeRun.t, analysisY, windowRange) : null;

  const viewingLive = activeRunId === null && !overlay;

  const formatHover = (ids: readonly string[]) => (point: PlotPin) => {
    // The series key ends in the channel id; the longest match is the channel.
    const entry = viewChannels
      .filter((candidate) => point.seriesKey.endsWith(`-${candidate.id}`))
      .sort((a, b) => b.id.length - a.id.length)[0];
    const prefix = overlay || ids.length > 1 ? `${point.seriesLabel}: ` : '';
    return `${prefix}t = ${fmt(point.x)} s · ${entry?.quantity ?? 'value'} = ${fmt(point.y)} ${entry?.unit ?? ''}`.trim();
  };

  // --- export ---------------------------------------------------------------
  const exportRuns = overlay || !activeRun ? runs : [activeRun];
  const exportScope = overlay || !activeRun ? 'All runs' : activeRun.label;
  const download = () => {
    const text = serializeSensorRuns(exportRuns, { delimiter: ',', layout: exportLayout });
    downloadBlob(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }), 'sensor-lab.csv');
  };
  const copy = async () => {
    const ok = await copyText(serializeSensorRuns(exportRuns, { delimiter: '\t', layout: exportLayout }));
    setNotice(ok ? 'Copied. Paste into a spreadsheet.' : 'The browser blocked copying.');
  };
  const reportOpened = (result: OpenResult, title: string) => {
    if (result.kind === 'opened') setNotice(null);
    else if (result.kind === 'failed') setNotice(result.message);
    else {
      setNotice(
        <>
          The browser blocked the new tab.{' '}
          <a
            href={result.href}
            target="_blank"
            rel="noopener"
            className="text-[var(--accent-blue)] underline underline-offset-2"
            onClick={() => setNotice(null)}
          >
            Open {title} in {SHEETS_NAME}
          </a>
        </>,
      );
    }
  };
  const openSheet = async (table: ReturnType<typeof sheetTable>) => reportOpened(await openInSheets(table), table.title);
  const savePlot = async (svg: SVGSVGElement, yLabel: string, fit: typeof fitSummary) => {
    try {
      await savePlotWithCaption(
        svg,
        {
          title: `Sensor Lab: ${overlay ? 'all runs' : (activeRun?.label ?? 'live')}`,
          captionLines: [yLabel, ...(fit ? [`${fit.equation} (R² = ${fmt(fit.rSquared, 4)})`] : [])],
        },
        'sensor-lab-plot.png',
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not save the plot.');
    }
  };

  // --- layout ---------------------------------------------------------------
  const heights = graphs.map((_, index) => plotHeight(layout, index, graphs.length));

  const startColumnDrag = () => {
    dragRef.current.width = layout.sensorsShown ? layout.sensorsWidth : 0;
  };
  const startPlotDrag = () => {
    const box = plotsRef.current;
    // Fullscreen on a wide screen fits the graphs to its height, so they trade.
    const trade =
      box?.closest('.simulation-shell')?.matches(':fullscreen, .is-fallback-fullscreen') === true &&
      window.matchMedia('(min-width: 64rem)').matches;
    const total = heights.reduce((sum, height) => sum + height, 0);
    const frames = trade ? Array.from(box?.querySelectorAll<HTMLElement>('.sensor-lab-frame') ?? []) : [];
    dragRef.current = {
      ...dragRef.current,
      heights: trade ? frames.map((frame) => frame.offsetHeight) : heights,
      total,
      trade,
    };
  };
  const dragPlot = (index: number, delta: number) => {
    const { heights: from, total, trade } = dragRef.current;
    const next = dragDivider(from, index, delta, trade);
    // Heights measured on a full screen are kept as shares of the page's own.
    const scale = trade ? total / from.reduce((sum, height) => sum + height, 0) : 1;
    setLayout((current) => ({ ...current, heights: next.map((height) => height * scale) }));
  };
  const toggleSensors = () => setLayout((current) => ({ ...current, sensorsShown: !current.sensorsShown }));

  const addPlot = () => {
    // Pin down what the others show, so adding one changes none of them.
    setPlots([
      ...plots.map((plot) => ({ ...plot, show: shownIds(plot, viewChannels, channelId) })),
      nextPlot(plots, viewChannels, channelId),
    ]);
  };
  const removePlot = (key: number, index: number) => {
    if (key === activePlot.key) setMode('explore');
    setPlots((current) => current.filter((plot) => plot.key !== key));
    setLayout((current) => ({ ...current, heights: current.heights.filter((_, other) => other !== index) }));
  };

  // --- pre-built labs -------------------------------------------------------
  const activeLab = labId ? findLab(labId) : null;
  const labSetup = activeLab ? resolveLab(activeLab, liveChannels) : null;

  const loadLab = (id: string) => {
    const lab = findLab(id);
    if (!lab) return;
    const setup = resolveLab(lab, liveChannels);
    if (guide.run) guide.close();
    setLabId(id);
    labFitRef.current = setup.fit;
    setDuration(setup.duration);
    setTriggerMode(setup.triggerMode);
    setTriggerLevel(setup.triggerLevel);
    setTriggerId(null);
    if (setup.channelId) {
      setChannelId(setup.channelId);
      showOn(activePlot.key, [setup.channelId]);
    }
    // A lab starts from the live graph, with nothing carried over from before.
    if (connected) showLive();
    setMode('explore');
    setNotice(null);
  };

  const closeLab = () => {
    setLabId(null);
    labFitRef.current = 'none';
  };

  useEffect(() => {
    // Sensors that arrive after a lab was loaded should land on its graph.
    if (!labId) return;
    const lab = findLab(labId);
    const target = lab ? resolveLab(lab, liveChannels).channelId : null;
    if (target) {
      setChannelId(target);
      showOn(activePlot.key, [target]);
    }
    // Only a change in what is connected should re-pick the channel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channels]);

  // --- guided lab -----------------------------------------------------------
  const positionChannel = viewChannels.find((entry) => entry.quantity === 'Position' && entry.unit === 'm') ?? null;
  const velocityId = viewChannels.find((entry) => isDerived(entry.id) && baseId(entry.id) === positionChannel?.id)?.id;
  const livePosition = liveChannels.find((entry) => entry.quantity === 'Position');
  const guideRun = useMemo(() => {
    const index = activeRun?.channels.findIndex((entry) => entry.quantity === 'Position') ?? -1;
    return activeRun && index !== -1 ? { id: activeRun.id, t: activeRun.t, x: activeRun.values[index] } : null;
  }, [activeRun]);

  /** Live positions since the guide's step opened. */
  const liveSince = (step: string | null): LabState['live'] => {
    const { t, v } = liveRef.current;
    const last = t[t.length - 1] ?? 0;
    // The clock starts again when a sensor is swapped or the rate changes.
    if (stepFromRef.current.step !== step) stepFromRef.current = { step, t: last };
    else if (last < stepFromRef.current.t) stepFromRef.current.t = -1;
    const x = (livePosition && v[livePosition.id]) ?? [];
    const kept = t.flatMap((time, index) => (time > stepFromRef.current.t && index < x.length ? [index] : []));
    return { t: kept.map((index) => t[index]), x: kept.map((index) => x[index]) };
  };

  const showGraphs = (count: 1 | 2) => {
    if (!positionChannel) return;
    const shows = (id: string | undefined) => plots.some((plot) => id && shownIds(plot, viewChannels, channelId).includes(id));
    if (shows(positionChannel.id) && (count === 1 || shows(velocityId))) return;
    setPlots([
      { key: 1, show: [positionChannel.id] },
      ...(count === 2 && velocityId ? [{ key: 2, show: [velocityId] }] : []),
    ]);
    setChannelId(positionChannel.id);
    setActiveKey(1);
    setMode('explore');
    setYRanges({});
    setPins({});
  };

  const guideStepRef = useRef<string | null>(null);
  const guide = useLabGuide({
    rootRef,
    isLoaded: loaded,
    positionId: positionChannel?.id ?? null,
    state: {
      connection: linking
        ? 'linking'
        : status.kind === 'error'
          ? 'error'
          : !connected
            ? 'off'
            : livePosition
              ? 'ready'
              : status.kind === 'streaming' ? 'empty' : 'linking',
      isSimulated: connected && sourceRef.current?.isReal === false,
      supportsUsb: typeof navigator !== 'undefined' && 'usb' in navigator,
      live: guideStepRef.current === 'reading' || guideStepRef.current === 'ramp' ? liveSince(guideStepRef.current) : { t: [], x: [] },
      elapsed: recording && recStartRef.current !== null
        ? Math.max(0, (liveRef.current.t[liveRef.current.t.length - 1] ?? 0) - recStartRef.current)
        : null,
      run: recording ? null : guideRun,
      graphs: graphs.map(({ ids }) => viewChannels.filter((entry) => ids.includes(entry.id)).map((entry) => entry.quantity)),
      analysis: analyzing && channel && windowRange
        ? {
            quantity: channel.quantity,
            window: windowRange,
            fit: fitKind,
            slope: fitSummary?.kind === 'linear' ? fitSummary.coefficients[1] : null,
          }
        : null,
      sentRunId,
    },
    controls: {
      closeLab,
      reset: () => {
        setPlots([{ key: 1, show: positionChannel ? [positionChannel.id] : null }]);
        setActiveKey(1);
        setXRange(null);
        setYRanges({});
        setSentRunId(null);
        if (connected) showLive();
      },
      setScene: (scene) => sourceRef.current?.setScene?.(scene),
      prepareRecording: (motion) => {
        setDuration(RUN_SECONDS[motion]);
        setRateHz(String(DEFAULT_RATE_HZ));
        setTriggerMode('immediate');
      },
      showLive: () => {
        if (!recording) showLive();
      },
      showRun: (id) => {
        if (!runs.some((run) => run.id === id)) return false;
        if (id !== activeRunId || overlay) showRun(id);
        return true;
      },
      showSample: (motion) => {
        const sample = sampleRun(motion, livePosition, Date.now());
        if (recording) finishRecording();
        setRuns((previous) => [...previous.filter((run) => run.id !== sample.id), sample].slice(-MAX_RUNS));
        showRun(sample.id);
        return sample.id;
      },
      setGraphs: showGraphs,
      analyze: (range, fit) => {
        const plot = plots.find((entry) => velocityId && shownIds(entry, viewChannels, channelId).includes(velocityId));
        if (!plot || !velocityId) return;
        setActiveKey(plot.key);
        setChannelId(velocityId);
        setMode('analyze');
        setFitRange(range);
        if (fit) setFitKind(fit);
      },
    },
  });
  const guideStep = guide.run?.step ?? null;
  guideStepRef.current = guideStep?.id ?? null;

  // The page holds the equipment and steps of every lab, and shows those of the open one.
  const notesId = guide.run ? GUIDE_NOTES : labId;
  useEffect(() => {
    document.querySelectorAll<HTMLElement>('[data-lab-notes]').forEach((notes) => {
      notes.hidden = notes.dataset.labNotes !== notesId;
    });
  }, [notesId]);
  const showNotes = async () => {
    const block = rootRef.current?.closest('[data-simulation-block]');
    if (document.fullscreenElement || block?.classList.contains('is-fallback-fullscreen')) {
      block?.querySelector<HTMLElement>('[data-simulation-fullscreen-toggle]')?.click();
      // The graphs take a moment to go back to their size on the page.
      await new Promise((resolve) => window.setTimeout(resolve, 250));
    }
    document.querySelector(`[data-lab-notes="${notesId}"]`)?.scrollIntoView();
  };

  /** The guide's last step goes on in the lesson; anywhere else the button makes a sheet. */
  const openInterval = async () => {
    if (!activeRun) return;
    if (guideStep?.id !== 'sheets' || !guideRun || !windowRange) {
      await openSheet(sheetTable([activeRun], windowRange));
      return;
    }
    const inside = guideRun.t.flatMap((time, index) => (time >= windowRange.min && time <= windowRange.max ? [index] : []));
    const result = await openMotionLesson({
      t: inside.map((index) => guideRun.t[index]),
      position: inside.map((index) => guideRun.x[index]),
      labAcceleration: fitSummary?.kind === 'linear' ? fitSummary.coefficients[1] : undefined,
    });
    reportOpened(result, 'your run');
    if (result.kind !== 'failed') setSentRunId(guideRun.id);
  };

  useEffect(() => setReadingsChoice(null), [guideStep?.id]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    // Below this width the readings are above the graphs and take nothing from them.
    const wide = window.matchMedia('(min-width: 64rem)');
    const measure = () => setHasRoom(!wide.matches || root.clientWidth - GUIDE_WIDTH - layout.sensorsWidth - 60 >= LEAST_PLOT_WIDTH);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, [layout.sensorsWidth]);

  const readingsShown = guide.run
    ? (readingsChoice ?? (guideStep?.setup.readings === true || (layout.sensorsShown && hasRoom)))
    : layout.sensorsShown;
  const showSensors = connected && readingsShown;
  const toggleReadings = () => (guide.run ? setReadingsChoice(!readingsShown) : toggleSensors());

  // --- menus ----------------------------------------------------------------
  const hasZoom = xRange !== null || Object.values(yRanges).some(Boolean);
  const menus: MenuDef[] = [
    {
      id: 'labs',
      label: 'Labs',
      entries: [
        {
          type: 'item',
          id: 'guide',
          label: 'Guided lab: walk and roll',
          detail: 'Learn to use a Motion Detector, one step at a time.',
          checked: guide.run !== null,
          disabled: recording,
          onSelect: () => (guide.run ? guide.close() : guide.start()),
        },
        { type: 'separator' },
        ...SENSOR_LABS.map((lab) => ({
          type: 'item' as const,
          id: lab.id,
          label: lab.title,
          detail: lab.summary,
          checked: lab.id === labId,
          disabled: recording,
          onSelect: () => loadLab(lab.id),
        })),
        { type: 'separator' },
        {
          type: 'item',
          id: 'free-play',
          label: 'Free play',
          detail: recording ? 'Finish recording first.' : 'Close the lab and keep the settings.',
          disabled: (labId === null && !guide.run) || recording,
          onSelect: () => (guide.run ? guide.close() : closeLab()),
        },
      ],
    },
    {
      id: 'view',
      label: 'View',
      entries: [
        {
          type: 'item',
          id: 'sensors',
          label: 'Sensor readings',
          detail: 'Drag the edge of the readings to resize them.',
          checked: readingsShown,
          kind: 'checkbox',
          onSelect: toggleReadings,
        },
        { type: 'separator' },
        {
          type: 'item',
          id: 'reset-zoom',
          label: 'Autoscale all axes',
          disabled: !hasZoom,
          onSelect: () => {
            setXRange(null);
            setYRanges({});
          },
        },
        {
          type: 'item',
          id: 'reset-layout',
          label: 'Reset layout',
          detail: 'Puts every size back to where it started.',
          onSelect: () => setLayout((current) => ({ ...DEFAULT_LAYOUT, marks: current.marks })),
        },
      ],
    },
    {
      id: 'export',
      label: 'Export',
      entries: [
        { type: 'heading', label: `Data: ${exportScope}` },
        {
          type: 'item',
          id: 'csv',
          label: 'Download CSV',
          disabled: exportRuns.length === 0,
          onSelect: download,
        },
        {
          type: 'item',
          id: 'copy',
          label: 'Copy for spreadsheet',
          disabled: exportRuns.length === 0,
          onSelect: () => void copy(),
        },
        {
          type: 'item',
          id: 'sheets',
          label: `Open in ${SHEETS_NAME}`,
          disabled: exportRuns.length === 0,
          onSelect: () => void openSheet(sheetTable(exportRuns)),
        },
        { type: 'separator' },
        { type: 'heading', label: 'CSV and copy layout' },
        {
          type: 'item',
          id: 'layout-wide',
          label: 'Columns per run',
          checked: exportLayout === 'wide',
          onSelect: () => setExportLayout('wide'),
        },
        {
          type: 'item',
          id: 'layout-long',
          label: 'One row per sample',
          checked: exportLayout === 'long',
          onSelect: () => setExportLayout('long'),
        },
      ],
    },
  ];

  const supportsUsb = typeof navigator !== 'undefined' && 'usb' in navigator;
  const probe = async () => {
    setProbing(true);
    setProbeText(null);
    try {
      setProbeText(await runHardwareProbe(setProbeProgress));
    } catch (error) {
      setProbeText(`The probe failed: ${String(error)}`);
    } finally {
      setProbing(false);
    }
  };

  const report = sourceRef.current?.report;
  const copyLog = async () =>
    setNotice((await copyText(report?.() ?? '')) ? 'Connection log copied.' : 'The browser blocked copying.');
  const hasGraphs = connected || runs.length > 0;
  const liveT = liveRef.current.t;
  const elapsed =
    firedAtRef.current === null ? null : Math.max(0, (liveT[liveT.length - 1] ?? 0) - firedAtRef.current);

  return (
    <div ref={rootRef} className="sensor-lab-root not-prose flex flex-col text-[var(--text-primary)]">
      <div className="sensor-lab-toolbar flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-[var(--grid-line)] bg-[var(--surface-elevated)] px-3 py-1.5">
        <MenuBar label="Sensor Lab menus" menus={menus} className="-ml-1" />
        <ConnectionControl
          source={connected ? (sourceRef.current?.isReal ? 'LabQuest' : 'Simulated') : null}
          linking={linking}
          message={status.message}
          onDisconnect={() => void disconnect()}
          onCopyLog={report ? () => void copyLog() : undefined}
          probe={
            supportsUsb && isProbeSupported()
              ? {
                  running: probing,
                  progress: probeProgress,
                  text: probeText,
                  onRun: () => void probe(),
                  onCopy: async () =>
                    setNotice(
                      (await copyText(probeText ?? '')) ? 'Probe output copied.' : 'The browser blocked copying.',
                    ),
                }
              : undefined
          }
        />
        <div className="ml-auto flex flex-wrap items-center gap-x-1 gap-y-1">
          {hasGraphs ? (
            <>
              {plots.length < MAX_PLOTS && viewChannels.length > 0 ? (
                <ToolButton data-lab-part="add-plot" onClick={addPlot} aria-label="Add plot" title="Add plot">
                  <Plus aria-hidden="true" className="h-4 w-4" />
                  <span className="hidden sm:inline">Add plot</span>
                </ToolButton>
              ) : null}
              <RunPicker
                runs={runs}
                shown={overlay ? 'all' : activeRunId}
                live={connected}
                disabled={recording}
                onShow={(shown) => {
                  if (shown === 'all') setOverlay(true);
                  else if (shown === null) showLive();
                  else showRun(shown);
                }}
                onDelete={(id) => {
                  setRuns((previous) => previous.filter((run) => run.id !== id));
                  if (id === activeRunId) setActiveRunId(null);
                  if (runs.length <= 2) setOverlay(false);
                }}
              />
            </>
          ) : null}
          {connected && triggerChannel ? (
            <RecordControls
              recording={recording}
              starting={starting}
              elapsed={elapsed}
              onCollect={() => void startRecording()}
              onStop={finishRecording}
              rate={rate}
              rates={rates}
              onRate={setRateHz}
              duration={duration}
              onDuration={setDuration}
              triggerMode={triggerMode}
              onTriggerMode={setTriggerMode}
              triggerLevel={triggerLevel}
              onTriggerLevel={setTriggerLevel}
              channels={liveChannels}
              triggerChannel={triggerChannel}
              onTriggerChannel={setTriggerId}
            />
          ) : null}
          {connected ? (
            <ToolButton
              aria-pressed={readingsShown}
              aria-label="Sensor readings"
              title={readingsShown ? 'Hide sensor readings' : 'Show sensor readings'}
              onClick={toggleReadings}
            >
              <PanelRight aria-hidden="true" className="h-4 w-4" />
            </ToolButton>
          ) : null}
        </div>
      </div>

      <div className="sensor-lab-main">
      {guide.run ? <GuidePanel guide={guide} onShowNotes={() => void showNotes()} /> : null}
      <div className="sensor-lab-work">
      {/* Announced always; on screen only when there is something to act on or wait for. */}
      <p
        role="status"
        className={connected && !notice ? 'sr-only' : 'type-supporting m-0 px-4 pt-3 empty:hidden'}
      >
        {notice ?? (probing ? probeProgress : connected || linking || status.kind === 'error' ? status.message : '')}
        {status.kind === 'error' && report ? (
          <button
            type="button"
            className="ml-2 text-[var(--accent-blue)] underline underline-offset-2"
            onClick={() => void copyLog()}
          >
            Copy connection log
          </button>
        ) : null}
      </p>

      {activeLab && labSetup ? (
        <section
          aria-label={`Lab: ${activeLab.title}`}
          className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b border-[var(--grid-line)] px-4 py-1.5"
        >
          <span className="font-semibold">{activeLab.title}</span>
          <button
            type="button"
            className="text-sm text-[var(--accent-blue)] underline underline-offset-2"
            onClick={() => void showNotes()}
          >
            Equipment and steps
          </button>
          {labSetup.missing.length > 0 ? (
            <span role="status" className="type-supporting">
              Needs {labSetup.missing.join(' and ')}.
            </span>
          ) : null}
          <ToolButton aria-label="Close lab" title="Close lab" className="ml-auto" onClick={closeLab}>
            <X aria-hidden="true" className="h-4 w-4" />
          </ToolButton>
        </section>
      ) : null}

      {!connected && !linking ? (
        <div
          className={`flex flex-wrap items-center gap-2 px-4 pt-3 ${
            hasGraphs ? '' : 'min-h-[24rem] flex-1 content-center justify-center'
          }`}
        >
          {guide.run ? null : (
            <Button onClick={guide.start} disabled={probing}>
              {guide.hasPlace() ? 'Continue the guided lab' : 'Start the guided lab'}
            </Button>
          )}
          {supportsUsb ? (
            <Button
              data-lab-part="connect"
              variant={guide.run ? 'primary' : 'secondary'}
              onClick={() => void connectLabQuest()}
              disabled={probing}
            >
              <Cable aria-hidden="true" className="mr-1.5 inline h-4 w-4 align-text-bottom" />
              Connect LabQuest
            </Button>
          ) : null}
          <Button
            data-lab-part="simulated"
            variant={supportsUsb || !guide.run ? 'secondary' : 'primary'}
            onClick={() => void connectSimulated()}
            disabled={probing}
          >
            Use simulated sensors
          </Button>
          {!supportsUsb ? <span className="type-supporting">A LabQuest needs Chrome or Edge.</span> : null}
        </div>
      ) : null}

      <div
        hidden={!hasGraphs}
        className={hasGraphs ? 'sensor-lab-body p-3 sm:p-4' : ''}
        style={{ '--sensors-width': `${layout.sensorsWidth}px` } as CSSProperties}
      >
        {hasGraphs ? (
          <div ref={plotsRef} className="sensor-lab-plots flex min-w-0 flex-1 flex-col">
            {graphs.map(({ plot, ids, series, yLabel }, index) => {
              const analyzed = analyzing && plot.key === activePlot.key;
              const range = yRanges[plot.key] ?? null;
              const autoY = boundsOf(series.flatMap((entry) => entry.points).map((point) => point.y));
              const last = index === graphs.length - 1;
              return (
                <Fragment key={plot.key}>
                  <PlotFrame
                    number={index + 1}
                    height={heights[index]}
                    channels={viewChannels}
                    shown={ids}
                    onToggle={(id) => showOn(plot.key, toggled(ids, id))}
                    series={series}
                    yLabel={yLabel}
                    xRange={sharedX}
                    viewX={shownX}
                    viewY={range ?? autoY ?? { min: 0, max: 1 }}
                    xManual={xRange !== null}
                    onXRange={setXRange}
                    yRange={range}
                    onYRange={(next) => setYRanges((current) => ({ ...current, [plot.key]: next }))}
                    pins={pins[plot.key] ?? []}
                    onPins={
                      viewingLive ? undefined : (next) => setPins((current) => ({ ...current, [plot.key]: next }))
                    }
                    formatHover={formatHover(ids)}
                    marks={plot.marks ?? layout.marks}
                    onMarks={(marks) => {
                      // The choice carries to new graphs but leaves the others as they are.
                      setPlots((current) =>
                        current.map((other) => ({
                          ...other,
                          marks: other.key === plot.key ? marks : (other.marks ?? layout.marks),
                        })),
                      );
                      setLayout((current) => ({ ...current, marks }));
                    }}
                    analyzing={analyzed}
                    analyzeBlocked={
                      !canAnalyze ? 'Record or choose a single run first' : ids.length === 0 ? 'Nothing is plotted' : null
                    }
                    onAnalyze={() => {
                      if (analyzed) {
                        setMode('explore');
                        return;
                      }
                      setActiveKey(plot.key);
                      enterAnalyze();
                    }}
                    fitRange={analyzed ? windowRange : null}
                    onFitRange={setFitRange}
                    fitCurve={analyzed ? fitCurve : null}
                    onSaveImage={(svg) => void savePlot(svg, yLabel, analyzed ? fitSummary : null)}
                    onRemove={graphs.length > 1 ? () => removePlot(plot.key, index) : undefined}
                    emptyMessage={
                      connected ? 'Waiting for data.' : 'Choose a saved run above, or connect sensors.'
                    }
                  >
                    {analyzed && channel && windowRange ? (
                      <AnalysisStrip
                        channels={viewChannels.filter((entry) => ids.includes(entry.id))}
                        channel={channel}
                        onChannel={setChannelId}
                        window={windowRange}
                        stats={stats}
                        area={area}
                        fitKind={fitKind}
                        onFitKind={setFitKind}
                        fit={fitSummary}
                        onOpenInSheets={() => void openInterval()}
                      />
                    ) : null}
                  </PlotFrame>
                  <Divider
                    axis="y"
                    label={`Resize plot ${index + 1}`}
                    onStart={startPlotDrag}
                    onMove={(delta) => dragPlot(index, delta)}
                    onReset={() => setLayout((current) => ({ ...current, heights: [] }))}
                    className={last ? 'sensor-lab-last-divider' : ''}
                  />
                </Fragment>
              );
            })}
          </div>
        ) : null}

        {connected ? (
          <Divider
            axis="x"
            label="Resize sensor readings"
            onStart={startColumnDrag}
            onMove={(delta) => setLayout((current) => withSensorsWidth(current, dragRef.current.width - delta))}
            onReset={() =>
              setLayout((current) => ({
                ...current,
                sensorsShown: true,
                sensorsWidth: DEFAULT_LAYOUT.sensorsWidth,
              }))
            }
            className="sensor-lab-columns"
          />
        ) : null}

        {showSensors ? (
          <aside aria-label="Sensors" className="sensor-lab-sensors min-w-0">
            {liveChannels.length === 0 ? (
              <p className="type-supporting m-0">Plug in a sensor and it will appear here.</p>
            ) : null}
            {liveChannels.map((entry) => {
              const order = viewChannels.findIndex((candidate) => candidate.id === entry.id);
              const plotted = graphs.some(({ ids }) => ids.includes(entry.id));
              return (
                <SensorTile
                  // A different sensor on the same port starts with a fresh tile.
                  key={`${entry.id}-${entry.name}`}
                  channel={entry}
                  value={fmt(latestRef.current[entry.id])}
                  color={plotted && !overlay && order !== -1 ? trackColor(order) : null}
                  locked={recording || starting}
                  onZero={() => tare(entry.id)}
                  onUnit={(unit) => chooseUnit(entry.id, unit)}
                  calibration={
                    entry.quantity === 'Force' && sourceRef.current?.isReal
                      ? {
                          applied: (forceGains[entry.id] ?? 1) !== 1,
                          onCalibrate: (massKg) => calibrate(entry, massKg),
                          onReset: () => {
                            applyForceGain(entry.id, 1);
                            return 'Calibration removed.';
                          },
                        }
                      : undefined
                  }
                />
              );
            })}
          </aside>
        ) : null}
      </div>
      </div>
      </div>
    </div>
  );
}
