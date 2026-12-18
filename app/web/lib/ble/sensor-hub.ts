/// <reference types="web-bluetooth" />
// Web Bluetooth connection to the trainer, heart rate strap and power meter. Browser only (Chrome/Edge).

import {
  ControlOp,
  ControlResult,
  GATT,
  MachineStatus,
  controlPoint,
  crankCadence,
  describeControlResponse,
  parseControlResponse,
  parseMachineStatus,
  parseCyclingPower,
  parseHeartRate,
  parseIndoorBikeData,
  shortUuid,
  type CyclingPowerMeasurement,
} from "./protocol";
import { deviceKind } from "./catalog";
import { WATCH_STALE_MS, type HeartSource, type WatchStatus } from "./heart-source";
import { connectGatt, findRemembered, forgetDevice, rememberDevice, remembered } from "./devices";
import { PowerMatch } from "./power-match";

export type SensorKind = "trainer" | "heartRate" | "powerMeter";

/** Whose power is shown, recorded and steered by: the trainer's, or the power meter's (pedals). */
export type PowerSource = "trainer" | "powerMeter";

/**
 * idle: not connected (it may still be remembered). connecting: first connect. reconnecting: it
 * dropped and we're getting it back. lost: it dropped and didn't come back.
 */
export type LinkStatus = "idle" | "connecting" | "connected" | "reconnecting" | "lost";

export interface SensorLink {
  status: LinkStatus;
  /** The device's name: the connected one, or the remembered one when idle. */
  name?: string;
  /** Not connected, but listening for it: it connects by itself as soon as it wakes up. */
  waiting?: boolean;
}

export const SENSOR_SERVICE: Record<SensorKind, number> = {
  trainer: GATT.service.fitnessMachine,
  heartRate: GATT.service.heartRate,
  powerMeter: GATT.service.cyclingPower,
};

const RECONNECT_ATTEMPTS = 6;
/** While waiting for a sensor: how often to renew the listen, or to try it blind when Chrome can't listen. */
const WAIT_RETRY_MS = 30_000;
/**
 * A connected sensor that has sent nothing this long shows no reading instead of its last one.
 * Straps, trainers and power meters all send at least about once a second while awake.
 */
export const SENSOR_QUIET_MS = 5_000;
/**
 * This long without a word and the link counts as dropped, even if the OS never said so (it
 * doesn't when Bluetooth is turned off and on): it's disconnected and reconnected.
 */
export const SENSOR_SILENT_MS = 15_000;
const WATCHDOG_MS = 1_000;
/** A trainer that refuses control (often still holding the link it just lost) is asked again this often, a few times. */
export const CONTROL_RETRY_MS = 3_000;
export const CONTROL_RETRIES = 4;

export type SensorLogLevel = "info" | "warn" | "error";
type SensorLog = (level: SensorLogLevel, message: string) => void;
let sensorLog: SensorLog = () => undefined;
/**
 * Where SensorHub writes its connection log (connects, drops, what the trainer answered). The app
 * points it at the activity log, which riders can attach to feedback.
 */
export function setSensorLog(log: SensorLog) {
  sensorLog = log;
}

const LABEL: Record<SensorKind, string> = { trainer: "Trainer", heartRate: "Heart rate", powerMeter: "Power meter" };
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The polyfill's GATT server can ask the OS whether the link is still up; Chrome's can't. */
type OsServer = BluetoothRemoteGATTServer & { stillConnected?: () => Promise<boolean | undefined> };

export interface SensorState {
  /** Names of the connected sensors. */
  connected: Partial<Record<SensorKind, string>>;
  links: Record<SensorKind, SensorLink>;
  /** From the power source in use. */
  powerWatts?: number;
  /** Time of the latest reading from the active power source. */
  powerReadAt?: number;
  /** Each device's own reading, whichever is in use. */
  trainerWatts?: number;
  meterWatts?: number;
  powerSource: PowerSource;
  /** Trainer watts per power meter watt, while ERG is matched to the power meter. */
  matchRatio?: number;
  cadenceRpm?: number;
  heartRate?: number;
  speedKph?: number;
  /** The ERG target asked for; with power match the trainer is sent this scaled by matchRatio. */
  targetWatts?: number;
  trainerStatus: string;
  /** Most recent R-R intervals in ms, newest last. */
  rrIntervalsMs: number[];
  /** Heart rate from a Bluetooth strap (or a watch that broadcasts like one), or from an Apple Watch. */
  heartSource: HeartSource;
  /** The Apple Watch's part, with heartSource "watch"; "off" otherwise. */
  watch: WatchStatus;
  /**
   * Another app (Zwift, Rouvy) drives the trainer, so Lactic only reads it. No control
   * request, ERG target or grade ever goes to the trainer while this is on.
   */
  handsOff: boolean;
}

const RR_BUFFER = 600;

