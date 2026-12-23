import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from 'react';
import {
  add,
  clampMagnitude,
  magnitude,
  scale,
  subtract,
  type Vector2,
} from '../../../lib/math/vectors';
import {
  FINAL_WAVE,
  MAX_SPECIAL_LEVEL,
  SPECIAL_IDS,
  TIM_SWING_TIME,
  WORLD,
  buyDefense,
  canRepairKeep,
  canUpgradeSpecial,
  chooseBlessing,
  chooseEnhancement,
  chooseSpecial,
  clusterBomblets,
  createGame,
  knightLimbs,
  lightningPct,
  nextWave,
  offerableEnhancements,
  offerableSpecials,
  rabbitTraits,
  repairCost,
  repairKeep,
  specialChance,
  specialUpgradeCost,
  startGame,
  step,
  throwGrenade,
  upgradeSpecial,
  type GameState,
  type RabbitKind,
  type SpecialId,
  type SpecialTrack,
  type SpecialWeapon,
} from '../../../lib/caerbannog/game';
import {
  BLESSINGS,
  SHOP,
  canBuy,
  type BlessingId,
  type ShopId,
} from '../../../lib/caerbannog/upgrades';
import {
  CAERBANNOG_DEFAULTS,
  caerbannogScore,
  selectBestCaerbannogScoresByUniqueName,
  type CaerbannogLeaderboardScore,
} from '../../../lib/caerbannog/leaderboard';
import {
  isBlockedLeaderboardName,
  sanitizeLeaderboardName,
} from '../../../lib/kinematics/stopZones';
import { generateLeaderboardName } from '../../../lib/shared/leaderboardNames';
import { Cloud, Dices, Trophy, WifiOff } from 'lucide-react';
import {
  FIXED_STEP_MS,
  MAX_THROW_SPEED,
  REPLAY_VERSION,
  ReplayRecorder,
} from '../../../lib/caerbannog/replay';
import { BunnySprite, KILLER_PALETTE } from '../BunnySprite';
import {
  EXPLOSION_FRAMES,
  EXPLOSION_GRID,
  GRENADE_SPRITE,
  KEEP_SPRITE,
  KNIGHT_COLS,
  KNIGHT_PARTS,
  KNIGHT_ROWS,
  KNIGHT_STUMPS,
  TIM_SPRITE,
  type KnightPartName,
  type PixelSprite,
} from './sprites';

// --- World <-> screen mapping ---------------------------------------------
const VIEW_W = 900;
const VIEW_H = 480;
const MARGIN = 18;
const PLOT_W = VIEW_W - MARGIN * 2;
const PLOT_H = VIEW_H - MARGIN * 2;
const W_MIN_X = 0;
const W_MAX_X = 100;
const W_MIN_Y = 0;
const W_MAX_Y = 45;

const SX = PLOT_W / (W_MAX_X - W_MIN_X); // screen px per world unit (x)
const SY = PLOT_H / (W_MAX_Y - W_MIN_Y); // screen px per world unit (y)
const sx = (wx: number) => MARGIN + (wx - W_MIN_X) * SX;
const sy = (wy: number) => MARGIN + (W_MAX_Y - wy) * SY;

const MAX_POWER = MAX_THROW_SPEED; // clamp on the launch velocity (the server refuses stronger throws)
// The slingshot maps full launch power to a short pull-back, so the cursor
// never has to travel far enough to leave the viewport while aiming.
const MAX_DRAW = 8; // world units of draw-back that reach MAX_POWER
const DRAW_SCALE = MAX_POWER / MAX_DRAW;
const STORAGE_KEY = 'caerbannog:bestWave';

// Slingshot frame geometry (screen px), shared by the prongs and the bands.
const LAUNCH_PX = sx(WORLD.launch.x);
const LAUNCH_PY = sy(WORLD.launch.y);
const FORK_DX = 9; // half the gap between the two prongs
const FORK_DY = 16; // how far the prongs rise above the pouch
const FORK_LEFT = { x: LAUNCH_PX - FORK_DX, y: LAUNCH_PY - FORK_DY };
const FORK_RIGHT = { x: LAUNCH_PX + FORK_DX, y: LAUNCH_PY - FORK_DY };

const COLORS = {
  skyTop: '#1e293b',
  skyBottom: '#475569',
  ground: '#3f6212',
  groundDark: '#365314',
  cave: '#0f172a',
  aim: '#fbbf24',
  blast: '#f97316',
};

const RABBIT_PALETTES: Record<RabbitKind, Record<string, string>> = {
  common: KILLER_PALETTE,
  runner: { ...KILLER_PALETTE, '#': '#713f12', o: '#fde68a', p: '#fb923c' },
  brute: { ...KILLER_PALETTE, '#': '#1e293b', o: '#94a3b8', p: '#64748b' },
  boss: { ...KILLER_PALETTE, '#': '#7f1d1d', o: '#fff7ed', p: '#fca5a5', n: '#dc2626' },
  // The Black Knight renders from its own part sprites, not BunnySprite; this
  // entry only satisfies the palette record's exhaustiveness.
  knight: KILLER_PALETTE,
};

const pct = (chance: number) => `${Math.round(chance * 100)}%`;

type SpecialInfo = {
  name: string;
  icon: string;
  blurb: string;
  tracks: Record<SpecialTrack, { label: string; describe: (level: number) => string }>;
  // The one-time wave-30 enhancement bestowed on this special.
  enhancement: { name: string; icon: string; blurb: string };
};

const SPECIAL_INFO: Record<SpecialId, SpecialInfo> = {
  cluster: {
    name: 'Cluster Bomb',
    icon: '💣',
    blurb: 'A blast may scatter a cluster of smaller bomblets that burst around it.',
    tracks: {
      freq: { label: 'Trigger chance', describe: (lvl) => pct(specialChance(lvl)) },
      power: { label: 'Bomblet count', describe: (lvl) => `${clusterBomblets(lvl)} bomblets` },
    },
    enhancement: {
      name: 'Holy Fire',
      icon: '🔥',
      blurb: 'Bomblets scorch the ground, leaving holy fire that burns any rabbit standing in it.',
    },
  },
  lightning: {
    name: 'Lightning',
    icon: '⚡',
    blurb: 'A blast may call lightning onto the toughest rabbit on screen, searing away a share of its full health.',
    tracks: {
      freq: { label: 'Trigger chance', describe: (lvl) => pct(specialChance(lvl)) },
      power: { label: 'Strike damage', describe: (lvl) => `Up to ${pct(lightningPct(lvl))} of full health` },
    },
    enhancement: {
      name: 'Chain Arc',
      icon: '⚡',
      blurb: 'Each strike arcs from the struck rabbit to nearby beasts, searing them too.',
    },
  },
};

const SPECIAL_TRACKS: SpecialTrack[] = ['freq', 'power'];

