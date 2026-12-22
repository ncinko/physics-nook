import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Cable, Trash2, X } from 'lucide-react';
import {
  AnalysisPlot,
  type PlotPin,
  type PlotSeries,
} from '../kinematics/videoAnalysis/AnalysisPlot';
import { downloadBlob, savePlotWithCaption } from '../kinematics/videoAnalysis/exportPlot';
import { trackColor, trackShape } from '../kinematics/videoAnalysis/trackColors';
import { Button, Select } from '../shared/InlineControls';
import Readout from '../shared/Readout';
import AnalysisStrip from './AnalysisStrip';
import AxisPopover from './AxisPopover';
import SensorCard from './SensorCard';
import PlotPopover from './PlotPopover';
import { baseId, isDerived, velocity, withDerived } from '../../lib/sensors/derived';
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
/** Graph height in plot units (width is 720): taller than the shared 380 default. */
const PLOT_HEIGHT = 480;
/** Height of each graph when there is more than one. */
const SHORT_PLOT_HEIGHT = 320;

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

const FIT_CHOICES: { value: FitKind; label: string }[] = [
  { value: 'none', label: 'No fit' },
  { value: 'linear', label: 'Linear' },
  { value: 'quadratic', label: 'Quadratic' },
  { value: 'proportional', label: 'Proportional' },
];

const DURATION_OPTIONS = [
  { value: 'manual', label: 'Until I stop' },
  { value: '2', label: '2 s' },
  { value: '5', label: '5 s' },
  { value: '10', label: '10 s' },
  { value: '30', label: '30 s' },
];

