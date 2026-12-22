/**
 * LabQuest over WebUSB — the transport that actually reaches the hardware.
 *
 * The LabQuest family does NOT enumerate as HID. Read from the device tree of
 * a Windows machine with a LabQuest Mini attached:
 *
 *   HardwareIds:   USB\VID_08F7&PID_0008&REV_0001
 *   CompatibleIds: USB\COMPAT_VID_08F7&Class_FF&SubClass_00&Prot_00
 *   Service:       WINUSB
 *   Class:         VST_WinUSB  ("Vernier LabQuest Mini")
 *
 * Class 0xFF is vendor-specific with bulk endpoints, so `navigator.hid` has
 * nothing to offer for this vendor ID and its picker opens empty — that is the
 * whole of the "it will not connect" symptom, and no amount of framing work
 * fixes it.
 *
 * The `WINUSB` service line is the other half. Vernier's driver package binds
 * the interface to Microsoft's WinUSB, and a WinUSB binding is exactly the
 * precondition Chrome requires before it will hand a device to WebUSB. So the
 * installed Vernier software is what *enables* this path rather than what
 * blocks it, which is why Vernier's own browser build of Graphical Analysis
 * drives a LabQuest Mini over USB in Chrome.
 *
 * The framing this speaks was measured from Graphical Analysis driving this
 * same hardware; see the provenance note in `ngioPackets.ts`.
 *
 * This file is the device half only: claiming the interface, the read loop,
 * the watchdog, and letting go cleanly. What the stream *means* is the
 * caller's — `webUsbSource.ts` turns it into distances, `webUsbPhotogateSource`
 * into beam edges — chosen by the session profile passed in.
 */

import { keepFullscreen } from '../../../utils/keepFullscreen.ts';
import {
  VERNIER_VENDOR_ID,
  describeVernierDevice,
  findVernierDevice,
  webUsbFilters,
} from '../deviceIds.ts';
import { NGIO_CMD_ID, encodeCommand } from '../ngioPackets.ts';
import {
  DEFAULT_PERIOD_SECONDS,
  describePhase,
  startSession,
  step,
  type SessionProfileId,
  type SessionState,
  type StepResult,
} from '../ngioSession.ts';
import { createTrafficLog, type DiagnosticsSnapshot } from '../diagnostics.ts';
import { createEmitter, type SourceStatus, type StartOptions } from './types.ts';

// WebUSB is absent from TypeScript's DOM library.
interface UsbEndpoint {
  endpointNumber: number;
  direction: 'in' | 'out';
  type: 'bulk' | 'interrupt' | 'isochronous';
}

interface UsbAlternateInterface {
  endpoints: UsbEndpoint[];
}

interface UsbInterface {
  interfaceNumber: number;
  alternate?: UsbAlternateInterface;
}

interface UsbConfiguration {
  interfaces: UsbInterface[];
}

interface UsbInTransferResult {
  data?: DataView;
  status: 'ok' | 'stall' | 'babble';
}

interface UsbDevice {
  vendorId: number;
  productId: number;
  productName?: string;
  opened: boolean;
  configuration: UsbConfiguration | null;
  open: () => Promise<void>;
  close: () => Promise<void>;
  reset: () => Promise<void>;
  selectConfiguration: (value: number) => Promise<void>;
  claimInterface: (value: number) => Promise<void>;
  releaseInterface: (value: number) => Promise<void>;
  clearHalt: (direction: 'in' | 'out', endpointNumber: number) => Promise<void>;
  transferIn: (endpointNumber: number, length: number) => Promise<UsbInTransferResult>;
  transferOut: (endpointNumber: number, data: Uint8Array) => Promise<unknown>;
}

interface UsbApi {
  requestDevice: (options: { filters: { vendorId: number }[] }) => Promise<UsbDevice>;
  getDevices: () => Promise<UsbDevice[]>;
}

const usbApi = (): UsbApi | null => {
  if (typeof navigator === 'undefined') return null;
  return (navigator as unknown as { usb?: UsbApi }).usb ?? null;
};

/** How long to wait for a reply before declaring the current step stuck. */
const RESPONSE_TIMEOUT_MS = 1500;