const pointerToWorld = (event: PointerEvent<SVGElement>): Vector2 => {
  const svg = event.currentTarget.ownerSVGElement ?? (event.currentTarget as SVGSVGElement);
  const rect = svg.getBoundingClientRect();
  const px = ((event.clientX - rect.left) / Math.max(rect.width, 1)) * VIEW_W;
  const py = ((event.clientY - rect.top) / Math.max(rect.height, 1)) * VIEW_H;
  const wx = W_MIN_X + ((px - MARGIN) / PLOT_W) * (W_MAX_X - W_MIN_X);
  const wy = W_MAX_Y - ((py - MARGIN) / PLOT_H) * (W_MAX_Y - W_MIN_Y);
  return { x: wx, y: wy };
};

// Pull back to fire: the grenade flies opposite the drag, harder the further it
// is drawn. Clamping in world space matches the (non-uniform) screen mapping, so
// the visible pouch position lines up with the launch power it produces.
const pullToVelocity = (pointer: Vector2): Vector2 =>
  clampMagnitude(scale(subtract(WORLD.launch, pointer), DRAW_SCALE), MAX_POWER);

// Where the drawn-back grenade sits, clamped to the maximum draw length.
const pouchPoint = (pointer: Vector2): Vector2 =>
  add(WORLD.launch, clampMagnitude(subtract(pointer, WORLD.launch), MAX_DRAW));

const readBest = (): number => {
  if (typeof window === 'undefined') {
    return 0;
  }
  return Number.parseInt(window.localStorage.getItem(STORAGE_KEY) ?? '0', 10) || 0;
};

type ApiStatus = 'checking' | 'online' | 'offline';
type CaerbannogScoreEntry = CaerbannogLeaderboardScore & { id?: string };