/** A remembered sensor that didn't answer: asleep, out of range, or connected to something else. */
export class SensorUnreachable extends Error {
  constructor(
    readonly sensorName: string,
    readonly cause?: unknown,
  ) {
    super(`${sensorName} didn't answer. Wake it up (pedal, or put the strap on) and press Connect again.`);
  }
}

/** The default power source, set on the Ride page or in Settings. */
export const POWER_SOURCE_PREF = "ride.powerSource";

export function isWebBluetoothAvailable(): boolean {
  return typeof navigator !== "undefined" && "bluetooth" in navigator;
}

export class SensorHub {
  private state: SensorState = {
    connected: {},
    links: { trainer: { status: "idle" }, heartRate: { status: "idle" }, powerMeter: { status: "idle" } },
    trainerStatus: "No trainer",
    rrIntervalsMs: [],
    powerSource: "trainer",
    handsOff: false,
    heartSource: "strap",
    watch: "off",
  };
  private listeners = new Set<() => void>();
  private devices: Partial<Record<SensorKind, BluetoothDevice>> = {};
  /** Every sensor seen this page load; these reconnect without the picker even without getDevices. */
  private known: Partial<Record<SensorKind, BluetoothDevice>> = {};
  private control?: BluetoothRemoteGATTCharacteristic;
  private hasControl = false;
  private lastPower?: CyclingPowerMeasurement;
  /** Kinds the user disconnected on purpose, which must not reconnect by themselves. */
  private leaving = new Set<SensorKind>();
  private watched = new WeakSet<BluetoothDevice>();
  private listening = new WeakSet<BluetoothRemoteGATTCharacteristic>();
  /** Kinds mid-connect: a drop then is the attempt failing, which attach handles itself. */
  private attaching = new Set<SensorKind>();
  /** GATT allows one operation at a time per device, so control point writes go through a queue. */
  private writes: Promise<unknown> = Promise.resolve();
  private match = new PowerMatch();
  /** What the trainer was last sent, which differs from targetWatts under power match. */
  private sentWatts?: number;
  /** The simulated grade while ERG is off, so a reconnect can put it back. */
  private grade?: number;
  /** Stops listening for a sensor that hasn't come back yet, per kind. */
  private waits: Partial<Record<SensorKind, () => void>> = {};
  /** Clears the Watch's heart rate once it stops coming. */
  private watchStale?: ReturnType<typeof setTimeout>;
  /** When each connected sensor last sent a reading (or connected). */
  private heard: Partial<Record<SensorKind, number>> = {};
  /** Connected sensors gone quiet, whose readings are cleared until they speak again. */
  private quiet = new Set<SensorKind>();
  private watchdog?: ReturnType<typeof setInterval>;
  /** Each connected sensor's subscribed characteristics, to subscribe again when it goes silent. */
  private subscribed: Partial<Record<SensorKind, BluetoothRemoteGATTCharacteristic[]>> = {};
  /** Kinds whose silence is being looked into right now. */
  private probing = new Set<SensorKind>();
  /** Asks for control again after the trainer refused it, with the count so far. */
  private controlRetry?: ReturnType<typeof setTimeout>;
  private controlRetries = 0;
  /** What each device said it is (maker, model, firmware), read once per device. */
  private info = new Map<string, string>();

  /** "Trainer (Tacx Neo 2T)" for the connection log. */
  private who(kind: SensorKind, device?: BluetoothDevice) {
    const d = device ?? this.devices[kind];
    return d ? `${LABEL[kind]} (${this.nameOf(kind, d)})` : LABEL[kind];
  }

  private log(level: SensorLogLevel, message: string) {
    try {
      sensorLog(level, message);
    } catch {}
  }

