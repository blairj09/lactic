// Where Bluetooth comes from: the OS through the Rust core (ble.rs), or on Android through the
// phone plugin (Kotlin, Ble.kt), and the built-in simulated devices (sim.ts) for trying Lactic
// without gear. Both look the same to the Web Bluetooth layer
// above (web-bluetooth.ts).

import { invoke, isDesktop, listen, os } from "~/platform/native";

export interface CharInfo {
  uuid: string;
  properties: string[];
}

export interface ServiceInfo {
  uuid: string;
  characteristics: CharInfo[];
}

export interface Advert {
  id: string;
  name: string | null;
  rssi: number | null;
  services: string[];
  /** By service UUID: some scales broadcast their weight here. */
  serviceData?: Record<string, number[]>;
  /** By company id. */
  manufacturerData?: Record<string, number[]>;
}

export interface Notification {
  id: string;
  service: string;
  characteristic: string;
  value: number[];
}

export interface BleBackend {
  available(): Promise<{ available: boolean; reason: string | null }>;
  scan(): Promise<void>;
  stopScan(): Promise<void>;
  connect(id: string): Promise<ServiceInfo[]>;
  disconnect(id: string): Promise<void>;
  subscribe(id: string, service: string, characteristic: string, on: boolean): Promise<void>;
  write(id: string, service: string, characteristic: string, value: number[], withResponse: boolean): Promise<void>;
  read(id: string, service: string, characteristic: string): Promise<number[]>;
  /** Whether the OS still holds a link to the device; left out where it can't say. */
  isConnected?(id: string): Promise<boolean | undefined>;
  onAdvert(cb: (a: Advert) => void): () => void;
  onNotify(cb: (n: Notification) => void): () => void;
  onDisconnected(cb: (id: string) => void): () => void;
}

/** Full 128-bit UUID, lower case, for a 16-bit number or any UUID string. */
export function fullUuid(uuid: number | string): string {
  if (typeof uuid === "number") return `0000${uuid.toString(16).padStart(4, "0")}-0000-1000-8000-00805f9b34fb`;
  const s = uuid.toLowerCase();
  if (/^[0-9a-f]{4}$/.test(s)) return `0000${s}-0000-1000-8000-00805f9b34fb`;
  if (/^[0-9a-f]{8}$/.test(s)) return `${s}-0000-1000-8000-00805f9b34fb`;
  return s;
}

function emitter<T>() {
  const set = new Set<(v: T) => void>();
  return {
    on(cb: (v: T) => void) {
      set.add(cb);
      return () => void set.delete(cb);
    },
    emit(v: T) {
      set.forEach((cb) => cb(v));
    },
  };
}

/** The OS's Bluetooth, through the Rust core. */
export function nativeBackend(): BleBackend {
  const adverts = emitter<Advert>();
  const notes = emitter<Notification>();
  const drops = emitter<string>();
  void listen<Advert>("ble:advert", adverts.emit);
  void listen<Notification>("ble:notify", notes.emit);
  void listen<string>("ble:disconnected", drops.emit);
  return {
    available: () => invoke("ble_available"),
    scan: () => invoke("ble_scan"),
    stopScan: () => invoke("ble_stop_scan"),
    connect: (id) => invoke("ble_connect", { id }),
    disconnect: (id) => invoke("ble_disconnect", { id }),
    subscribe: (id, service, characteristic, on) => invoke("ble_subscribe", { id, service, characteristic, on }),
    write: (id, service, characteristic, value, withResponse) => invoke("ble_write", { id, service, characteristic, value, withResponse }),
    read: (id, service, characteristic) => invoke("ble_read", { id, service, characteristic }),
    isConnected: (id) => invoke("ble_is_connected", { id }),
    onAdvert: adverts.on,
    onNotify: notes.on,
    onDisconnected: drops.on,
  };
}

/**
 * Android's Bluetooth, through the phone plugin: btleplug can't run on Android, so the plugin's
 * Kotlin side answers the same commands and sends the same events.
 */
export function pluginBackend(): BleBackend {
  const adverts = emitter<Advert>();
  const notes = emitter<Notification>();
  const drops = emitter<string>();
  const call = <T>(command: string, args?: Record<string, unknown>) => invoke<T>(`plugin:lactic-phone|${command}`, args);
  void (async () => {
    const core = await import("@tauri-apps/api/core");
    await core.addPluginListener<Advert>("lactic-phone", "ble-advert", adverts.emit);
    await core.addPluginListener<Notification>("lactic-phone", "ble-notify", notes.emit);
    await core.addPluginListener<{ id: string }>("lactic-phone", "ble-disconnected", (d) => drops.emit(d.id));
  })();
  return {
    available: () => call("ble_available"),
    scan: () => call("ble_scan"),
    stopScan: () => call("ble_stop_scan"),
    connect: (id) => call("ble_connect", { id }),
    disconnect: (id) => call("ble_disconnect", { id }),
    subscribe: (id, service, characteristic, on) => call("ble_subscribe", { id, service, characteristic, on }),
    write: (id, service, characteristic, value, withResponse) => call("ble_write", { id, service, characteristic, value, withResponse }),
    read: (id, service, characteristic) => call("ble_read", { id, service, characteristic }),
    onAdvert: adverts.on,
    onNotify: notes.on,
    onDisconnected: drops.on,
  };
}

/** The OS's Bluetooth: the phone plugin on Android, the Rust core everywhere else. */
export const systemBackend = (): BleBackend => (os() === "android" ? pluginBackend() : nativeBackend());

/** No Bluetooth at all (a browser without the desktop shell): only the simulator. */
export function noBackend(): BleBackend {
  const never = () => () => undefined;
  const none = async () => {
    throw new Error("Bluetooth needs the Lactic desktop app");
  };
  return {
    available: async () => ({ available: false, reason: "Bluetooth needs the Lactic desktop app" }),
    scan: async () => undefined,
    stopScan: async () => undefined,
    connect: none,
    disconnect: async () => undefined,
    subscribe: none,
    write: none,
    read: none,
    onAdvert: never,
    onNotify: never,
    onDisconnected: never,
  };
}

/** Sends simulator ids ("sim:...") to the simulator and everything else to the OS. */
export function combined(real: BleBackend, sim: BleBackend, simOn: () => boolean): BleBackend {
  const pick = (id: string) => (id.startsWith("sim:") ? sim : real);
  return {
    available: () => real.available(),
    async scan() {
      await Promise.all([real.scan().catch(() => undefined), simOn() ? sim.scan() : undefined]);
    },
    async stopScan() {
      await Promise.all([real.stopScan().catch(() => undefined), sim.stopScan()]);
    },
    connect: (id) => pick(id).connect(id),
    disconnect: (id) => pick(id).disconnect(id),
    subscribe: (id, s, c, on) => pick(id).subscribe(id, s, c, on),
    write: (id, s, c, v, r) => pick(id).write(id, s, c, v, r),
    read: (id, s, c) => pick(id).read(id, s, c),
    isConnected: async (id) => pick(id).isConnected?.(id),
    onAdvert: (cb) => {
      const a = real.onAdvert(cb);
      const b = sim.onAdvert((ad) => simOn() && cb(ad));
      return () => (a(), b());
    },
    onNotify: (cb) => {
      const a = real.onNotify(cb);
      const b = sim.onNotify(cb);
      return () => (a(), b());
    },
    onDisconnected: (cb) => {
      const a = real.onDisconnected(cb);
      const b = sim.onDisconnected(cb);
      return () => (a(), b());
    },
  };
}

export const hasNativeBluetooth = isDesktop;