/**
 * How long disconnecting will spend trying to silence the detector.
 *
 * A five-byte bulk write to a device on the desk is sub-millisecond, so this is
 * not a budget — it is a guarantee that teardown finishes. `disconnect` runs on
 * unmount, and a `transferOut` to a device that has stopped answering can hang
 * forever; that would leave a page navigation waiting on a dead USB pipe.
 */
const DISCONNECT_STOP_TIMEOUT_MS = 250;

/**
 * A LabQuest whose last session ended without a stop (the computer slept, the
 * tab was closed) goes on streaming and may not answer INIT; seen on a LabQuest
 * Mini. Leaving the page now sends a stop. When one is stuck anyway, the two
 * ways of retrying alternate, and the diagnostics record which one woke it:
 *
 * - `reset`: reset and claim again without closing, leaving the earlier read
 *   pending. This is what a second transport does, and the hardware probe has
 *   woken an interface that a page had given up on.
 * - `reopen`: close (abandoning any hung transfer), open, and send a stop
 *   before the INIT.
 *
 * The later attempts wait longer, in case it is only slow. After the last one
 * the user is asked to replug the cable.
 */
const WAKE_STEPS = [
  { method: 'reset', waitMs: 1500 },
  { method: 'reopen', waitMs: 1500 },
  { method: 'reset', waitMs: 4000 },
  { method: 'reopen', waitMs: 4000 },
] as const;
const CLOSE_TIMEOUT_MS = 1000;
const STOP_SETTLE_MS = 100;

/**
 * Receive buffer for each bulk read, matching the 30000 Vernier's own WebUSB
 * transport uses.
 *
 * This is not padding-paranoia. A bulk `transferIn` shorter than the packet
 * the device sends fails the transfer outright — WinUSB reports `babble` — so
 * reading into a 64-byte buffer loses every reply longer than 64 bytes and,
 * if the status is not inspected, looks exactly like a device that never
 * answered.
 */
const BULK_RECEIVE_BUFSIZE = 30000;

/**
 * Prefers the interface exposing a bulk pair rather than trusting that the
 * NGIO endpoints live on interface 0. Falls back to the first interface so a
 * device with an unexpected layout still reports real endpoint numbers into
 * the diagnostics instead of failing blind.
 */
const pickInterface = (configuration: UsbConfiguration | null): UsbInterface | null => {
  const interfaces = configuration?.interfaces ?? [];
  const withBulkPair = interfaces.find((candidate) => {
    const endpoints = candidate.alternate?.endpoints ?? [];
    return (
      endpoints.some((endpoint) => endpoint.direction === 'in' && endpoint.type === 'bulk') &&
      endpoints.some((endpoint) => endpoint.direction === 'out' && endpoint.type === 'bulk')
    );
  });
  return withBulkPair ?? interfaces[0] ?? null;
};

const pickEndpoint = (usbInterface: UsbInterface, direction: 'in' | 'out'): UsbEndpoint | null => {
  const endpoints = usbInterface.alternate?.endpoints ?? [];
  const matching = endpoints.filter((endpoint) => endpoint.direction === direction);
  return matching.find((endpoint) => endpoint.type === 'bulk') ?? matching[0] ?? null;
};

export interface NgioUsbTransportOptions {
  profile: SessionProfileId;
  /**
   * Whether silence while streaming means the stream stalled. True for the
   * Motion Detector, which pings on a fixed period. False for photogates:
   * edge detection is aperiodic, and a gate nothing passes through may send
   * nothing at all — the normal idle state, not a fault. A function decides per
   * session, for a mix of sensors where only some of them ping on a period.
   */
  streamingWatchdog: boolean | ((session: SessionState) => boolean);
  sourceLabel: string;
  /** Called each time the stream (re)starts, since a restart re-zeroes the device clock. */
  onStreamStart: (session: SessionState) => void;
  /** Called with every step taken while streaming. */
  onStreaming: (result: StepResult, session: SessionState) => void;
}

