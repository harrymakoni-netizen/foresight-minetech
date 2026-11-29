import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const activity = new Set(["MOVING", "STATIONARY", "INACTIVE", "SIGNAL LOST", "OBSERVING", "WAITING"]);
const freshMs = 5_000;
const publishMs = 10_000;
const id = (...fields) => createHash("sha256").update(JSON.stringify(fields)).digest("hex");

export function projectGateway(raw, state, mineId, now) {
  if (raw?.device_id !== "WEARABLE-001" || raw.gateway_id !== "GATEWAY-001" ||
      !activity.has(raw.state) ||
      ![raw.packets, raw.sequence, raw.sos_events, raw.age_ms].every((n) => Number.isSafeInteger(n) && n >= 0) ||
      typeof raw.sos_active !== "boolean" || typeof raw.sos_acknowledged !== "boolean")
    throw new Error("Unexpected ESP32 gateway payload.");
  const sampleAt = now - raw.age_ms;
  const received = raw.received === true || (Number.isSafeInteger(raw.received) && raw.received > 0);
  const fresh = received && raw.packets > 0 && raw.age_ms <= freshMs && !["SIGNAL LOST", "WAITING"].includes(raw.state);
  const epoch = (state.epoch ?? 0) + Number(state.sosCount !== undefined && raw.sos_events < state.sosCount);
  const eventKey = raw.sos_events > 0 ? id(raw.gateway_id, raw.device_id, epoch, raw.sos_events) : null;
  const changed = raw.packets !== state.packets || raw.sequence !== state.sequence;
  const lastSample = fresh && changed && (state.lastSample === undefined || sampleAt > state.lastSample) ? sampleAt : state.lastSample;
  const progressed = lastSample !== state.lastSample;
  const hardware = {
    activity: raw.state, packets: raw.packets, gatewaySosActive: raw.sos_active,
    gatewaySosAcknowledged: raw.sos_acknowledged, sosCount: raw.sos_events,
  };
  for (const key of ["idle_ms", "acceleration", "rotation", "ax", "ay", "az", "gx", "gy", "gz"]) {
    if (typeof raw[key] === "number" && Number.isFinite(raw[key]) && (key !== "idle_ms" || raw[key] >= 0)) hardware[key] = raw[key];
  }
  const base = { mineId, receiverId: raw.gateway_id, sequence: raw.sequence };
  const packets = [];
  if (now - (state.lastHeartbeat ?? 0) >= publishMs || raw.state !== state.activity || raw.sos_active !== state.sosActive) {
    packets.push({ ...base, eventId: id(raw.gateway_id, "heartbeat", now), type: "heartbeat",
      observedAt: new Date(now).toISOString(), hardware });
    state.lastHeartbeat = now;
  }
  const tag = { ...base, deviceId: raw.device_id, hardware, ...(Number.isInteger(raw.rssi) && raw.rssi >= -127 && raw.rssi <= 0 ? { rssi: raw.rssi } : {}) };
  if (fresh && progressed && (now - (state.lastPublished ?? 0) >= publishMs || raw.state !== state.activity)) {
    packets.push({ ...tag, eventId: id(raw.device_id, lastSample, raw.packets, raw.sequence), type: "observation",
      observedAt: new Date(lastSample).toISOString() });
    state.lastPublished = now;
  }
  // A latched SOS is retried with its original time and identity, including after a bridge restart.
  if (eventKey !== state.eventKey) state.sosSample = undefined;
  if (raw.sos_active && eventKey && !state.sosSample && received && raw.packets > 0 && sampleAt > 0) {
    state.sosSample = { ...tag, eventId: eventKey, type: "sos", observedAt: new Date(sampleAt).toISOString() };
  }
  state.pendingSos ??= {};
  if (state.sosSample && state.sentSos !== eventKey && !state.pendingSos[eventKey]) {
    if (Object.keys(state.pendingSos).length >= 100) throw new Error("SOS spool is full. Restore the local application before continuing.");
    state.pendingSos[eventKey] = state.sosSample;
  }
  packets.push(...Object.values(state.pendingSos));
  Object.assign(state, { packets: raw.packets, sequence: raw.sequence, lastSample, epoch, sosCount: raw.sos_events,
    activity: raw.state, sosActive: raw.sos_active, eventKey });
  return packets;
}

async function request(url, options = {}) {
  const response = await fetch(url, { ...options, redirect: "error", signal: AbortSignal.timeout(1800) });
  if (!response.ok) throw new Error(`${response.status} from ${new URL(url).pathname}`);
  return response;
}

async function main() {
  const mineId = process.env.FORESIGHT_PERSONNEL_MINE_ID;
  const token = process.env.FORESIGHT_PERSONNEL_GATEWAY_TOKEN;
  const app = new URL(process.env.FORESIGHT_LOCAL_URL ?? "http://localhost:3001");
  if (!mineId || !token || token.length < 32 || !["localhost", "127.0.0.1", "[::1]"].includes(app.hostname))
    throw new Error("Set the mine ID and gateway token and use a loopback Foresight URL.");
  const gateway = new URL(process.env.FORESIGHT_ESP32_GATEWAY_URL ?? "http://192.168.4.1");
  if (gateway.protocol !== "http:" || !["192.168.4.1", "localhost", "127.0.0.1", "[::1]"].includes(gateway.hostname) ||
      gateway.username || gateway.password)
    throw new Error("Use the ESP32 gateway or a local loopback test gateway.");
  const endpoint = new URL("/api/telemetry/personnel", app);
  const file = resolve(process.env.FORESIGHT_BRIDGE_STATE ?? ".minetech-data/esp32-bridge.json");
  await mkdir(dirname(file), { recursive: true });
  const state = await readFile(file, "utf8").then(JSON.parse).catch((error) => {
    if (error.code === "ENOENT") return {};
    throw error;
  });
  if (state.mineId && state.mineId !== mineId) throw new Error("Use a separate bridge state file for this mine.");
  state.mineId = mineId;
  const save = async () => {
    await writeFile(file + ".tmp", JSON.stringify(state), { mode: 0o600 });
    await rename(file + ".tmp", file);
  };
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  let lastError = "", ackCheckedAt = 0;
  console.log("ESP32 bridge running. Polling the gateway every 500 ms when reachable.");
  for (;;) {
    const started = Date.now();
    try {
      const raw = await (await request(new URL("/api/telemetry", gateway))).json();
      const packets = projectGateway(raw, state, mineId, Date.now());
      if (packets.length) await save();
      for (const packet of packets) {
        await request(endpoint, { method: "POST", headers, body: JSON.stringify(packet) });
        if (packet.type === "sos") {
          if (packet.eventId === state.eventKey) state.sentSos = packet.eventId;
          delete state.pendingSos[packet.eventId];
          await save();
        }
      }
      if (state.eventKey && Date.now() - ackCheckedAt >= 1000) {
        ackCheckedAt = Date.now();
        const pending = new URL(endpoint);
        pending.searchParams.set("eventId", state.eventKey);
        const { pending: acknowledge } = await (await request(pending, { headers })).json();
        if (acknowledge) {
          if (!raw.sos_acknowledged)
            await request(new URL(`/api/acknowledge?event=${raw.sos_events}`, gateway), { method: "POST" });
          await request(endpoint, { method: "PATCH", headers, body: JSON.stringify({ eventId: state.eventKey }) });
        }
      }
      if (lastError) console.log("Gateway and app responding.");
      lastError = "";
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message !== lastError) console.error(message);
      lastError = message;
    }
    await delay(Math.max(0, 500 - (Date.now() - started)));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