  /** Maker, model and firmware of each connected sensor, as it reported them. */
  deviceInfo(): Partial<Record<SensorKind, string>> {
    const out: Partial<Record<SensorKind, string>> = {};
    for (const kind of Object.keys(SENSOR_SERVICE) as SensorKind[]) {
      const d = this.devices[kind];
      const info = d && this.info.get(d.id);
      if (info) out[kind] = info;
    }
    return out;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getState = () => this.state;

  private update(patch: Partial<SensorState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  /**
   * The power meter is the source and connected; otherwise the trainer stands in. With no trainer
   * (it's busy with another app, say) a connected power meter gives the power whatever the pick.
   */
  private get usePowerMeter() {
    const { connected, powerSource } = this.state;
    return connected.powerMeter !== undefined && (powerSource === "powerMeter" || connected.trainer === undefined);
  }

  /**
   * Hands off the trainer (another app has it), or back on. On, nothing more is written to the trainer's
   * control point: targets and grades are dropped, even the ones a reconnect would put back.
   */
  setHandsOff(on: boolean) {
    if (on === this.state.handsOff) return;
    this.grade = undefined;
    this.sentWatts = undefined;
    const trainerStatus = !this.state.connected.trainer ? this.state.trainerStatus : on ? "Reading only" : "Trainer connected";
    this.update({ handsOff: on, targetWatts: undefined, matchRatio: undefined, trainerStatus });
  }

  /**
   * Picks whose power counts. With the power meter, ERG is power matched: the trainer is sent the
   * target scaled so the power meter reads it.
   */
  setPowerSource(source: PowerSource) {
    if (source === this.state.powerSource) return;
    const reading = source === "powerMeter" && this.state.connected.powerMeter ? this.state.meterWatts : this.state.trainerWatts;
    this.update({ powerSource: source, powerWatts: reading ?? this.state.powerWatts, powerReadAt: undefined });
    this.resendTarget();
  }

  /** Sends the ERG target again when what the trainer should get has changed. */
  private resendTarget() {
    const target = this.state.targetWatts;
    if (target === undefined || !this.control || this.trainerTarget(target) === this.sentWatts) return;
    this.setTargetPower(target).catch(() => undefined);
  }

  private trainerTarget(watts: number) {
    return this.usePowerMeter ? this.match.target(watts) : watts;
  }

  /**
   * Heart rate from a strap or from an Apple Watch. The Watch stands in for the strap: picking it
   * lets the strap go (and it isn't reconnected), picking the strap stops listening to the Watch.
   */
  setHeartSource(source: HeartSource) {
    if (source === this.state.heartSource) return;
    clearTimeout(this.watchStale);
    if (source === "watch") {
      if (this.devices.heartRate) this.disconnect("heartRate");
      this.stopWaiting("heartRate");
      this.update({ heartSource: source, watch: "ready", heartRate: undefined, rrIntervalsMs: [] });
    } else {
      this.update({ heartSource: source, watch: "off", heartRate: undefined, rrIntervalsMs: [] });
    }
  }

  /** The Watch was asked to start for this ride. */
  watchStarting() {
    if (this.state.heartSource !== "watch" || this.state.watch === "live") return;
    this.update({ watch: "starting" });
  }

  /** A heart rate from the Apple Watch. */
  watchHeartRate(bpm: number) {
    if (this.state.heartSource !== "watch" || !Number.isFinite(bpm) || bpm <= 0) return;
    clearTimeout(this.watchStale);
    this.watchStale = setTimeout(() => {
      if (this.state.heartSource === "watch") this.update({ watch: "waiting", heartRate: undefined });
    }, WATCH_STALE_MS);
    this.update({ watch: "live", heartRate: Math.round(bpm) });
  }

  /** The ride is over: the Watch goes back to waiting for the next one. */
  watchDone() {
    clearTimeout(this.watchStale);
    if (this.state.heartSource === "watch") this.update({ watch: "ready", heartRate: undefined });
  }

  /** The user's name for the sensor from Settings, else what it advertises. */
  private nameOf(kind: SensorKind, device: BluetoothDevice) {
    const saved = remembered(kind);
    return saved?.id === device.id ? saved.name : (device.name ?? "Unknown sensor");
  }

  private setLink(kind: SensorKind, link: SensorLink) {
    const connected = { ...this.state.connected };
    if (link.status === "connected") connected[kind] = link.name ?? "Unknown sensor";
    else delete connected[kind];
    this.update({ links: { ...this.state.links, [kind]: link }, connected });
  }

  /** Shows remembered sensors by name before they connect. Call once in the browser. */
  loadRemembered() {
    for (const kind of Object.keys(SENSOR_SERVICE) as SensorKind[]) {
      if (kind === "heartRate" && this.state.heartSource === "watch") continue;
      const saved = remembered(kind);
      if (saved && this.state.links[kind].status === "idle") this.setLink(kind, { status: "idle", name: saved.name });
    }
  }

  /**
   * Connects every remembered sensor Chrome can hand back without the picker. Sensors that are
   * asleep stay idle; pressing Connect tries them again.
   */
  async restore(): Promise<void> {
    this.loadRemembered();
    await Promise.all(
      (Object.keys(SENSOR_SERVICE) as SensorKind[]).map(async (kind) => {
        if (this.state.links[kind].status !== "idle") return;
        if (kind === "heartRate" && this.state.heartSource === "watch") return;
        const device = await findRemembered(kind);
        if (!device) return;
        try {
          await this.attach(kind, device, { attempts: 1 });
        } catch (e) {
          this.log("info", `${this.who(kind, device)} didn't answer on opening Ride: ${errorText(e)}. Waiting for it to wake.`);
          this.setLink(kind, { status: "idle", name: this.nameOf(kind, device) });
          this.waitFor(kind, device);
        }
      }),
    );
  }

  /**
   * Connects the remembered sensor, or opens Chrome's picker for a new one. Call it from a click,
   * as Web Bluetooth requires for the picker.
   */
  async connect(kind: SensorKind, { choose = false } = {}): Promise<void> {
    this.leaving.delete(kind);
    this.stopWaiting(kind);
    const known = choose ? undefined : (this.known[kind] ?? (await findRemembered(kind)));
    if (known) {
      try {
        return await this.attach(kind, known, { attempts: 2 });
      } catch (e) {
        if (this.leaving.has(kind)) return;
        this.log("warn", `${this.who(kind, known)} didn't connect: ${errorText(e)}`);
        this.setLink(kind, { status: "idle", name: this.nameOf(kind, known) });
        this.waitFor(kind, known);
        // The picker can't open now: the click that asked for it is too long ago.
        throw new SensorUnreachable(this.nameOf(kind, known), e);
      }
    }
    const device = await navigator.bluetooth.requestDevice(deviceKind(kind).request);
    rememberDevice(kind, device);
    await this.attach(kind, device);
  }

  private async attach(kind: SensorKind, device: BluetoothDevice, { attempts = 3, reconnecting = false } = {}) {
    if (this.devices[kind] && this.devices[kind] !== device) this.devices[kind]?.gatt?.disconnect();
    this.devices[kind] = device;
    this.known[kind] = device;
    this.setLink(kind, { status: reconnecting ? "reconnecting" : "connecting", name: this.nameOf(kind, device) });
    this.attaching.add(kind);
    this.subscribed[kind] = [];
    const started = Date.now();
    if (reconnecting) this.log("info", `${this.who(kind, device)}: reconnecting (up to ${attempts} ${attempts === 1 ? "try" : "tries"})`);
    try {
      const server = await connectGatt(device, { attempts, cancelled: () => this.leaving.has(kind) });
      if (this.leaving.has(kind)) throw new DOMException("Connection cancelled", "AbortError");
      if (kind !== "heartRate") await this.describe(kind, device, server);
      if (!this.watched.has(device)) {
        this.watched.add(device);
        device.addEventListener("gattserverdisconnected", () => {
          if (this.devices[kind] === device && !this.attaching.has(kind)) this.handleDisconnect(kind, device);
        });
      }
      const primary = await server.getPrimaryService(SENSOR_SERVICE[kind]);
      if (kind === "trainer") await this.setUpTrainer(primary);
      if (kind === "heartRate") await this.notify(primary, GATT.characteristic.heartRateMeasurement, (v) => this.onHeartRate(v), "heartRate");
      if (kind === "powerMeter") await this.notify(primary, GATT.characteristic.cyclingPowerMeasurement, (v) => this.onPower(v), "powerMeter");
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) this.log("warn", `${this.who(kind, device)}: connect failed after ${Math.round((Date.now() - started) / 1000)} s: ${errorText(e)}`);
      device.gatt?.disconnect();
      throw e;
    } finally {
      this.attaching.delete(kind);
    }
    this.log("info", `${this.who(kind, device)}: ${reconnecting ? "reconnected" : "connected"} in ${Math.round((Date.now() - started) / 100) / 10} s`);
    this.setLink(kind, { status: "connected", name: this.nameOf(kind, device) });
    this.heard[kind] = Date.now();
    this.quiet.delete(kind);
    this.startWatchdog();
    // After a drop mid-workout, put the trainer back on the target it had.
    if (kind === "trainer" && reconnecting && this.state.targetWatts !== undefined) {
      this.setTargetPower(this.state.targetWatts).catch(() => undefined);
    } else if (kind === "trainer" && reconnecting && this.grade !== undefined) {
      this.setSimulationGrade(this.grade).catch(() => undefined);
    }
    // The power meter is back: match to it again.
    if (kind === "powerMeter") this.resendTarget();
  }

  disconnect(kind: SensorKind) {
    if (this.devices[kind]) this.log("info", `${this.who(kind)}: disconnected by the rider`);
    this.leaving.add(kind);
    this.stopWaiting(kind);
    const device = this.devices[kind];
    device?.gatt?.disconnect();
    if (device) this.handleDisconnect(kind, device);
  }

  /** Disconnects and forgets the sensor, so the next Connect opens the picker. */
  async forget(kind: SensorKind) {
    const device = this.devices[kind];
    this.disconnect(kind);
    delete this.known[kind];
    await forgetDevice(kind, device);
    this.setLink(kind, { status: "idle" });
  }

  /** ERG mode. Requests control of the trainer first if we don't have it yet. Does nothing hands off. */
  setTargetPower(watts: number): Promise<void> {
    if (this.state.handsOff) return Promise.resolve();
    this.grade = undefined;
    this.update({ targetWatts: watts, matchRatio: this.usePowerMeter ? this.match.ratio : undefined });
    return this.enqueue(async (control) => {
      // Worked out when the write runs, so a queued target picks up the latest match.
      const send = this.trainerTarget(watts);
      await this.ensureControl(control);
      // Set before writing: the trainer's answer can arrive before the write resolves.
      this.sentWatts = send;
      await control.writeValueWithResponse(controlPoint.setTargetPower(send));
    });
  }

  /** The trainer rides like a road at this grade. Does nothing hands off. */
  setSimulationGrade(gradePercent: number): Promise<void> {
    if (this.state.handsOff) return Promise.resolve();
    this.update({ targetWatts: undefined, matchRatio: undefined });
    this.sentWatts = undefined;
    this.grade = gradePercent;
    return this.enqueue(async (control) => {
      await this.ensureControl(control);
      await control.writeValueWithResponse(controlPoint.setSimulation(gradePercent));
    });
  }

  private async ensureControl(control: BluetoothRemoteGATTCharacteristic) {
    if (this.hasControl) return;
    await control.writeValueWithResponse(controlPoint.requestControl());
    // Assume success; a refusal arrives as an indication and flips this back.
    this.hasControl = true;
    // Some trainers (older Tacx among them) come back from a drop stopped, and ignore targets until
    // told to start. Trainers that don't need it answer "not supported", which is fine.
    await control.writeValueWithResponse(controlPoint.startOrResume());
  }

  /**
   * The trainer refused control or said it lost it: often it still holds the link that just dropped
   * for a few seconds. Ask again a few times, then put the target or grade back.
   */
  private lostControl(why: string) {
    this.hasControl = false;
    if (this.state.handsOff || !this.control || this.controlRetry) return;
    if (this.controlRetries >= CONTROL_RETRIES) {
      this.log("error", `Trainer: ${why}; gave up after ${CONTROL_RETRIES} tries. Is another app or device controlling it?`);
      this.update({ trainerStatus: "Trainer refused control. Is another app controlling it?" });
      return;
    }
    this.controlRetries++;
    this.log("warn", `Trainer: ${why}; asking again in ${(CONTROL_RETRY_MS * this.controlRetries) / 1000} s (try ${this.controlRetries} of ${CONTROL_RETRIES})`);
    this.update({ trainerStatus: "Trainer refused control. Trying again" });
    this.controlRetry = setTimeout(() => {
      this.controlRetry = undefined;
      if (this.hasControl || this.state.handsOff || !this.control) return;
      const target = this.state.targetWatts;
      if (target !== undefined) this.setTargetPower(target).catch(() => undefined);
      else if (this.grade !== undefined) this.setSimulationGrade(this.grade).catch(() => undefined);
      else this.enqueue((control) => this.ensureControl(control)).catch(() => undefined);
    }, CONTROL_RETRY_MS * this.controlRetries);
  }

  private stopControlRetry() {
    clearTimeout(this.controlRetry);
    this.controlRetry = undefined;
    this.controlRetries = 0;
  }

  private enqueue(work: (control: BluetoothRemoteGATTCharacteristic) => Promise<void>): Promise<void> {
    const run = this.writes.then(async () => {
      // Checked again when the write runs: hands off may have come on while it was queued.
      if (this.state.handsOff) return;
      if (!this.control) throw new Error("No trainer connected");
      try {
        await work(this.control);
      } catch (e) {
        this.log("warn", `Trainer: a control write failed: ${errorText(e)}`);
        throw e;
      }
    });
    // Keep the queue alive after a failure so the next command still runs.
    this.writes = run.catch(() => undefined);
    return run;
  }

  private async setUpTrainer(service: BluetoothRemoteGATTService) {
    await this.notify(service, GATT.characteristic.indoorBikeData, (v) => {
      const bike = parseIndoorBikeData(v);
      if (!bike) return;
      this.hear("trainer");
      const patch: Partial<SensorState> = { speedKph: bike.speedKph ?? this.state.speedKph, trainerWatts: bike.powerWatts ?? this.state.trainerWatts };
      const rematch = bike.powerWatts !== undefined && this.match.addTrainer(bike.powerWatts, Date.now());
      if (!this.usePowerMeter) {
        patch.powerWatts = bike.powerWatts ?? this.state.powerWatts;
        if (bike.powerWatts !== undefined) patch.powerReadAt = Date.now();
        patch.cadenceRpm = bike.cadenceRpm ?? this.state.cadenceRpm;
      }
      this.update(patch);
      if (rematch && this.usePowerMeter) this.resendTarget();
    }, "trainer");
    // Responses arrive as indications, which must be on before the first write.
    this.control = await this.notify(service, GATT.characteristic.fitnessMachineControlPoint, (v) => {
      const response = parseControlResponse(v);
      if (!response) return;
      // Every answer but a routine target or grade goes in the log; refusals always do.
      if (!response.succeeded || (response.request !== ControlOp.setTargetPower && response.request !== ControlOp.setIndoorBikeSimulation)) {
        this.log(response.succeeded || response.result === ControlResult.notSupported ? "info" : "warn", `Trainer answered ${describeControlResponse(response)}`);
      }
      if (response.result === ControlResult.controlNotPermitted || (response.request === ControlOp.requestControl && !response.succeeded)) {
        this.lostControl(`refused ${response.request === ControlOp.requestControl ? "control" : "a command"}`);
        return;
      }
      if (response.request === ControlOp.requestControl) {
        this.hasControl = response.succeeded;
        this.update({ trainerStatus: response.succeeded ? "In control" : "Trainer refused control. Is another app controlling it?" });
      } else if (response.request === ControlOp.startOrResume) {
        // Only there to wake trainers that need it; the target's answer sets the status.
      } else if (response.request === ControlOp.setTargetPower) {
        const target = this.state.targetWatts ?? 0;
        const matched = this.sentWatts !== undefined && this.sentWatts !== target ? ` (trainer sent ${this.sentWatts} W to match the power meter)` : "";
        this.update({ trainerStatus: response.succeeded ? `ERG ${target} W${matched}` : "Trainer rejected the target" });
      } else if (response.request === ControlOp.setIndoorBikeSimulation) {
        this.update({ trainerStatus: response.succeeded ? `Road at ${this.grade ?? 0}% grade` : "Trainer rejected the grade" });
      }
      if (response.succeeded && (response.request === ControlOp.setTargetPower || response.request === ControlOp.setIndoorBikeSimulation)) this.stopControlRetry();
    }, "trainer");
    this.hasControl = false;
    // What the trainer says changed: control lost to another app, stopped, reset. Not every trainer has it.
    await this.notify(service, GATT.characteristic.fitnessMachineStatus, (v) => {
      const status = parseMachineStatus(v);
      if (!status || status.op === 0x08 || status.op === 0x12) return;
      this.log(status.op === MachineStatus.controlPermissionLost ? "warn" : "info", `Trainer says: ${status.name}`);
      if (status.op === MachineStatus.controlPermissionLost) this.lostControl("lost control");
    }, "trainer").catch(() => undefined);
    this.update({ trainerStatus: this.state.handsOff ? "Reading only" : "Trainer connected" });
  }

  /**
   * Notes in the log what a trainer or power meter offers (its services, which tell an FTMS trainer
   * from one that only speaks Tacx's or another maker's own protocol) and, once per device, what it
   * says it is. Never fails the connection.
   */
  private async describe(kind: SensorKind, device: BluetoothDevice, server: BluetoothRemoteGATTServer) {
    try {
      const services = await server.getPrimaryServices();
      this.log("info", `${this.who(kind, device)} offers services ${services.map((s) => shortUuid(s.uuid)).join(", ") || "(none listed)"}`);
    } catch {}
    if (this.info.has(device.id)) return;
    try {
      const dis = await server.getPrimaryService(GATT.service.deviceInformation);
      const read = async (uuid: number) => {
        try {
          const c = await dis.getCharacteristic(uuid);
          const v = await c.readValue();
          return new TextDecoder().decode(v).replace(/\0+$/, "").trim() || undefined;
        } catch {
          return undefined;
        }
      };
      const maker = await read(GATT.characteristic.manufacturerName);
      const model = await read(GATT.characteristic.modelNumber);
      const firmware = await read(GATT.characteristic.firmwareRevision);
      const hardware = await read(GATT.characteristic.hardwareRevision);
      const text = [maker, model, firmware && `firmware ${firmware}`, hardware && `hardware ${hardware}`].filter(Boolean).join(", ");
      if (!text) return;
      this.info.set(device.id, text);
      this.log("info", `${this.who(kind, device)} is ${text}`);
    } catch {}
  }

  private async notify(service: BluetoothRemoteGATTService, uuid: number, handler: (value: DataView) => void, kind: SensorKind) {
    const characteristic = await service.getCharacteristic(uuid);
    // Chrome can hand back the same object after a reconnect; one listener is enough.
    if (!this.listening.has(characteristic)) {
      this.listening.add(characteristic);
      characteristic.addEventListener("characteristicvaluechanged", () => {
        if (characteristic.value) handler(characteristic.value);
      });
    }
    await characteristic.startNotifications();
    (this.subscribed[kind] ??= []).push(characteristic);
    return characteristic;
  }

  private onHeartRate(value: DataView) {
    const hr = parseHeartRate(value);
    if (!hr || this.state.heartSource === "watch") return;
    this.hear("heartRate");
    const rr = hr.rrIntervalsMs.length ? [...this.state.rrIntervalsMs, ...hr.rrIntervalsMs].slice(-RR_BUFFER) : this.state.rrIntervalsMs;
    this.update({ heartRate: hr.bpm, rrIntervalsMs: rr });
  }

  private onPower(value: DataView) {
    const measurement = parseCyclingPower(value);
    if (!measurement) return;
    this.hear("powerMeter");
    const cadence = this.lastPower ? crankCadence(this.lastPower, measurement) : null;
    this.lastPower = measurement;
    const rematch = this.match.addMeter(measurement.watts, Date.now());
    if (!this.usePowerMeter) return this.update({ meterWatts: measurement.watts });
    this.update({ meterWatts: measurement.watts, powerWatts: measurement.watts, powerReadAt: Date.now(), cadenceRpm: cadence ?? this.state.cadenceRpm });
    if (rematch) this.resendTarget();
  }

  private handleDisconnect(kind: SensorKind, device: BluetoothDevice) {
    if (!this.leaving.has(kind)) this.log("warn", `${this.who(kind, device)} dropped the connection`);
    // Its last reading isn't live any more: show none rather than a frozen one.
    this.clearReadings(kind);
    delete this.subscribed[kind];
    delete this.heard[kind];
    this.quiet.delete(kind);
    if (kind === "trainer") {
      this.control = undefined;
      this.hasControl = false;
      this.sentWatts = undefined;
      this.stopControlRetry();
    }
    if (kind === "powerMeter") {
      // Without its power meter the trainer stands in, on the plain target.
      if (this.state.powerSource === "powerMeter") queueMicrotask(() => this.resendTarget());
    }
    if (this.leaving.has(kind)) {
      delete this.devices[kind];
      this.setLink(kind, { status: "idle", name: this.nameOf(kind, device) });
      if (kind === "trainer") this.update({ trainerStatus: "No trainer" });
      return;
    }
    if (kind === "trainer") this.update({ trainerStatus: "Trainer dropped. Reconnecting" });
    this.attach(kind, device, { attempts: RECONNECT_ATTEMPTS, reconnecting: true }).catch(() => {
      if (this.devices[kind] !== device || this.leaving.has(kind)) return;
      this.log(
        "error",
        `${this.who(kind, device)} didn't come back after ${RECONNECT_ATTEMPTS} tries. Listening for it to advertise.${kind === "trainer" ? " Some trainers take only one Bluetooth connection: another app or device may have taken it." : ""}`,
      );
      this.setLink(kind, { status: "lost", name: this.nameOf(kind, device) });
      if (kind === "trainer") this.update({ trainerStatus: "Trainer lost" });
      this.waitFor(kind, device);
    });
  }

  /**
   * Listens for a remembered sensor that didn't answer and connects it the moment it advertises
   * (the strap goes on, the trainer or pedals wake up), with a slow retry as a backstop. Without
   * watchAdvertisements (Chrome's flags off) only the slow retry runs. Stops once it connects,
   * on Disconnect or Connect, or on stopWaiting.
   */
  private waitFor(kind: SensorKind, device: BluetoothDevice) {
    this.stopWaiting(kind);
    if (this.leaving.has(kind)) return;
    let stopped = false;
    let trying = false;
    let watch: AbortController | undefined;
    let canWatch = typeof device.watchAdvertisements === "function";
    const status = this.state.links[kind].status === "lost" ? "lost" : "idle";
    const showWaiting = () => this.setLink(kind, { status, name: this.nameOf(kind, device), waiting: true });

    const listen = () => {
      watch?.abort();
      if (stopped || !canWatch) return;
      watch = new AbortController();
      device.watchAdvertisements({ signal: watch.signal }).catch((e) => {
        // Aborting our own watch rejects too; anything else means Chrome won't listen for it.
        if (!(e instanceof DOMException && e.name === "AbortError")) canWatch = false;
      });
    };
    const attempt = async () => {
      if (stopped || trying || this.leaving.has(kind) || this.state.links[kind].status === "connected") return;
      trying = true;
      try {
        await this.attach(kind, device, { attempts: 1, reconnecting: status === "lost" });
        stop();
      } catch {
        if (stopped) return;
        showWaiting();
        // A connect attempt ends Chrome's watch on the device, so listen again.
        listen();
      } finally {
        trying = false;
      }
    };
    let heardOnce = false;
    const onAdvertisement = () => {
      if (!heardOnce) this.log("info", `${this.who(kind, device)} heard advertising; connecting`);
      heardOnce = true;
      void attempt();
    };
    // Listening is cheap and quiet, so renew it; only without it fall back to trying blind.
    const timer = setInterval(() => (canWatch ? listen() : void attempt()), WAIT_RETRY_MS);
    const stop = () => {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
      watch?.abort();
      device.removeEventListener?.("advertisementreceived", onAdvertisement);
      if (this.waits[kind] === stop) delete this.waits[kind];
      const link = this.state.links[kind];
      if (link.waiting) this.setLink(kind, { ...link, waiting: false });
    };
    this.waits[kind] = stop;
    device.addEventListener("advertisementreceived", onAdvertisement);
    showWaiting();
    listen();
  }

  private stopWaiting(kind: SensorKind) {
    this.waits[kind]?.();
  }

  /** A reading came in: the sensor is alive, and if it had gone quiet its numbers are back. */
  private hear(kind: SensorKind) {
    this.heard[kind] = Date.now();
    this.quiet.delete(kind);
  }

  /**
   * Forgets a sensor's live numbers, so a dead link shows nothing instead of its last reading.
   * The power and cadence shown go only when this sensor is the one giving them.
   */
  private clearReadings(kind: SensorKind) {
    if (kind === "heartRate") {
      if (this.state.heartSource === "strap") this.update({ heartRate: undefined, rrIntervalsMs: [] });
      return;
    }
    const inUse = kind === "powerMeter" ? this.usePowerMeter : !this.usePowerMeter;
    if (kind === "powerMeter") this.lastPower = undefined;
    this.update({
      ...(kind === "trainer" ? { trainerWatts: undefined, speedKph: undefined } : { meterWatts: undefined }),
      ...(inUse ? { powerWatts: undefined, cadenceRpm: undefined } : {}),
    });
  }

  private startWatchdog() {
    this.watchdog ??= setInterval(() => this.checkSilence(), WATCHDOG_MS);
  }

  /**
   * Catches links that died without a word: after SENSOR_QUIET_MS the readings clear, after
   * SENSOR_SILENT_MS the sensor is disconnected and the usual reconnect takes over.
   */
  checkSilence(now = Date.now()) {
    let any = false;
    for (const kind of Object.keys(SENSOR_SERVICE) as SensorKind[]) {
      const device = this.devices[kind];
      if (this.state.links[kind].status !== "connected" || !device || this.attaching.has(kind)) continue;
      any = true;
      const since = now - (this.heard[kind] ?? now);
      if (since >= SENSOR_SILENT_MS) {
        void this.dropSilent(kind, device);
      } else if (since >= SENSOR_QUIET_MS && !this.quiet.has(kind)) {
        this.quiet.add(kind);
        this.log("info", `${this.who(kind, device)} went quiet: nothing for ${SENSOR_QUIET_MS / 1000} s`);
        this.clearReadings(kind);
      }
    }
    if (!any && this.watchdog !== undefined) {
      clearInterval(this.watchdog);
      this.watchdog = undefined;
    }
  }

  /**
   * A link that went silent. Where the OS can say the link is still up (the desktop and phone apps),
   * it's kept and its notifications are switched on again: some trainers just stop sending while
   * nobody pedals, and tearing down their one connection is what makes them hard to get back.
   * Otherwise, or if the OS says it's gone, it's dropped and reconnected as if the OS had said so.
   */
  private async dropSilent(kind: SensorKind, device: BluetoothDevice) {
    if (this.probing.has(kind)) return;
    this.probing.add(kind);
    const before = this.heard[kind];
    try {
      const server = device.gatt as OsServer | undefined;
      const alive = server?.stillConnected ? await server.stillConnected().catch(() => undefined) : undefined;
      if (this.devices[kind] !== device || this.state.links[kind].status !== "connected" || this.attaching.has(kind)) return;
      // Spoke up while we asked.
      if (this.heard[kind] !== before) return;
      if (alive) {
        this.log("info", `${this.who(kind, device)} silent for ${SENSOR_SILENT_MS / 1000} s but still connected; subscribing again`);
        // Back to quiet, so it's looked at again after another SENSOR_SILENT_MS - SENSOR_QUIET_MS.
        this.heard[kind] = Date.now() - SENSOR_QUIET_MS;
        for (const c of this.subscribed[kind] ?? []) {
          await this.serial(() => c.startNotifications()).catch((e) => this.log("warn", `${this.who(kind, device)}: subscribing again failed: ${errorText(e)}`));
        }
        return;
      }
      this.log("warn", `${this.who(kind, device)} silent for ${SENSOR_SILENT_MS / 1000} s${alive === false ? " and the OS says it's gone" : ""}; reconnecting`);
      delete this.heard[kind];
      // The polyfill reports this as a drop, which reconnects; Chrome may not, if it thinks it's gone.
      device.gatt?.disconnect();
      if (this.state.links[kind].status === "connected" && !this.attaching.has(kind) && this.devices[kind] === device) this.handleDisconnect(kind, device);
    } finally {
      this.probing.delete(kind);
    }
  }

  /** Runs a GATT operation in turn with the trainer's writes, one at a time. */
  private serial<T>(work: () => Promise<T>): Promise<T> {
    const run = this.writes.then(work);
    this.writes = run.catch(() => undefined);
    return run;
  }

  /** Stops listening for every sensor that hasn't come back, e.g. on leaving the Ride page. */
  stopWaitingAll() {
    for (const kind of Object.keys(SENSOR_SERVICE) as SensorKind[]) this.stopWaiting(kind);
  }
}