export default function CaerbannogDefense({ onExit }: { onExit?: () => void }) {
  const seedRef = useRef(Math.floor(Math.random() * 1e9));
  const [state, setState] = useState<GameState>(() => createGame(seedRef.current));
  const stateRef = useRef(state);
  const [best, setBest] = useState(0);

  const [aim, setAim] = useState<Vector2 | null>(null);
  const aimRef = useRef<Vector2 | null>(null);

  // Cloud leaderboard, shown on the game-over screen. A run token is minted
  // server-side when a siege begins and redeemed once when the score is posted.
  const runIdRef = useRef<string | null>(null);
  // Every input is logged so the server can re-play the run and score it itself.
  const recorderRef = useRef(new ReplayRecorder());
  const startingRef = useRef(false);
  const submittedRef = useRef(false);
  const [apiStatus, setApiStatus] = useState<ApiStatus>('checking');
  const [cloudScores, setCloudScores] = useState<CaerbannogScoreEntry[]>([]);
  const [localScores, setLocalScores] = useState<CaerbannogScoreEntry[]>([]);
  const [playerName, setPlayerName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [isPosting, setIsPosting] = useState(false);
  // Drives the game-over UI (ref guards against a double async submit).
  const [submitted, setSubmitted] = useState(false);

  // Single source of truth: keep the ref in sync so the rAF loop reads fresh state.
  const setGame = useCallback((updater: (prev: GameState) => GameState) => {
    setState((prev) => {
      const next = updater(prev);
      stateRef.current = next;
      return next;
    });
  }, []);

  useEffect(() => {
    setBest(readBest());
  }, []);

  // Persist the best wave whenever it climbs.
  useEffect(() => {
    if (state.bestWave > 0) {
      setBest((prev) => {
        const next = Math.max(prev, state.bestWave);
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(STORAGE_KEY, String(next));
        }
        return next;
      });
    }
  }, [state.bestWave]);

  const loadLocalScores = useCallback((): CaerbannogScoreEntry[] => {
    if (typeof window === 'undefined') {
      return [];
    }
    try {
      const raw = window.localStorage.getItem(CAERBANNOG_DEFAULTS.localStorageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        return selectBestCaerbannogScoresByUniqueName(parsed as CaerbannogScoreEntry[]);
      }
    } catch {
      return [];
    }
    return [];
  }, []);

  const saveLocalScore = useCallback(
    (score: CaerbannogScoreEntry) => {
      const next = selectBestCaerbannogScoresByUniqueName([...loadLocalScores(), score]);
      try {
        window.localStorage.setItem(CAERBANNOG_DEFAULTS.localStorageKey, JSON.stringify(next));
      } catch {
        // Local scores are a bonus path; the game keeps running without storage.
      }
      setLocalScores(next);
      return next;
    },
    [loadLocalScores],
  );

  const refreshLeaderboard = useCallback(async () => {
    try {
      const response = await fetch('/api/caerbannog/leaderboard?limit=10', {
        headers: { accept: 'application/json' },
      });
      if (!response.ok) {
        throw new Error(`Caerbannog leaderboard request failed: ${response.status}`);
      }
      const body = await response.json();
      setCloudScores(Array.isArray(body.scores) ? body.scores : []);
      setApiStatus('online');
    } catch {
      setApiStatus('offline');
    }
  }, []);

  // Ask the server for a run token and its seed. The siege must be played from
  // that seed for the cloud score to replay, so a failed request just means an
  // offline (local-only) run on a random seed.
  const createServerRun = useCallback(async (): Promise<number> => {
    try {
      const response = await fetch('/api/caerbannog/run', {
        method: 'POST',
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(4000), // don't leave the player staring at Begin
      });
      if (!response.ok) {
        throw new Error(`Caerbannog run request failed: ${response.status}`);
      }
      const body = await response.json();
      if (typeof body.runId === 'string' && Number.isInteger(body.seed)) {
        runIdRef.current = body.runId;
        setApiStatus('online');
        return body.seed as number;
      }
      throw new Error('Caerbannog run response was missing its seed');
    } catch {
      runIdRef.current = null;
      setApiStatus('offline');
      return Math.floor(Math.random() * 1e9);
    }
  }, []);

  const handleScoreSubmit = useCallback(async () => {
    const current = stateRef.current;
    if (submittedRef.current) {
      return;
    }

    // Leave the form open so the player can fix the name. The API validator
    // enforces the same rule for anything that bypasses this check.
    if (isBlockedLeaderboardName(playerName)) {
      setNameError('That name cannot go on a shared board. Try another, or roll one.');
      return;
    }

    submittedRef.current = true;
    setSubmitted(true);

    const score: CaerbannogScoreEntry = {
      name: sanitizeLeaderboardName(playerName),
      score: caerbannogScore(current.wave, current.score, current.goldEarned),
      wave: current.wave,
      enemiesSlain: current.score,
      goldCollected: current.goldEarned,
      createdAt: Date.now(),
    };

    saveLocalScore(score);

    if (!runIdRef.current) {
      setApiStatus('offline');
      return;
    }

    setIsPosting(true);
    try {
      const response = await fetch('/api/caerbannog/leaderboard', {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        // No score fields: the server derives them by replaying the log.
        body: JSON.stringify({
          runId: runIdRef.current,
          name: score.name,
          version: REPLAY_VERSION,
          log: recorderRef.current.ops,
        }),
      });
      if (!response.ok) {
        throw new Error(`Caerbannog score submit failed: ${response.status}`);
      }
      const body = await response.json();
      setCloudScores(Array.isArray(body.scores) ? body.scores : []);
      setApiStatus('online');
    } catch {
      setApiStatus('offline');
    } finally {
      setIsPosting(false);
      runIdRef.current = null;
    }
  }, [playerName, saveLocalScore]);

  // Load the leaderboard once on mount.
  useEffect(() => {
    setLocalScores(loadLocalScores());
    void refreshLeaderboard();
  }, [loadLocalScores, refreshLeaderboard]);

  // Real-time loop: only runs while playing, so the intro/intermission/gameover
  // screens stay idle (no wasted frames). Restarts when play resumes.
  useEffect(() => {
    if (state.phase !== 'playing') {
      return undefined;
    }
    let raf = 0;
    let last = performance.now();
    let pending = 0;
    // Fixed timestep: the simulation advances in constant slices however fast
    // frames arrive, which is what lets the server re-play a run exactly. A
    // stalled tab is capped so it can't owe an unbounded backlog of steps.
    const MAX_STEPS_PER_FRAME = 5;
    const tick = (now: number) => {
      pending = Math.min(pending + (now - last), FIXED_STEP_MS * MAX_STEPS_PER_FRAME);
      last = now;
      const steps = Math.floor(pending / FIXED_STEP_MS);
      if (steps > 0) {
        pending -= steps * FIXED_STEP_MS;
        recorderRef.current.steps(steps);
        setGame((prev) => {
          let next = prev;
          for (let i = 0; i < steps; i += 1) {
            next = step(next, FIXED_STEP_MS);
          }
          return next;
        });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [state.phase, setGame]);

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (state.phase !== 'playing') {
      return;
    }
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is best-effort; ignore if the pointer isn't capturable.
    }
    const world = pointerToWorld(event);
    aimRef.current = world;
    setAim(world);
  };

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (!aimRef.current) {
      return;
    }
    const world = pointerToWorld(event);
    aimRef.current = world;
    setAim(world);
  };

  const onPointerUp = () => {
    const target = aimRef.current;
    aimRef.current = null;
    setAim(null);
    if (target) {
      const velocity = pullToVelocity(target);
      if (magnitude(velocity) > 1) {
        recorderRef.current.push(['t', velocity.x, velocity.y]);
        setGame((prev) => throwGrenade(prev, velocity));
      }
    }
  };

  // Mint a fresh server run token and clear the previous submission state so the
  // new siege can post exactly one score when (if) the keep eventually falls.
  // The siege begins only once the server has handed back its seed, so the run
  // it later replays is the run that was played. Offline, a random seed is used.
  const startSiege = async () => {
    if (startingRef.current) {
      return;
    }
    startingRef.current = true;
    submittedRef.current = false;
    runIdRef.current = null;
    setSubmitted(false);
    setPlayerName('');
    try {
      seedRef.current = await createServerRun();
      recorderRef.current.reset();
      recorderRef.current.push(['g']);
      setGame(() => startGame(createGame(seedRef.current)));
    } finally {
      startingRef.current = false;
    }
  };
  const begin = () => void startSiege();
  const restart = () => void startSiege();
  const pickBlessing = (id: BlessingId) => {
    recorderRef.current.push(['b', id]);
    setGame((prev) => chooseBlessing(prev, id));
  };
  const pickSpecial = (weapon: SpecialWeapon) => {
    if (weapon !== 'none') {
      recorderRef.current.push(['p', weapon]);
    }
    setGame((prev) => chooseSpecial(prev, weapon));
  };
  const pickEnhancement = (weapon: SpecialWeapon) => {
    if (weapon !== 'none') {
      recorderRef.current.push(['e', weapon]);
    }
    setGame((prev) => chooseEnhancement(prev, weapon));
  };
  const amplifySpecial = (id: SpecialId, track: SpecialTrack) => {
    recorderRef.current.push(['u', id, track]);
    setGame((prev) => upgradeSpecial(prev, id, track));
  };
  const purchase = (id: ShopId) => {
    recorderRef.current.push(['y', id]);
    setGame((prev) => buyDefense(prev, id));
  };
  const repair = () => {
    recorderRef.current.push(['r']);
    setGame((prev) => repairKeep(prev));
  };
  const continueSiege = () => {
    recorderRef.current.push(['n']);
    setGame((prev) => nextWave(prev));
  };

  const stats = state.stats;

  const leaderboardScores = selectBestCaerbannogScoresByUniqueName(
    apiStatus === 'online' ? cloudScores : localScores,
  );
  const leaderboardLabel = apiStatus === 'online' ? 'Cloud leaderboard' : 'Local leaderboard';
  const runScore = caerbannogScore(state.wave, state.score, state.goldEarned);

  return (
    <section className="not-prose w-full text-[var(--text-primary)]">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="m-0 text-lg font-semibold">The Rabbit of Caerbannog</h3>
        </div>
        <Hud state={state} best={best} />
      </div>

      <div
        className={`relative overflow-hidden rounded-xl border border-[var(--grid-line)] shadow-inner ${
          state.phase === 'playing' ? '' : 'min-h-[70vh] sm:min-h-0'
        }`}
      >
        <svg
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          role="img"
          aria-label="Killer rabbit siege"
          className="block h-auto w-full select-none"
          style={{
            touchAction: 'none',
            cursor: state.phase === 'playing' ? (aim ? 'grabbing' : 'grab') : 'default',
          }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <Scenery />

          {/* Keep on the left, sitting on the ground. */}
          <g transform={`translate(${sx(WORLD.keepX - 4)}, ${sy(0) - (KEEP_SPRITE.rows / 2) * 3})`}>
            <Pixels sprite={KEEP_SPRITE} cell={3} />
          </g>
          {stats.maxCastleHp > 5 && <KeepReinforcements level={stats.maxCastleHp - 5} />}
          {stats.caltropsLevel > 0 && <Caltrops level={stats.caltropsLevel} />}
          {stats.timLevel > 0 && (
            <Tim level={stats.timLevel} clock={state.clock} swing={stats.timSwing} />
          )}
          <Slingshot />

          {/* Explosions (behind rabbits/grenades so sprites stay readable).
              Drawn at the TRUE kill radius from frame one — a world circle, which
              is an ellipse on screen because x/y use different scales — so the
              visible blast matches exactly what took damage at detonation. The
              pixel frames swap with age (no alpha fades) to match the other sprites. */}
          {state.explosions.map((boom) => {
            const t = Math.min(0.999, boom.age / boom.ttl);
            const frame = EXPLOSION_FRAMES[Math.floor(t * EXPLOSION_FRAMES.length)];
            const cw = (boom.radius * SX * 2) / EXPLOSION_GRID;
            const ch = (boom.radius * SY * 2) / EXPLOSION_GRID;
            const left = sx(boom.pos.x) - boom.radius * SX;
            const top = sy(boom.pos.y) - boom.radius * SY;
            return (
              <g key={boom.id} shapeRendering="crispEdges">
                {frame.map((run, i) => (
                  <rect
                    key={i}
                    x={left + run.x * cw}
                    y={top + run.y * ch}
                    width={run.w * cw}
                    height={ch}
                    fill={run.fill}
                  />
                ))}
              </g>
            );
          })}

          {/* Holy fire patches from enhanced cluster bomblets (behind rabbits). */}
          {state.firePatches.map((fire) => {
            const t = fire.age / fire.ttl;
            // Burn at full strength, then fade out over the last fifth of its life.
            const opacity = t < 0.8 ? 1 : Math.max(0, 1 - (t - 0.8) / 0.2);
            return (
              <FirePatchFlames
                key={fire.id}
                cx={sx(fire.x)}
                groundY={sy(0)}
                halfW={fire.radius * SX}
                phase={fire.age}
                opacity={opacity}
              />
            );
          })}

          {state.rabbits.map((rabbit) => {
            const px = sx(rabbit.x);
            const py = sy(rabbit.y);
            const cell = 2 * rabbitTraits(rabbit.kind, state.wave).scale;
            const isKnight = rabbit.kind === 'knight';
            const spriteRows = isKnight ? KNIGHT_ROWS : 16;
            return (
              <g key={rabbit.id}>
                {isKnight ? (
                  // Front-facing, anchored at the feet — no horizontal flip.
                  <g transform={`translate(${px}, ${py})`}>
                    <KnightFigure limbs={knightLimbs(state.wave)} phase={rabbit.hopPhase} cell={cell} />
                  </g>
                ) : (
                  // scaled -1 to face the keep; sprite is authored facing right
                  <g transform={`translate(${px}, ${py}) scale(-1, 1)`}>
                    <BunnySprite frame="hop" cell={cell} palette={RABBIT_PALETTES[rabbit.kind]} />
                  </g>
                )}
                {rabbit.maxHp > 1 && (
                  <RabbitHealth
                    x={px}
                    topY={py - spriteRows * cell - 6}
                    hp={rabbit.hp}
                    maxHp={rabbit.maxHp}
                    kind={rabbit.kind}
                  />
                )}
              </g>
            );
          })}

          {state.rewardPopups.map((popup) => {
            const t = popup.age / popup.ttl;
            return (
              <text
                key={popup.id}
                x={sx(popup.pos.x)}
                y={sy(popup.pos.y) - t * 24}
                textAnchor="middle"
                fontSize={popup.tone === 'boss' ? 15 : 12}
                fontWeight="900"
                fill={popup.tone === 'boss' ? '#fca5a5' : '#fde68a'}
                stroke="#0f172a"
                strokeWidth={3}
                paintOrder="stroke"
                opacity={1 - t}
              >
                {popup.text}
              </text>
            );
          })}

          {state.zaps.map((zap) => {
            const lightning = zap.tone === 'lightning';
            return (
              <g key={zap.id} opacity={1 - zap.age / zap.ttl}>
                <line
                  x1={sx(zap.from.x)}
                  y1={sy(zap.from.y)}
                  x2={sx(zap.to.x)}
                  y2={sy(zap.to.y)}
                  stroke={lightning ? '#60a5fa' : '#fb923c'}
                  strokeWidth={lightning ? 5 : 6}
                  strokeLinecap="round"
                  opacity={0.45}
                />
                <line
                  x1={sx(zap.from.x)}
                  y1={sy(zap.from.y)}
                  x2={sx(zap.to.x)}
                  y2={sy(zap.to.y)}
                  stroke={lightning ? '#e0f2fe' : '#fde68a'}
                  strokeWidth={2}
                  strokeLinecap="round"
                />
              </g>
            );
          })}

          {state.grenades.map((grenade) => {
            const angle =
              grenade.state === 'flying'
                ? (Math.atan2(-grenade.vel.y, grenade.vel.x) * 180) / Math.PI
                : 0;
            const count = Math.ceil(grenade.fuse / (stats.fuseTime / 3 || 1));
            return (
              <g key={grenade.id} transform={`translate(${sx(grenade.pos.x)}, ${sy(grenade.pos.y)})`}>
                <g transform={`rotate(${angle})`}>
                  {/* Cluster bomblets are drawn smaller than a full grenade. */}
                  <Pixels sprite={GRENADE_SPRITE} cell={grenade.clusterChild ? 1.3 : 2} />
                </g>
                {grenade.state === 'fuse' && !grenade.clusterChild && (
                  <text
                    x={0}
                    y={-22}
                    textAnchor="middle"
                    fontSize="18"
                    fontWeight="900"
                    fill="#fde68a"
                    stroke="#78350f"
                    strokeWidth={0.6}
                  >
                    {Math.min(3, Math.max(1, count))}
                  </text>
                )}
              </g>
            );
          })}

          {/* Loaded grenade resting in the sling, drawn back as the player pulls. */}
          {state.phase === 'playing' && <SlingPull aim={aim} canFire={stats.ammo > 0} />}
        </svg>

        {state.phase === 'playing' && state.announcementTimer > 0 && (
          <div className="pointer-events-none absolute inset-x-0 top-4 flex justify-center px-4">
            <div className="rounded-xl border border-red-400/70 bg-red-950/90 px-5 py-2 text-center text-white shadow-xl">
              <p className="m-0 text-[10px] font-bold uppercase tracking-[0.28em] text-red-200">
                Milestone wave {state.wave}
              </p>
              <p className="m-0 text-base font-black">
                {state.wave % 10 === 0
                  ? 'The Black Knight approaches'
                  : 'The White Rabbit approaches'}
              </p>
            </div>
          </div>
        )}

        {state.phase === 'intro' && (
          <Overlay>
            <p className="mt-3 mb-0 max-w-md text-sm leading-6 text-slate-200">
              That&apos;s no ordinary rabbit. Waves of the beasts pour from the Cave of
              Caerbannog toward Arthur&apos;s keep. Draw back the holy slingshot and release
              to fling the Holy Hand Grenade of Antioch. 
            </p>
            <button type="button" onClick={begin} className={primaryBtn}>
              Begin the Siege
            </button>
          </Overlay>
        )}

        {state.phase === 'intermission' && (
          <Overlay>
            <div className="mx-auto flex w-full max-w-3xl flex-col items-center py-3">
              <p className="m-0 text-xs font-semibold uppercase tracking-[0.2em] text-sky-300">
                Wave {state.wave} repelled · {state.gold} gold
              </p>
              <p className="mt-1 mb-0 text-xs text-slate-300">
                This wave: <strong className="text-amber-300">+{state.waveGoldEarned} gold</strong>
                {' · '}{state.precisionKillsThisWave} precision {state.precisionKillsThisWave === 1 ? 'kill' : 'kills'}
                {' · '}{state.waveInterest} interest
              </p>

              {/* One choice per screen, in order: bonus weapon -> blessing -> keep. */}
              {state.specialPending ? (() => {
                const offered = offerableSpecials(stats);
                const choosing = offered.length > 1;
                return (
                  <>
                    <h2 className="mt-3 mb-0 text-xl font-black text-white">
                      {choosing ? 'Claim a special weapon' : 'Claim your second special'}
                    </h2>
                    <p className="mt-1 mb-0 text-xs text-slate-300">
                      {choosing
                        ? 'Tis but a scratch. Pick one secondary effect for your grenades.'
                        : 'Just a flesh wound! The remaining special weapon is yours to wield.'}
                    </p>
                    <div className={`mt-3 grid w-full gap-2 ${choosing ? 'sm:grid-cols-2' : ''}`}>
                      {offered.map((id) => {
                        const info = SPECIAL_INFO[id];
                        const sky = id === 'lightning';
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => pickSpecial(id)}
                            className={`flex flex-col gap-1 rounded-xl border p-3 text-left transition ${
                              sky
                                ? 'border-sky-400/50 bg-sky-950/80 hover:border-sky-300 hover:bg-sky-900/80'
                                : 'border-amber-400/50 bg-amber-950/80 hover:border-amber-300 hover:bg-amber-900/80'
                            }`}
                          >
                            <span className={`text-sm font-bold ${sky ? 'text-sky-100' : 'text-amber-100'}`}>
                              {info.icon} {info.name}
                            </span>
                            <span className={`text-xs leading-5 ${sky ? 'text-sky-50/75' : 'text-amber-50/75'}`}>
                              {info.blurb}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                );
              })() : state.enhancementPending ? (() => {
                const offered = offerableEnhancements(stats);
                const choosing = offered.length > 1;
                return (
                  <>
                    <h2 className="mt-3 mb-0 text-xl font-black text-white">
                      {choosing ? 'Empower a special weapon' : 'Empower your last special'}
                    </h2>
                    <p className="mt-1 mb-0 text-xs text-slate-300">
                      {choosing
                        ? 'The Black Knight loses another limb. Bestow a one-time effect on one of your weapons.'
                        : 'Another limb falls — your remaining weapon claims its effect.'}
                    </p>
                    <div className={`mt-3 grid w-full gap-2 ${choosing ? 'sm:grid-cols-2' : ''}`}>
                      {offered.map((id) => {
                        const enh = SPECIAL_INFO[id].enhancement;
                        const sky = id === 'lightning';
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => pickEnhancement(id)}
                            className={`flex flex-col gap-1 rounded-xl border p-3 text-left transition ${
                              sky
                                ? 'border-sky-400/50 bg-sky-950/80 hover:border-sky-300 hover:bg-sky-900/80'
                                : 'border-amber-400/50 bg-amber-950/80 hover:border-amber-300 hover:bg-amber-900/80'
                            }`}
                          >
                            <span className={`text-sm font-bold ${sky ? 'text-sky-100' : 'text-amber-100'}`}>
                              {enh.icon} {enh.name}
                            </span>
                            <span className={`text-xs leading-5 ${sky ? 'text-sky-50/75' : 'text-amber-50/75'}`}>
                              {enh.blurb}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                );
              })() : state.blessingPending ? (
                <>
                  <h2 className="mt-3 mb-0 text-xl font-black text-white">Choose a grenade blessing</h2>
                  <div className="mt-3 grid w-full gap-2 sm:grid-cols-3">
                    {state.offer.map((id) => {
                      const blessing = BLESSINGS.find((item) => item.id === id)!;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => pickBlessing(id)}
                          className="flex flex-col gap-1 rounded-xl border border-amber-400/50 bg-amber-950/80 p-3 text-left transition hover:border-amber-300 hover:bg-amber-900/80"
                        >
                          <span className="text-sm font-bold text-amber-100">{blessing.name}</span>
                          <span className="text-xs leading-5 text-amber-50/75">{blessing.description}</span>
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : (
                <>
                  <div className="mt-3 flex w-full items-end justify-between gap-3 text-left">
                    <h2 className="m-0 text-lg font-black text-white">Fortify the keep</h2>
                    <span className="shrink-0 font-mono text-sm font-bold text-amber-300">{state.gold} gold</span>
                  </div>
                  <div className="mt-2 grid w-full gap-2 sm:grid-cols-3">
                    {SHOP.map((item) => {
                      const level = item.level(stats);
                      const maxed = level >= item.maxLevel;
                      const cost = item.cost(level);
                      const affordable = canBuy(stats, state.gold, item.id);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => purchase(item.id)}
                          disabled={!affordable}
                          className="flex min-h-28 flex-col rounded-xl border border-slate-500/70 bg-slate-950/80 p-3 text-left transition enabled:hover:border-sky-300 enabled:hover:bg-slate-900 disabled:cursor-not-allowed disabled:opacity-55"
                        >
                          <span className="flex items-center justify-between gap-2 text-sm font-bold text-white">
                            {item.name}
                            <span className="font-mono text-[11px] text-slate-300">Lv {level}/{item.maxLevel}</span>
                          </span>
                          <span className="mt-1 text-[11px] leading-4 text-slate-300">{item.detail(level)}</span>
                          <span className="mt-auto pt-2 font-mono text-xs font-bold text-amber-300">
                            {maxed ? 'MAXED' : `${cost} gold`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={repair}
                    disabled={!canRepairKeep(state)}
                    className="mt-2 flex w-full items-center justify-between rounded-lg border border-emerald-500/60 bg-emerald-950/70 px-3 py-2 text-left text-xs text-emerald-100 transition enabled:hover:border-emerald-300 enabled:hover:bg-emerald-900/70 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <span>
                      <strong>Patch one breach</strong> · restore one keep heart
                    </span>
                    <span className="font-mono font-bold text-amber-300">
                      {stats.castleHp >= stats.maxCastleHp ? 'KEEP FULL' : `${repairCost(state.wave)} gold`}
                    </span>
                  </button>
                  {SPECIAL_IDS.filter((id) => stats.specials[id].owned).map((id) => {
                    const info = SPECIAL_INFO[id];
                    const special = stats.specials[id];
                    return (
                      <div key={id} className="mt-2 w-full">
                        <p className="m-0 text-xs font-bold text-indigo-200">
                          {info.icon} {info.name}
                          {special.enhanced && (
                            <span className="ml-2 font-normal text-indigo-300/80">
                              {info.enhancement.icon} {info.enhancement.name}
                            </span>
                          )}
                        </p>
                        <div className="mt-1 grid gap-2 sm:grid-cols-2">
                          {SPECIAL_TRACKS.map((track) => {
                            const level = track === 'freq' ? special.freqLevel : special.powerLevel;
                            const maxed = level >= MAX_SPECIAL_LEVEL;
                            const meta = info.tracks[track];
                            return (
                              <button
                                key={track}
                                type="button"
                                onClick={() => amplifySpecial(id, track)}
                                disabled={!canUpgradeSpecial(state, id, track)}
                                className="flex items-center justify-between gap-2 rounded-lg border border-indigo-500/60 bg-indigo-950/70 px-3 py-2 text-left text-xs text-indigo-100 transition enabled:hover:border-indigo-300 enabled:hover:bg-indigo-900/70 disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                <span>
                                  <strong>{meta.label}</strong> · {meta.describe(level)}
                                  {!maxed && <> → {meta.describe(level + 1)}</>}
                                </span>
                                <span className="shrink-0 font-mono font-bold text-amber-300">
                                  {maxed ? 'MAXED' : `${specialUpgradeCost(level)} gold`}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                  <button type="button" onClick={continueSiege} className={primaryBtn}>
                    Begin wave {state.wave + 1}
                  </button>
                </>
              )}
            </div>
          </Overlay>
        )}

        {(state.phase === 'gameover' || state.phase === 'victory') && (
          <Overlay>
            <div className="mx-auto flex w-full max-w-md flex-col items-center py-2">
              {state.phase === 'victory' ? (
                <>
                  <h2 className="m-0 text-2xl font-black text-amber-300">Caerbannog is cleared!</h2>
                  <p className="mt-2 mb-0 text-sm text-slate-200">
                    The Black Knight is but a torso; we'll call it a draw. You repelled all{' '}
                    <strong className="text-white">{FINAL_WAVE} waves</strong>
                    {' · '}rabbits felled: {state.score}
                    {best > 0 && <> · best: wave {best}</>}
                  </p>
                </>
              ) : (
                <>
                  <h2 className="m-0 text-2xl font-black text-[#ef4444]">The keep has fallen</h2>
                  <p className="mt-2 mb-0 text-sm text-slate-200">
                    You held until <strong className="text-white">wave {state.wave}</strong>
                    {' · '}rabbits felled: {state.score}
                    {best > 0 && <> · best: wave {best}</>}
                  </p>
                </>
              )}

              <div className="mt-3 w-full rounded-xl border border-amber-400/40 bg-amber-950/40 px-4 py-3 text-center">
                <p className="m-0 text-[10px] font-bold uppercase tracking-[0.28em] text-amber-300">Final score</p>
                <p className="m-0 text-3xl font-black text-amber-200">{runScore.toLocaleString()}</p>
                <p className="mt-1 mb-0 text-[11px] text-slate-300">
                  wave {state.wave} × {state.score} felled + {state.goldEarned} gold gathered
                </p>
              </div>

              {!submitted ? (
                <form
                  className="mt-3 flex w-full flex-col gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void handleScoreSubmit();
                  }}
                >
                  <div className="flex w-full gap-2">
                    <input
                      value={playerName}
                      onChange={(event) => {
                        setPlayerName(event.target.value);
                        setNameError(null);
                      }}
                      maxLength={24}
                      placeholder="Name for the leaderboard"
                      className="w-full rounded-lg border border-[var(--grid-line)] bg-[var(--bg-primary)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent-blue)]"
                      autoComplete="off"
                    />
                    <button
                      type="button"
                      title="Roll a random name"
                      onClick={() => {
                        setPlayerName(generateLeaderboardName());
                        setNameError(null);
                      }}
                      className={`${ghostBtn} mt-0 shrink-0`}
                    >
                      <Dices size={15} aria-hidden="true" className="mr-1 inline align-[-2px]" />
                      Roll
                    </button>
                  </div>
                  {nameError ? (
                    <p role="alert" className="m-0 text-xs text-[var(--accent-red)]">
                      {nameError}
                    </p>
                  ) : null}
                  <div className="flex justify-center gap-2">
                    <button type="submit" disabled={isPosting} className={`${primaryBtn} mt-0 disabled:opacity-50`}>
                      <Trophy size={15} aria-hidden="true" className="mr-1 inline align-[-2px]" />
                      {isPosting ? 'Posting…' : 'Submit score'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        submittedRef.current = true;
                        setSubmitted(true);
                      }}
                      className={`${ghostBtn} mt-0`}
                    >
                      Skip
                    </button>
                  </div>
                </form>
              ) : (
                <p className="mt-3 mb-0 text-xs text-slate-300">
                  {isPosting ? 'Posting score…' : 'Score recorded below.'}
                </p>
              )}

              <Leaderboard
                label={leaderboardLabel}
                status={apiStatus}
                scores={leaderboardScores}
              />

              <div className="mt-4 flex gap-2">
                <button type="button" onClick={restart} className={primaryBtn}>
                  {state.phase === 'victory' ? 'Play Again' : 'Try Again'}
                </button>
                {onExit && (
                  <button type="button" onClick={onExit} className={ghostBtn}>
                    Run away!
                  </button>
                )}
              </div>
            </div>
          </Overlay>
        )}
      </div>
    </section>
  );
}

// --- Subcomponents ---------------------------------------------------------

const primaryBtn =
  'mt-4 rounded-lg border border-[var(--accent-blue)] bg-[var(--accent-blue)] px-4 py-2 text-sm font-semibold text-[var(--on-accent)] transition hover:brightness-110';
const ghostBtn =
  'mt-4 rounded-lg border border-[var(--grid-line)] bg-[var(--bg-primary)] px-4 py-2 text-sm font-semibold text-[var(--text-primary)] transition hover:border-[var(--accent-blue)]';

function Overlay({ children }: { children: ReactNode }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center overflow-y-auto bg-black/65 p-4 text-center text-white backdrop-blur-sm">
      <div className="my-auto flex w-full flex-col items-center">{children}</div>
    </div>
  );
}

function formatScoreDate(createdAt: number) {
  if (!Number.isFinite(createdAt) || createdAt <= 0) {
    return '--';
  }
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(new Date(createdAt));
}

function Leaderboard({
  label,
  status,
  scores,
}: {
  label: string;
  status: ApiStatus;
  scores: CaerbannogScoreEntry[];
}) {
  return (
    <div className="mt-4 w-full rounded-xl border border-[var(--grid-line)] bg-slate-950/50 p-3 text-left">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h3 className="m-0 text-sm font-semibold text-white">{label}</h3>
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400">
          {status === 'online' ? <Cloud size={14} /> : <WifiOff size={14} />}
          {status}
        </span>
      </div>
      {scores.length > 0 ? (
        <ol className="m-0 list-none space-y-0 p-0">
          {scores.map((score, index) => (
            <li
              key={`${score.id ?? score.name}-${score.score}-${index}`}
              className="grid grid-cols-[1.75rem_minmax(0,1fr)_auto] items-center gap-2 border-b border-[var(--grid-line)] py-1.5 text-sm last:border-b-0"
            >
              <span className="text-right font-semibold text-slate-400">#{index + 1}</span>
              <span className="min-w-0">
                <span className="block truncate font-semibold text-white">{score.name}</span>
                <span className="block text-[10px] text-slate-400">
                  wave {score.wave} · {formatScoreDate(score.createdAt)}
                </span>
              </span>
              <span className="font-mono font-bold text-amber-300">{score.score.toLocaleString()}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="m-0 text-xs text-slate-400">No scores yet — be the first to hold the keep.</p>
      )}
    </div>
  );
}

// A fixed-width, continuous bar remains readable when late-wave HP reaches the
// double digits. Fractional damage is represented by the exact fill width.
function RabbitHealth({
  x,
  topY,
  hp,
  maxHp,
  kind,
}: {
  x: number;
  topY: number;
  hp: number;
  maxHp: number;
  kind: RabbitKind;
}) {
  const big = kind === 'boss' || kind === 'knight';
  const width = kind === 'boss' ? 68 : kind === 'knight' ? 60 : kind === 'brute' ? 48 : 38;
  const height = big ? 7 : 4;
  const startX = x - width / 2;
  const ratio = Math.max(0, Math.min(1, hp / maxHp));
  const healthy =
    kind === 'boss'
      ? '#f87171'
      : kind === 'knight'
        ? '#dc2626'
        : kind === 'brute'
          ? '#60a5fa'
          : '#4ade80';
  const fill = ratio > 0.6 ? healthy : ratio > 0.3 ? '#facc15' : '#fb7185';
  const stroke = big ? '#fef2f2' : '#0f172a';
  return (
    <g shapeRendering="crispEdges">
      <rect x={startX} y={topY} width={width} height={height} rx={1} fill="rgba(15,23,42,0.75)" />
      <rect x={startX} y={topY} width={width * ratio} height={height} rx={1} fill={fill} />
      <rect x={startX} y={topY} width={width} height={height} rx={1} fill="none" stroke={stroke} strokeWidth={big ? 1.5 : 0.75} />
    </g>
  );
}

// The Black Knight, assembled from its limb parts so each can be dropped (and
// replaced with a bloody stump) on later appearances. Legs alternate and the
// whole figure sways as he marches; a limbless torso just hops in on `phase`.
function KnightPart({ part, cell, dy = 0 }: { part: KnightPartName; cell: number; dy?: number }) {
  const sprite = KNIGHT_PARTS[part];
  return (
    <g transform={dy ? `translate(0, ${dy})` : undefined} shapeRendering="crispEdges">
      {sprite.pixels.map((px, i) => (
        <rect
          key={i}
          x={(px.x - KNIGHT_COLS / 2) * cell}
          y={(px.y - (KNIGHT_ROWS - 1)) * cell}
          width={cell}
          height={cell}
          fill={px.fill}
        />
      ))}
    </g>
  );
}

function KnightStump({ part, cell }: { part: keyof typeof KNIGHT_STUMPS; cell: number }) {
  return (
    <g shapeRendering="crispEdges">
      {KNIGHT_STUMPS[part].map((px, i) => (
        <rect
          key={i}
          x={(px.x - KNIGHT_COLS / 2) * cell}
          y={(px.y - (KNIGHT_ROWS - 1)) * cell}
          width={cell}
          height={cell}
          fill={px.fill}
        />
      ))}
    </g>
  );
}

function KnightFigure({ limbs, phase, cell }: { limbs: number; phase: number; cell: number }) {
  // Removal order matches the sketch: left arm, right arm, then the legs.
  const present = {
    armL: limbs >= 4,
    armR: limbs >= 3,
    legL: limbs >= 2,
    legR: limbs >= 1,
  };
  const stepCycle = Math.sin(phase);
  const sway = stepCycle * 2.4; // degrees of marching sway about the feet
  const lift = cell * 0.55; // how far the trailing boot lifts each step
  const legLDy = present.legL && stepCycle > 0 ? -lift : 0;
  const legRDy = present.legR && stepCycle < 0 ? -lift : 0;
  return (
    <g transform={`rotate(${sway})`}>
      {present.legL ? <KnightPart part="legL" cell={cell} dy={legLDy} /> : <KnightStump part="legL" cell={cell} />}
      {present.legR ? <KnightPart part="legR" cell={cell} dy={legRDy} /> : <KnightStump part="legR" cell={cell} />}
      <KnightPart part="body" cell={cell} />
      {present.armL ? <KnightPart part="armL" cell={cell} /> : <KnightStump part="armL" cell={cell} />}
      {present.armR ? <KnightPart part="armR" cell={cell} /> : <KnightStump part="armR" cell={cell} />}
    </g>
  );
}

function KeepReinforcements({ level }: { level: number }) {
  return (
    <g aria-label={`Keep reinforcement level ${level}`}>
      <rect
        x={sx(0.8)}
        y={sy(6.8)}
        width={sx(7.4) - sx(0.8)}
        height={sy(0) - sy(6.8)}
        fill="none"
        stroke="#cbd5e1"
        strokeWidth={Math.min(5, 1.5 + level * 0.55)}
        opacity={0.45 + Math.min(level, 4) * 0.1}
      />
    </g>
  );
}

function Caltrops({ level }: { level: number }) {
  const count = 8 + level * 3;
  const edge = WORLD.keepX + WORLD.caltropsZone;
  return (
    <g aria-label={`Caltrops level ${level}`} stroke="#d1d5db" strokeWidth={1 + level * 0.15} opacity={0.8}>
      {Array.from({ length: count }, (_, i) => {
        const x = WORLD.keepX + 1.2 + ((i * 7.1) % (WORLD.caltropsZone - 2));
        const px = sx(Math.min(x, edge));
        const py = sy(0) - 1 - (i % 2) * 2;
        return <path key={i} d={`M ${px - 4} ${py} L ${px} ${py - 7} L ${px + 4} ${py}`} fill="none" />;
      })}
    </g>
  );
}

// A patch of holy fire on the ground: a charred base and a row of flickering
// flame tongues whose height wavers with the patch's age.
function FirePatchFlames({
  cx,
  groundY,
  halfW,
  phase,
  opacity,
}: {
  cx: number;
  groundY: number;
  halfW: number;
  phase: number;
  opacity: number;
}) {
  const tongues = 5;
  return (
    <g opacity={opacity} aria-hidden="true">
      <ellipse cx={cx} cy={groundY - 2} rx={halfW} ry={5} fill="#7c2d12" opacity={0.55} />
      {Array.from({ length: tongues }, (_, i) => {
        const f = (i / (tongues - 1) - 0.5) * 2; // -1 .. 1 across the patch
        const fx = cx + f * halfW * 0.78;
        const flick = 1 + 0.35 * Math.sin(phase * 9 + i * 1.7);
        const h = (11 + (i % 2) * 6) * flick;
        const w = 5 + (i % 2) * 1.5;
        return (
          <g key={i}>
            <path d={`M ${fx - w} ${groundY} Q ${fx} ${groundY - h} ${fx + w} ${groundY} Z`} fill="#f97316" />
            <path
              d={`M ${fx - w * 0.5} ${groundY} Q ${fx} ${groundY - h * 0.6} ${fx + w * 0.5} ${groundY} Z`}
              fill="#fde68a"
            />
          </g>
        );
      })}
    </g>
  );
}

function Tim({ level, clock, swing }: { level: number; clock: number; swing: number }) {
  const x = sx(WORLD.tim.x);
  const baseY = sy(WORLD.tim.y);
  const bob = Math.sin(clock * 2.2) * 3; // gentle hover, as if levitating
  // `swing` counts down from TIM_SWING_TIME, so p runs 0 -> 1 across one cast.
  const p = swing > 0 ? 1 - swing / TIM_SWING_TIME : 0;
  const arc = Math.sin(p * Math.PI); // 0 -> 1 -> 0 over the swing
  const swingAngle = -14 * arc; // lean into the swing and back
  return (
    <g aria-label={`Tim the Enchanter level ${level}`} transform={`translate(${x}, ${baseY + bob})`}>
      <g transform={`rotate(${swingAngle})`}>
        <Pixels sprite={TIM_SPRITE} cell={2} />
      </g>
      {swing > 0 && (
        // A spark of magic flaring at the staff's flame as he casts.
        <circle cx={16} cy={-8} r={3 + 5 * arc} fill="#fff7ae" opacity={0.85 * arc} />
      )}
    </g>
  );
}

function Pixels({ sprite, cell }: { sprite: PixelSprite; cell: number }) {
  return (
    <g shapeRendering="crispEdges">
      {sprite.pixels.map((px, i) => (
        <rect
          key={i}
          x={(px.x - sprite.cols / 2) * cell}
          y={(px.y - sprite.rows / 2) * cell}
          width={cell}
          height={cell}
          fill={px.fill}
        />
      ))}
    </g>
  );
}

function Scenery() {
  return (
    <g>
      <defs>
        <linearGradient id="caer-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={COLORS.skyTop} />
          <stop offset="100%" stopColor={COLORS.skyBottom} />
        </linearGradient>
      </defs>
      <rect x={0} y={0} width={VIEW_W} height={VIEW_H} fill="url(#caer-sky)" />
      {/* Ground */}
      <rect x={0} y={sy(0)} width={VIEW_W} height={VIEW_H - sy(0)} fill={COLORS.ground} />
      <rect x={0} y={sy(0)} width={VIEW_W} height={4} fill={COLORS.groundDark} />
      {/* Cave of Caerbannog on the right, where the rabbits emerge. */}
      <path
        d={`M ${sx(94)} ${sy(0)} Q ${sx(94)} ${sy(20)} ${sx(99)} ${sy(20)} Q ${sx(101)} ${sy(20)} ${sx(101)} ${sy(0)} Z`}
        fill={COLORS.cave}
      />
    </g>
  );
}

// The wooden slingshot frame: a trunk rising from the ground that splits into
// two prongs. The elastic bands and the grenade are drawn separately (SlingPull)
// so they can render on top of the rabbits.
function Slingshot() {
  const base = sy(0);
  const forkY = LAUNCH_PY - 2; // where the trunk splits, just below the prongs
  return (
    <g stroke="#78350f" strokeLinecap="round" fill="none">
      <line x1={LAUNCH_PX} y1={base} x2={LAUNCH_PX} y2={forkY} strokeWidth={5} />
      <line x1={LAUNCH_PX} y1={forkY} x2={FORK_LEFT.x} y2={FORK_LEFT.y} strokeWidth={4} />
      <line x1={LAUNCH_PX} y1={forkY} x2={FORK_RIGHT.x} y2={FORK_RIGHT.y} strokeWidth={4} />
    </g>
  );
}

// The loaded grenade and the two elastic bands. At rest the grenade sits in the
// pouch at the launch point; while the player pulls, it is drawn back (clamped to
// MAX_DRAW) and the bands stretch with it. No trajectory, arrow, or label — the
// pull itself is the aim.
function SlingPull({ aim, canFire }: { aim: Vector2 | null; canFire: boolean }) {
  const pouch = aim ? pouchPoint(aim) : WORLD.launch;
  const cx = sx(pouch.x);
  const cy = sy(pouch.y);
  const dir = subtract(WORLD.launch, pouch); // launch direction (world, y-up)
  const angle = aim ? (Math.atan2(-dir.y, dir.x) * 180) / Math.PI : 0;
  const drawn = aim ? magnitude(dir) / MAX_DRAW : 0; // 0..1 fraction of full power
  const band = canFire ? COLORS.aim : '#94a3b8';
  return (
    <g>
      <line x1={FORK_LEFT.x} y1={FORK_LEFT.y} x2={cx} y2={cy} stroke={band} strokeWidth={3} strokeLinecap="round" />
      <line x1={FORK_RIGHT.x} y1={FORK_RIGHT.y} x2={cx} y2={cy} stroke={band} strokeWidth={3} strokeLinecap="round" />
      {canFire && (
        <g transform={`translate(${cx}, ${cy})`} opacity={aim ? 0.6 + 0.4 * drawn : 1}>
          <g transform={`rotate(${angle})`}>
            <Pixels sprite={GRENADE_SPRITE} cell={2} />
          </g>
        </g>
      )}
    </g>
  );
}

function Hud({ state, best }: { state: GameState; best: number }) {
  const { stats } = state;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-sm">
      <span className="font-semibold">Wave {Math.max(1, state.wave)}</span>
      <span aria-label="keep health" title="Keep health">
        {Array.from({ length: stats.maxCastleHp }, (_, i) => (
          <span key={i} style={{ color: i < stats.castleHp ? '#ef4444' : '#475569' }}>
            ♥
          </span>
        ))}
      </span>
      <span title="Grenades ready">
        <span className="text-[var(--text-muted)]">grenades </span>
        <span className="font-semibold">
          {stats.ammo}/{stats.maxAmmo}
        </span>
      </span>
      <span className="text-[var(--text-muted)]">
        felled <span className="font-semibold text-[var(--text-primary)]">{state.score}</span>
      </span>
      <span title="Gold available for defenses" className="font-semibold text-amber-500">
        {state.gold} gold
      </span>
      {SPECIAL_IDS.filter((id) => stats.specials[id].owned).map((id) => {
        const special = stats.specials[id];
        const info = SPECIAL_INFO[id];
        return (
          <span
            key={id}
            title={`${info.name}: ${pct(specialChance(special.freqLevel))} to trigger`}
            className="font-semibold text-indigo-300"
          >
            {info.icon} {pct(specialChance(special.freqLevel))}
          </span>
        );
      })}
      {best > 0 && <span className="text-[var(--text-muted)]">best W{best}</span>}
    </div>
  );
}