export interface NgioUsbTransport {
  isSupported: () => boolean;
  /** Must be called from a user gesture — WebUSB requires it. */
  connect: () => Promise<void>;
  start: (options?: StartOptions) => Promise<void>;
  setPeriod: (periodSeconds: number) => Promise<void>;
  /** Asks, mid-stream, whether an analog sensor is still plugged in. */
  poll: () => void;
  stop: () => Promise<void>;
  disconnect: () => Promise<void>;
  onStatus: (listener: (status: SourceStatus) => void) => () => void;
  session: () => SessionState | null;
  diagnostics: () => DiagnosticsSnapshot;
}

export const createNgioUsbTransport = ({
  profile,
  streamingWatchdog,
  sourceLabel,
  onStreamStart,
  onStreaming,
}: NgioUsbTransportOptions): NgioUsbTransport => {
  const statuses = createEmitter<SourceStatus>();
  const traffic = createTrafficLog(80);

  let device: UsbDevice | null = null;
  let interfaceNumber = 0;
  let inEndpoint = 0;
  let outEndpoint = 0;
  let session: SessionState | null = null;
  let reading = false;
  let watchdog: ReturnType<typeof setTimeout> | null = null;
  /** Bumped on every close, so a read loop or reopen left over from before stops. */
  let generation = 0;
  let wakeAttempts = 0;
  /** How long the current INIT has before the next attempt. */
  let initWaitMs = RESPONSE_TIMEOUT_MS;
  /**
   * Counted so the diagnostics can distinguish the three ways a probe fails:
   * writes rejected, writes accepted but device mute, or device answering in a
   * shape we cannot decode.
   */
  let writesAccepted = 0;
  let framesReceived = 0;
  const notes: string[] = [];
  let status: SourceStatus = {
    kind: usbApi() ? 'idle' : 'unsupported',
    message: usbApi()
      ? 'Not connected'
      : 'This browser has no WebUSB. Chrome or Edge is required to read a LabQuest.',
    sensorName: null,
  };

  const setStatus = (next: SourceStatus) => {
    status = next;
    statuses.emit(next);
  };

  const clearWatchdog = () => {
    if (watchdog !== null) {
      clearTimeout(watchdog);
      watchdog = null;
    }
  };

  const fail = (message: string) => {
    clearWatchdog();
    setStatus({ kind: 'error', message, sensorName: session?.sensorName ?? null });
  };

  const armWatchdog = () => {
    clearWatchdog();
    // Slow sampling leaves long, normal gaps between measurements.
    const patience =
      session?.phase === 'streaming'
        ? Math.max(RESPONSE_TIMEOUT_MS, session.periodSeconds * 3000)
        : session?.phase === 'init'
          ? initWaitMs
          : RESPONSE_TIMEOUT_MS;
    watchdog = setTimeout(() => {
      if (!session) return;
      const waking = session.phase === 'init';
      if (waking && wakeAttempts < WAKE_STEPS.length) {
        wakeAttempts += 1;
        void wake(session.periodSeconds);
        return;
      }
      const result = step(session, { type: 'timeout' });
      session = result.state;
      fail(
        waking
          ? 'The interface did not wake up. Unplug its USB cable, plug it back in, and connect again.'
          : (result.state.error ?? 'The interface stopped responding.'),
      );
    }, patience);
  };

  /**
   * Closing or reloading the tab runs no cleanup, and a LabQuest left streaming
   * may ignore the next visit. The write is issued at once and not awaited.
   */
  const stopOnLeave = () => {
    if (!session || !device?.opened) return;
    const packet = encodeCommand({ command: NGIO_CMD_ID.STOP_MEASUREMENTS, rollingCounter: 0 });
    void write(packet).catch(() => {});
  };

  /**
   * Records the outcome, not just the intent. The traffic log is written
   * before the transfer resolves, so without this a rejected write and a
   * silent device produce an identical transcript — which is exactly the
   * ambiguity that made the first round of diagnostics unreadable.
   */
  const write = async (bytes: Uint8Array) => {
    if (!device) return;
    traffic.push('tx', bytes);
    try {
      const result = await device.transferOut(outEndpoint, bytes);
      const outcome = (result as { status?: string } | undefined)?.status;
      if (outcome && outcome !== 'ok') {
        notes.push(`transferOut on endpoint ${outEndpoint} returned "${outcome}".`);
      } else {
        writesAccepted += 1;
      }
    } catch (error) {
      notes.push(`transferOut on endpoint ${outEndpoint} threw: ${String(error)}`);
      throw error;
    }
  };

  const handleSessionReport = (bytes: Uint8Array) => {
    // Data still arriving after a failure must not replace the failure message.
    if (!session || session.phase === 'failed') return;

    const result = step(session, { type: 'report', bytes });
    const previousPhase = session.phase;
    session = result.state;

    result.writes.forEach((packet) => {
      void write(packet);
    });
    if (result.writes.length > 0) armWatchdog();

    if (session.phase === 'failed') {
      fail(session.error ?? 'The interface rejected the connection.');
      return;
    }

    if (previousPhase === 'init' && session.phase !== 'init' && wakeAttempts > 0) {
      notes.push(`Woke on attempt ${wakeAttempts} (${WAKE_STEPS[wakeAttempts - 1].method}).`);
    }

    if (session.phase === 'streaming') {
      // The handshake's last reply leaves a watchdog armed; an aperiodic
      // stream must not inherit it.
      const watch =
        typeof streamingWatchdog === 'function' ? streamingWatchdog(session) : streamingWatchdog;
      if (watch) armWatchdog();
      else if (result.writes.length === 0) clearWatchdog();

      if (previousPhase !== 'streaming') {
        onStreamStart(session);
        setStatus({
          kind: 'streaming',
          message: describePhase(session),
          sensorName: session.sensorName,
        });
      }

      onStreaming(result, session);
      return;
    }

    if (previousPhase === session.phase) return;

    // A rate change and a stop are both brief detours out of 'streaming'. They
    // are not a device that is still connecting, and reporting them that way
    // would blank the reading the page is showing mid-round.
    if (session.retuning) return;

    setStatus({
      kind: session.phase === 'stopped' ? 'ready' : 'connecting',
      message: describePhase(session),
      sensorName: session.sensorName,
    });
  };

  /**
   * Bulk endpoints have no event to subscribe to; the read loop polls from the
   * moment the interface is claimed until disconnect.
   */
  const readLoop = async (mine: number) => {
    while (reading && device && mine === generation) {
      try {
        const result = await device.transferIn(inEndpoint, BULK_RECEIVE_BUFSIZE);
        if (!reading) break;
        if (mine !== generation) {
          // A read left pending across a reset. What it brought still counts.
          const late = result.data;
          if (late && late.byteLength > 0) {
            notes.push(`An earlier read returned ${late.byteLength} bytes.`);
            const bytes = new Uint8Array(late.buffer, late.byteOffset, late.byteLength);
            traffic.push('rx', bytes);
            framesReceived += 1;
            handleSessionReport(bytes);
          }
          break;
        }

        // Never swallow a non-ok status. Discarding these silently is what
        // made a stalled pipe indistinguishable from a mute device.
        if (result.status === 'stall') {
          notes.push(`Bulk IN ${inEndpoint} stalled; clearing halt and retrying.`);
          await device.clearHalt('in', inEndpoint).catch(() => {});
          continue;
        }
        if (result.status !== 'ok') {
          notes.push(`transferIn on endpoint ${inEndpoint} returned "${result.status}".`);
          continue;
        }
        if (!result.data) continue;

        const bytes = new Uint8Array(
          result.data.buffer,
          result.data.byteOffset,
          result.data.byteLength,
        );
        traffic.push('rx', bytes);
        framesReceived += 1;
        handleSessionReport(bytes);
      } catch (error) {
        if (reading && mine !== generation) {
          notes.push(`An earlier read ended: ${String(error)}`);
        } else if (reading) {
          notes.push(`transferIn threw: ${String(error)}`);
          fail('Lost the USB connection to the interface.');
        }
        break;
      }
    }
  };

  /** Opens, resets and claims the device, then starts reading from it. */
  const openDevice = async (chosen: UsbDevice): Promise<boolean> => {
    const mine = generation;
    try {
      if (!chosen.opened) await chosen.open();
      await chosen.selectConfiguration(1);

      // Vernier's own transport resets every device except the LabQuest 3
      // before claiming it, and tolerates the reset failing. Windows often
      // rejects it; a Mini left mid-session by Logger Pro needs it.
      if (chosen.productId !== 0x0015) {
        await chosen.reset().catch((error: unknown) => {
          notes.push(`device.reset() failed (expected on Windows): ${String(error)}`);
        });
      }

      const usbInterface = pickInterface(chosen.configuration);
      if (!usbInterface) {
        fail('The interface exposes no USB interface to claim.');
        return false;
      }

      interfaceNumber = usbInterface.interfaceNumber;
      await chosen.claimInterface(interfaceNumber);

      const incoming = pickEndpoint(usbInterface, 'in');
      const outgoing = pickEndpoint(usbInterface, 'out');

      if (!incoming || !outgoing) {
        fail('Could not find the USB endpoints to talk to the interface.');
        return false;
      }

      inEndpoint = incoming.endpointNumber;
      outEndpoint = outgoing.endpointNumber;
      // A pipe left halted by an earlier session stays halted until cleared.
      await chosen.clearHalt('in', inEndpoint).catch(() => {});
      await chosen.clearHalt('out', outEndpoint).catch(() => {});
      notes.push(
        `Claimed interface ${interfaceNumber}; ${incoming.type} IN ${inEndpoint}, ${outgoing.type} OUT ${outEndpoint}.`,
      );
    } catch (error) {
      notes.push(`claim failed: ${String(error)}`);
      fail(
        'The browser could not claim the interface. Close Logger Pro, Graphical Analysis, or ' +
          'any other tab holding the LabQuest, then try again.',
      );
      return false;
    }

    // Disconnected while this was opening: leave nothing held.
    if (mine !== generation) {
      await chosen.close().catch(() => {});
      return false;
    }

    reading = true;
    if (typeof window !== 'undefined') window.addEventListener('pagehide', stopOnLeave);
    void readLoop(mine);
    return true;
  };

  /**
   * Sends INIT. The watchdog is armed first and the write is not awaited: a
   * write to a device that is not listening can hang, and must still time out.
   * A rejected write is already noted by `write`, and times out the same way.
   */
  const beginSession = (periodSeconds: number, stopFirst = false) => {
    const opened = startSession({ profile, periodSeconds });
    session = opened.state;
    setStatus({ kind: 'connecting', message: describePhase(session), sensorName: null });
    armWatchdog();

    const mine = generation;
    const sendInit = () => {
      if (mine !== generation) return;
      opened.writes.forEach((packet) => {
        void write(packet).catch(() => {});
      });
    };

    if (!stopFirst) {
      sendInit();
      return;
    }
    // Its reply, if any, is ignored: the session is waiting for INIT's.
    const stopPacket = encodeCommand({ command: NGIO_CMD_ID.STOP_MEASUREMENTS, rollingCounter: 0 });
    void write(stopPacket).catch(() => {});
    setTimeout(sendInit, STOP_SETTLE_MS);
  };

  /** One rung of `WAKE_STEPS`, then start the session over. */
  const wake = async (periodSeconds: number) => {
    const chosen = device;
    if (!chosen) return;
    const { method, waitMs } = WAKE_STEPS[wakeAttempts - 1];
    notes.push(`No reply to INIT; attempt ${wakeAttempts} (${method}).`);
    setStatus({ kind: 'connecting', message: 'No reply. Resetting the interface', sensorName: null });

    session = null;
    generation += 1;
    const mine = generation;
    if (method === 'reopen') {
      reading = false;
      await Promise.race([
        chosen
          .releaseInterface(interfaceNumber)
          .catch(() => {})
          .then(() => chosen.close())
          .catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, CLOSE_TIMEOUT_MS)),
      ]);
    }
    if (mine !== generation) return;
    initWaitMs = waitMs;
    if (await openDevice(chosen)) beginSession(periodSeconds, method === 'reopen');
  };

  return {
    isSupported: () => usbApi() !== null,

    connect: async () => {
      const usb = usbApi();
      if (!usb) {
        setStatus({
          kind: 'unsupported',
          message: 'This browser has no WebUSB. Chrome or Edge is required to read a LabQuest.',
          sensorName: null,
        });
        return;
      }

      setStatus({ kind: 'connecting', message: 'Choose your interface', sensorName: null });

      // Reuse a previously granted device so a reconnect skips the picker.
      const granted = await usb.getDevices().catch(() => [] as UsbDevice[]);
      const remembered = granted.find((candidate) => candidate.vendorId === VERNIER_VENDOR_ID);
      const chosen =
        remembered ?? (await keepFullscreen(() => usb.requestDevice({ filters: webUsbFilters() }).catch(() => null)));

      if (!chosen) {
        setStatus({ kind: 'idle', message: 'No interface selected.', sensorName: null });
        return;
      }

      device = chosen;
      const known = findVernierDevice(chosen.productId);

      if (!known || known.family !== 'ngio' || !known.collectsData) {
        fail(
          `${describeVernierDevice(chosen.vendorId, chosen.productId)} is not an interface this page can read. ` +
            'Connect a LabQuest Mini, LabQuest 2, or LabQuest 3.',
        );
        return;
      }

      if (!(await openDevice(chosen))) return;

      setStatus({ kind: 'ready', message: 'Interface ready', sensorName: null });
    },

    start: async ({ periodSeconds = DEFAULT_PERIOD_SECONDS }: StartOptions = {}) => {
      if (!device) {
        fail('Connect the interface first.');
        return;
      }

      wakeAttempts = 0;
      initWaitMs = RESPONSE_TIMEOUT_MS;
      beginSession(periodSeconds);
    },

    setPeriod: async (periodSeconds: number) => {
      if (!session) return;
      const result = step(session, { type: 'set-period', periodSeconds });
      session = result.state;
      for (const packet of result.writes) {
        await write(packet);
      }
      // The retune sequence waits on replies like any other command, so it
      // needs the same watchdog. Without it a device that goes quiet part way
      // through leaves the stream stopped and nothing ever says so.
      if (result.writes.length > 0) armWatchdog();
    },

    poll: () => {
      if (!session) return;
      const result = step(session, { type: 'poll' });
      session = result.state;
      result.writes.forEach((packet) => {
        void write(packet).catch(() => {});
      });
    },

    stop: async () => {
      clearWatchdog();
      if (!session) return;

      const result = step(session, { type: 'stop' });
      session = result.state;
      for (const packet of result.writes) {
        await write(packet);
      }
      setStatus({ kind: 'ready', message: 'Stopped', sensorName: session.sensorName });
    },

    disconnect: async () => {
      clearWatchdog();

      // Silence the detector before letting go of it.
      //
      // Releasing the interface and closing the device tells the LabQuest
      // nothing: it goes on measuring at whatever rate the session was running
      // at, and the Motion Detector goes on clicking — in a classroom, until
      // somebody pulls the USB cable. The page said "Disconnected" while the
      // room could still hear it.
      //
      // Best-effort. A device already unplugged, or one that has stopped
      // answering, must not turn disconnecting into an error: there is nothing
      // left to silence in either case. This also runs on unmount, so
      // navigating away stops the clicking too.
      if (session) {
        const result = step(session, { type: 'stop' });
        session = result.state;
        await Promise.race([
          (async () => {
            for (const packet of result.writes) {
              await write(packet);
            }
          })().catch(() => {}),
          new Promise((resolve) => setTimeout(resolve, DISCONNECT_STOP_TIMEOUT_MS)),
        ]);
      }

      if (typeof window !== 'undefined') window.removeEventListener('pagehide', stopOnLeave);
      reading = false;
      generation += 1;
      if (device?.opened) {
        await device.releaseInterface(interfaceNumber).catch(() => {});
        await device.close().catch(() => {});
      }
      device = null;
      session = null;
      setStatus({ kind: 'idle', message: 'Disconnected', sensorName: null });
      statuses.clear();
    },

    onStatus: statuses.subscribe,
    session: () => session,

    diagnostics: () => ({
      sourceId: 'webusb',
      sourceLabel,
      deviceName: device?.productName ?? null,
      vendorId: device?.vendorId ?? null,
      productId: device?.productId ?? null,
      phase: session ? session.phase : status.kind,
      sensorId: session?.sensorId ?? null,
      sensorName: session?.sensorName ?? null,
      error: status.kind === 'error' ? status.message : (session?.error ?? null),
      traffic: traffic.entries(),
      notes: [
        ...notes,
        `Writes accepted by the USB stack: ${writesAccepted}. Frames received: ${framesReceived}.`,
      ],
    }),
  };
};