const TRIGGER_OPTIONS = [
  { value: 'immediate', label: 'Immediately' },
  { value: 'rising', label: 'Rising through level' },
  { value: 'falling', label: 'Falling through level' },
];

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
  const plotRef = useRef<SVGSVGElement | null>(null);
  /** The fit a loaded lab starts its analysis with, read when a run finishes. */
  const labFitRef = useRef<FitKind>('none');
  /** Stream time at which the current recording began; null when not recording. */
  const recStartRef = useRef<number | null>(null);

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
  const [overlay, setOverlay] = useState(false);
  const [plots, setPlots] = useState<PlotSpec[]>([{ key: 1, show: null }]);
  /** The graph that Analyze and Save plot image act on. */
  const [activeKey, setActiveKey] = useState(1);
  const [mode, setMode] = useState<Mode>('explore');
  const [fitRange, setFitRange] = useState<TimeRange | null>(null);
  const [fitKind, setFitKind] = useState<FitKind>('none');
  /** Pinned points by plot key. */
  const [pins, setPins] = useState<Record<number, PlotPin[]>>({});
  const [openMenu, setOpenMenu] = useState<{ key: number; kind: 'x' | 'y' | 'data' } | null>(null);
  const [xRange, setXRange] = useState<AxisRange | null>(null);
  /** Fixed vertical ranges by plot key; absent means automatic. */
  const [yRanges, setYRanges] = useState<Record<number, AxisRange | null>>({});
  const [layout, setLayout] = useState<ExportLayout>('wide');
  const [labId, setLabId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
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

  const closeMenu = useCallback(() => setOpenMenu(null), []);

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
    const liveT = liveRef.current.t;
    recStartRef.current = liveT.length > 0 ? liveT[liveT.length - 1] : 0;
    // Collecting always returns to the quiet live view, so the run draws as it grows.
    setActiveRunId(null);
    setOverlay(false);
    setMode('explore');
    setFitRange(null);
    setPins({});
    setOpenMenu(null);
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
  const activeGraph = graphs.find((graph) => graph.plot.key === activePlot.key) ?? graphs[0];
  const plotPoints = activeGraph.series.flatMap((entry) => entry.points);
  const allPoints = graphs.flatMap((graph) => graph.series.flatMap((entry) => entry.points));
  // One time axis for every graph, so events line up down the page.
  const autoX = boundsOf(allPoints.map((point) => point.x)) ?? { min: 0, max: 1 };
  const shownX = xRange ?? autoX;
  const sharedX = xRange ?? (graphs.length > 1 ? paddedRange(autoX) : null);
  const pinCount = Object.values(pins).reduce((sum, list) => sum + list.length, 0);

  const stats =
    analyzing && activeRun && analysisY ? seriesStats(activeRun.t, analysisY, windowRange) : null;
  const area =
    analyzing && activeRun && analysisY ? integrate(activeRun.t, analysisY, windowRange) : null;

  const xLabel = 'Time (s)';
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
    const text = serializeSensorRuns(exportRuns, { delimiter: ',', layout });
    downloadBlob(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }), 'sensor-lab.csv');
  };
  const copy = async () => {
    const ok = await copyText(serializeSensorRuns(exportRuns, { delimiter: '\t', layout }));
    setNotice(ok ? 'Copied. Paste into a spreadsheet.' : 'The browser blocked copying.');
  };
  const savePlot = async () => {
    if (!plotRef.current) return;
    try {
      await savePlotWithCaption(
        plotRef.current,
        {
          title: `Sensor Lab — ${activeRun?.label ?? 'live'}`,
          captionLines: [activeGraph.yLabel, ...(fitSummary ? [`${fitSummary.equation} (R² = ${fmt(fitSummary.rSquared, 4)})`] : [])],
        },
        'sensor-lab-plot.png',
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not save the plot.');
    }
  };

  // --- pre-built labs -------------------------------------------------------
  const activeLab = labId ? findLab(labId) : null;
  const labSetup = activeLab ? resolveLab(activeLab, liveChannels) : null;

  const loadLab = (id: string) => {
    const lab = findLab(id);
    if (!lab) return;
    const setup = resolveLab(lab, liveChannels);
    setLabId(id);
    labFitRef.current = setup.fit;
    setDuration(setup.duration);
    setTriggerMode(setup.triggerMode);
    setTriggerLevel(setup.triggerLevel);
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
      showOn(activeKey, [target]);
    }
    // Only a change in what is connected should re-pick the channel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channels]);

  // --- menus ----------------------------------------------------------------
  const hasZoom = xRange !== null || Object.values(yRanges).some(Boolean);
  const menus: MenuDef[] = [
    {
      id: 'labs',
      label: 'Labs',
      entries: [
        { type: 'heading', label: 'Pre-built labs' },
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
          disabled: labId === null || recording,
          onSelect: closeLab,
        },
      ],
    },
    {
      id: 'analyze',
      label: 'Analyze',
      entries: [
        { type: 'heading', label: 'Graph mode' },
        {
          type: 'item',
          id: 'mode-explore',
          label: 'Explore',
          detail: 'Hover to read values, click to pin points.',
          checked: !analyzing,
          onSelect: () => setMode('explore'),
        },
        {
          type: 'item',
          id: 'mode-analyze',
          label: 'Analyze',
          detail: canAnalyze ? 'Statistics, area and fits over a window.' : 'Select a single run first.',
          checked: analyzing,
          disabled: !canAnalyze,
          onSelect: enterAnalyze,
        },
        { type: 'separator' },
        { type: 'heading', label: 'Curve fit' },
        ...FIT_CHOICES.map((choice) => ({
          type: 'item' as const,
          id: `fit-${choice.value}`,
          label: choice.label,
          checked: fitKind === choice.value,
          disabled: !canAnalyze,
          onSelect: () => {
            setFitKind(choice.value);
            if (choice.value !== 'none' && !analyzing) enterAnalyze();
          },
        })),
        { type: 'separator' },
        { type: 'heading', label: 'View' },
        {
          type: 'item',
          id: 'overlay',
          label: 'Overlay all runs',
          checked: overlay,
          kind: 'checkbox' as const,
          disabled: runs.length === 0,
          onSelect: () => setOverlay((value) => !value),
        },
        {
          type: 'item',
          id: 'clear-pins',
          label: pinCount > 0 ? `Clear pins (${pinCount})` : 'Clear pins',
          disabled: pinCount === 0,
          onSelect: () => setPins({}),
        },
        {
          type: 'item',
          id: 'reset-zoom',
          label: 'Reset axes to auto',
          disabled: !hasZoom,
          onSelect: () => {
            setXRange(null);
            setYRanges({});
          },
        },
      ],
    },
    {
      id: 'export',
      label: 'Export',
      entries: [
        { type: 'heading', label: `Data — ${exportScope}` },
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
        { type: 'separator' },
        { type: 'heading', label: 'Graph' },
        {
          type: 'item',
          id: 'png',
          label: 'Save plot image',
          detail: plotPoints.length === 0 ? 'Nothing is plotted yet.' : undefined,
          disabled: plotPoints.length === 0,
          onSelect: () => void savePlot(),
        },
        { type: 'separator' },
        { type: 'heading', label: 'Spreadsheet layout' },
        {
          type: 'item',
          id: 'layout-wide',
          label: 'Columns per run',
          checked: layout === 'wide',
          onSelect: () => setLayout('wide'),
        },
        {
          type: 'item',
          id: 'layout-long',
          label: 'One row per sample',
          checked: layout === 'long',
          onSelect: () => setLayout('long'),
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

  return (
    <div className="sensor-lab-root not-prose flex flex-col gap-3 p-3 text-[var(--text-primary)] sm:p-4">
      <section
        aria-label="Connection"
        className="sensor-lab-topbar rounded-lg border border-[var(--grid-line)] bg-[var(--surface-elevated)] px-3 py-2"
      >
        <div className="flex flex-wrap items-center gap-3">
          <MenuBar label="Sensor Lab menus" menus={menus} className="-ml-1" />
          <span aria-hidden="true" className="hidden h-5 w-px bg-[var(--grid-line)] sm:inline-block" />
          {connected || linking ? (
            <Button variant="secondary" onClick={() => void disconnect()}>
              {linking ? 'Cancel' : 'Disconnect'}
            </Button>
          ) : (
            <>
              {supportsUsb ? (
                <Button onClick={() => void connectLabQuest()} disabled={probing}>
                  <Cable aria-hidden="true" className="mr-1.5 inline h-4 w-4 align-text-bottom" />
                  Connect LabQuest
                </Button>
              ) : null}
              <Button
                variant={supportsUsb ? 'secondary' : 'primary'}
                onClick={() => void connectSimulated()}
                disabled={probing}
              >
                Use simulated sensors
              </Button>
            </>
          )}
          <span role="status" className="type-supporting text-[var(--text-muted)]">
            {probing ? probeProgress : status.message}
          </span>
          {(status.kind === 'error' || sourceRef.current?.struggled?.()) && sourceRef.current?.report ? (
            <Button
              variant="secondary"
              onClick={async () =>
                setNotice(
                  (await copyText(sourceRef.current?.report?.() ?? ''))
                    ? 'Connection log copied.'
                    : 'The browser blocked copying.',
                )
              }
            >
              Copy connection log
            </Button>
          ) : null}
          {supportsUsb && isProbeSupported() && !connected && !linking ? (
            <details className="ml-auto text-sm">
              <summary className="cursor-pointer text-[var(--text-muted)]">Hardware tools</summary>
              <div className="mt-2 flex flex-col gap-2">
                <p className="type-supporting m-0 max-w-prose text-[var(--text-muted)]">
                  Analog sensors, Motion Detectors and Photogates connect above. If a sensor reads
                  wrongly or is missed, plug it in and run the probe to capture what the LabQuest sends.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" onClick={() => void probe()} disabled={probing}>
                    {probing ? 'Probing…' : 'Probe LabQuest hardware'}
                  </Button>
                  {probeText ? (
                    <Button
                      variant="secondary"
                      onClick={async () =>
                        setNotice(
                          (await copyText(probeText)) ? 'Probe output copied.' : 'The browser blocked copying.',
                        )
                      }
                    >
                      Copy probe output
                    </Button>
                  ) : null}
                </div>
                {probeText ? (
                  <textarea
                    readOnly
                    aria-label="Probe output"
                    value={probeText}
                    rows={8}
                    className="w-full min-w-[20rem] rounded-md border border-[var(--grid-line)] bg-[var(--surface-plot)] p-2 font-mono text-xs text-[var(--text-primary)]"
                  />
                ) : null}
              </div>
            </details>
          ) : null}
        </div>
        {!supportsUsb ? (
          <p className="type-supporting mt-1 mb-0 text-[var(--text-muted)]">
            LabQuest connections need Chrome or Edge.
          </p>
        ) : null}
      </section>

      <div className="sensor-lab-grid grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-2">
          {activeLab && labSetup ? (
            <details
              open
              aria-label={`Lab: ${activeLab.title}`}
              className="rounded-[var(--radius-control)] border border-[var(--grid-line)] bg-[var(--surface-elevated)] px-3 py-2"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2">
                <span className="type-title">
                  <span className="type-label mr-2 text-[var(--accent-blue)]">Lab</span>
                  {activeLab.title}
                </span>
                <button
                  type="button"
                  aria-label="Close lab"
                  title="Close lab"
                  className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  onClick={(event) => {
                    event.preventDefault();
                    closeLab();
                  }}
                >
                  <X aria-hidden="true" className="h-4 w-4" />
                </button>
              </summary>
              {labSetup.missing.length > 0 ? (
                <p role="status" className="type-supporting mb-0 mt-2">
                  Needs {labSetup.missing.join(' and ')}. Connect {labSetup.missing.length > 1 ? 'them' : 'it'} to
                  graph this lab.
                </p>
              ) : null}
              <div className="mt-2 grid gap-x-6 gap-y-2 sm:grid-cols-2">
                <div>
                  <p className="type-label m-0">Set up</p>
                  <ul className="m-0 mt-1 list-disc pl-5 text-sm">
                    {activeLab.setup.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <p className="type-label m-0">Do</p>
                  <ol className="m-0 mt-1 list-decimal pl-5 text-sm">
                    {activeLab.steps.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ol>
                </div>
              </div>
            </details>
          ) : null}
          {connected || runs.length > 0 ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="type-label m-0">
                  {overlay ? 'All runs' : (activeRun?.label ?? (recording ? 'Recording' : 'Live'))}
                </p>
                <div className="flex items-center gap-2">
                  {pinCount > 0 && !analyzing ? (
                    <Button variant="secondary" onClick={() => setPins({})}>
                      Clear pins ({pinCount})
                    </Button>
                  ) : null}
                  <div role="group" aria-label="Plot mode" className="inline-flex gap-1">
                    <Button
                      variant={analyzing ? 'secondary' : 'primary'}
                      aria-pressed={!analyzing}
                      onClick={() => setMode('explore')}
                    >
                      Explore
                    </Button>
                    <Button
                      variant={analyzing ? 'primary' : 'secondary'}
                      aria-pressed={analyzing}
                      disabled={!canAnalyze}
                      title={canAnalyze ? undefined : 'Select a single run to analyze it'}
                      onClick={enterAnalyze}
                    >
                      Analyze
                    </Button>
                  </div>
                </div>
              </div>
              {graphs.map(({ plot, ids, series, yLabel }, index) => {
                const active = plot.key === activePlot.key;
                const many = graphs.length > 1;
                const range = yRanges[plot.key] ?? null;
                const autoY = boundsOf(series.flatMap((entry) => entry.points).map((point) => point.y));
                const menu = openMenu?.key === plot.key ? openMenu.kind : null;
                const toggleMenu = (kind: 'x' | 'y' | 'data') => {
                  setActiveKey(plot.key);
                  setOpenMenu(menu === kind ? null : { key: plot.key, kind });
                };
                return (
                  <div
                    key={plot.key}
                    role="group"
                    aria-label={`Plot ${index + 1}`}
                    onPointerDownCapture={() => setActiveKey(plot.key)}
                    className={`sensor-lab-plot relative [&_svg]:mx-auto [&_svg]:max-h-[60vh] ${
                      many ? `rounded-lg border ${active ? 'border-[var(--accent-blue)]' : 'border-transparent'}` : ''
                    }`}
                  >
                    <AnalysisPlot
                      series={series}
                      xLabel={xLabel}
                      yLabel={yLabel}
                      fitCurve={active ? fitCurve : null}
                      fitColor="var(--accent-red)"
                      fitRange={analyzing ? windowRange : null}
                      onFitRangeChange={(min, max) => setFitRange({ min, max })}
                      residuals={null}
                      summary={
                        active && fitSummary
                          ? `${fitSummary.equation}`
                          : `${activeRun ? activeRun.label : 'Live view'}: ${yLabel}`
                      }
                      exportRef={active ? plotRef : undefined}
                      emptyMessage={
                        ids.length === 0
                          ? 'Click the vertical axis title to choose what to plot.'
                          : 'Connect sensors to see a live graph.'
                      }
                      xRange={sharedX}
                      yRange={range}
                      hover={!analyzing}
                      formatHover={formatHover(ids)}
                      pins={analyzing ? [] : (pins[plot.key] ?? [])}
                      onPinsChange={
                        viewingLive || analyzing
                          ? undefined
                          : (next) => setPins((current) => ({ ...current, [plot.key]: next }))
                      }
                      onAxisClick={toggleMenu}
                      onYLabelClick={() => toggleMenu('data')}
                      xCustom={xRange !== null}
                      yCustom={range !== null}
                      plotHeight={many ? SHORT_PLOT_HEIGHT : PLOT_HEIGHT}
                    />
                    {many ? (
                      <button
                        type="button"
                        aria-label={`Remove plot ${index + 1}`}
                        title="Remove plot"
                        className="absolute right-1 top-1 rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        onClick={() => {
                          setPlots((current) => current.filter((other) => other.key !== plot.key));
                          setOpenMenu(null);
                        }}
                      >
                        <X aria-hidden="true" className="h-4 w-4" />
                      </button>
                    ) : null}
                    {menu === 'x' ? (
                      <AxisPopover
                        label="Time"
                        unit="s"
                        range={shownX}
                        manual={xRange !== null}
                        onChange={setXRange}
                        onClose={closeMenu}
                        className="bottom-14 left-1/2 -translate-x-1/2"
                      />
                    ) : null}
                    {menu === 'y' ? (
                      <AxisPopover
                        label="Vertical"
                        unit={yLabel}
                        range={range ?? autoY ?? { min: 0, max: 1 }}
                        manual={range !== null}
                        onChange={(next) => setYRanges((current) => ({ ...current, [plot.key]: next }))}
                        onClose={closeMenu}
                        className="left-20 top-1/2 -translate-y-1/2"
                      />
                    ) : null}
                    {menu === 'data' ? (
                      <PlotPopover
                        label="What to plot"
                        onClose={closeMenu}
                        className="left-10 top-1/2 -translate-y-1/2"
                      >
                        <p className="type-label m-0">Plot</p>
                        {viewChannels.map((entry) => (
                          <label key={entry.id} className="inline-flex items-center gap-2 text-sm">
                            <input
                              type="checkbox"
                              checked={ids.includes(entry.id)}
                              onChange={() => showOn(plot.key, toggled(ids, entry.id))}
                            />
                            <span>
                              {entry.name} ({entry.unit})
                            </span>
                          </label>
                        ))}
                      </PlotPopover>
                    ) : null}
                  </div>
                );
              })}
              {plots.length < MAX_PLOTS && viewChannels.length > 0 ? (
                <div>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      const added = nextPlot(plots, viewChannels, channelId);
                      // Pin down what the others show, so adding one changes none of them.
                      setPlots([
                        ...plots.map((plot) => ({ ...plot, show: shownIds(plot, viewChannels, channelId) })),
                        added,
                      ]);
                      setActiveKey(added.key);
                      setOpenMenu(null);
                    }}
                  >
                    Add plot
                  </Button>
                </div>
              ) : null}
              {analyzing && activeRun && windowRange ? (
                <AnalysisStrip
                  runLabel={channel ? `${activeRun.label}, ${channel.name}` : activeRun.label}
                  window={windowRange}
                  unit={channel?.unit ?? ''}
                  stats={stats}
                  area={area}
                  fitKind={fitKind}
                  onFitKind={setFitKind}
                  fit={fitSummary}
                />
              ) : (
                <p className="type-supporting m-0 text-[var(--text-muted)]">
                  Hover over the graph to read values and click a point to pin it. Click the vertical axis
                  title to choose what to plot, and an axis or its numbers to set the range.
                </p>
              )}
            </>
          ) : (
            <p className="type-supporting text-[var(--text-muted)]">
              Connect sensors above, then press Collect to record a run.
            </p>
          )}
          {notice ? (
            <p role="status" className="type-supporting text-[var(--text-muted)]">
              {notice}
            </p>
          ) : null}
        </div>

        <aside className="flex min-w-0 flex-col gap-4">
          {connected ? (
            <section aria-label="Sensors" className="flex flex-col gap-2">
              {liveChannels.length === 0 ? (
                <p className="type-supporting m-0 text-[var(--text-muted)]">
                  Plug in a sensor and it will appear here.
                </p>
              ) : null}
              {liveChannels.map((entry) => (
                <SensorCard
                  // A different sensor on the same port starts with a fresh card.
                  key={`${entry.id}-${entry.name}`}
                  channel={entry}
                  value={fmt(latestRef.current[entry.id])}
                  selected={entry.id === baseId(channel?.id ?? '')}
                  disabled={recording}
                  onSelect={() => {
                    setChannelId(entry.id);
                    showOn(activePlot.key, [entry.id]);
                  }}
                  onZero={() => tare(entry.id)}
                  onUnit={(unit) => chooseUnit(entry.id, unit)}
                  calibration={
                    entry.quantity === 'Force' && sourceRef.current?.isReal
                      ? {
                          applied: (forceGains[entry.id] ?? 1) !== 1,
                          onCalibrate: (massKg) => calibrate(entry, massKg),
                          onReset: () => {
                            applyForceGain(entry.id, 1);
                            return 'Calibration reset.';
                          },
                        }
                      : undefined
                  }
                />
              ))}
            </section>
          ) : null}

          {connected && triggerChannel ? (
            <section aria-label="Collect" className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <Select
                  label="Sample rate"
                  value={rate}
                  onChange={setRateHz}
                  options={rates.map((value) => ({ value: String(value), label: `${value} Hz` }))}
                />
                <Select label="Record for" value={duration} onChange={setDuration} options={DURATION_OPTIONS} />
                <Select
                  label="Start"
                  value={triggerMode}
                  onChange={(value) => setTriggerMode(value as TriggerMode)}
                  options={TRIGGER_OPTIONS}
                />
                {triggerMode !== 'immediate' ? (
                  <label className="inline-flex items-center gap-2 text-sm">
                    <span className="font-medium">Level</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={triggerLevel}
                      onChange={(event) => setTriggerLevel(event.target.value)}
                      className="w-20 rounded-md border border-[var(--grid-line)] bg-[var(--surface-plot)] px-2 py-1 text-right font-mono tabular-nums"
                    />
                    <span className="text-[var(--text-muted)]">{triggerChannel.unit}</span>
                  </label>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {recording ? (
                  <Button onClick={finishRecording}>Stop</Button>
                ) : (
                  <Button onClick={startRecording} disabled={starting}>
                    Collect
                  </Button>
                )}
                {recording && recorderRef.current && !recorderRef.current.triggered() ? (
                  <span className="type-supporting text-[var(--text-muted)]">Waiting for trigger…</span>
                ) : null}
              </div>
            </section>
          ) : null}

          {connected || runs.length > 0 ? (
            <section aria-label="Runs" className="flex flex-col gap-2">
              <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
                <li>
                  <Button
                    variant={viewingLive ? 'primary' : 'secondary'}
                    disabled={!connected}
                    aria-pressed={viewingLive}
                    onClick={showLive}
                  >
                    Live
                  </Button>
                </li>
                {runs.map((run) => (
                  <li key={run.id} className="inline-flex items-center gap-1">
                    <Button
                      variant={run.id === activeRunId ? 'primary' : 'secondary'}
                      onClick={() => showRun(run.id)}
                      aria-pressed={run.id === activeRunId}
                    >
                      {run.label}
                    </Button>
                    <button
                      type="button"
                      aria-label={`Delete ${run.label}`}
                      className="p-1 text-[var(--text-muted)] hover:text-[var(--accent-red)]"
                      onClick={() => {
                        setRuns((previous) => previous.filter((entry) => entry.id !== run.id));
                        if (run.id === activeRunId) setActiveRunId(null);
                      }}
                    >
                      <Trash2 aria-hidden="true" className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
              {overlay ? (
                <p className="type-supporting m-0">Showing all runs. Turn off Overlay in the Analyze menu to pick one.</p>
              ) : null}
            </section>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
