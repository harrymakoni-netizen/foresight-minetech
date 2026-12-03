import assert from "node:assert/strict";
import test from "node:test";
import { bindBridgeState, bridgeConfiguration, projectGateway } from "../scripts/esp32-bridge.mjs";

const time = Date.parse("2026-11-29T08:00:00Z");
const gateway = {
  device_id: "WEARABLE-001", gateway_id: "GATEWAY-001", received: true,
  state: "MOVING", sos_active: false, sos_acknowledged: false, sos_events: 0,
  sequence: 25, packets: 25, age_ms: 100, idle_ms: 0, rssi: -55, ax: 1,
};

const credentials = {
  FORESIGHT_PERSONNEL_MINE_ID: "836d9910-2cb6-434f-a1ac-5e133075805d",
  FORESIGHT_PERSONNEL_GATEWAY_TOKEN: "test-only-value-0123456789abcdef0123456789",
};

test("hosted mode targets only the production HTTPS origin and local stays offline by default", () => {
  const local = bridgeConfiguration(credentials);
  const hosted = bridgeConfiguration({
    ...credentials, FORESIGHT_BRIDGE_MODE: "hosted", FORESIGHT_LOCAL_URL: "http://localhost:9999",
  });
  assert.equal(local.endpoint.href, "http://localhost:3001/api/telemetry/personnel");
  assert.equal(hosted.endpoint.href, "https://foresight-minetech-v2.vercel.app/api/telemetry/personnel");
  assert.equal(hosted.gateway.href, "http://192.168.4.1/");
  assert.notEqual(local.file, hosted.file);
  assert.throws(() => bridgeConfiguration({ ...credentials, FORESIGHT_LOCAL_URL: "http://example.com" }), /loopback/);
  assert.throws(() => bridgeConfiguration({ ...credentials, FORESIGHT_BRIDGE_MODE: "hosted",
    NODE_TLS_REJECT_UNAUTHORIZED: "0" }), /TLS certificate validation/);
  assert.throws(() => bridgeConfiguration({ ...credentials, FORESIGHT_PERSONNEL_MINE_ID: "wrong" }), /workspace UUID/);
});

test("bridge state can resume for the same workspace and destination only", () => {
  const local = bridgeConfiguration(credentials);
  const hosted = bridgeConfiguration({ ...credentials, FORESIGHT_BRIDGE_MODE: "hosted" });
  const legacy = { mineId: local.mineId };
  assert.throws(() => bindBridgeState(legacy, hosted), /separate bridge state/);
  const saved = bindBridgeState({ pendingSos: { event: {} } }, hosted);
  assert.deepEqual(bindBridgeState(JSON.parse(JSON.stringify(saved)), hosted), saved);
  assert.throws(() => bindBridgeState(saved, local), /separate bridge state/);
  assert.throws(() => bindBridgeState(saved, { ...hosted, mineId: "different" }), /separate bridge state/);
  assert.equal(bindBridgeState(legacy, local).origin, local.endpoint.origin);
});

test("bridge keeps the observed time and avoids replaying an unchanged or stale packet", () => {
  const state = {};
  const first = projectGateway(gateway, state, "mine", time);
  assert.equal(first.find((p) => p.type === "observation").observedAt, new Date(time - 100).toISOString());
  assert.equal(first[0].hardware.activity, "MOVING");
  assert.deepEqual(projectGateway({ ...gateway, age_ms: 600 }, state, "mine", time + 500), []);
  const lost = projectGateway({ ...gateway, state: "SIGNAL LOST", age_ms: 60_000 }, state, "mine", time + 10_000);
  assert.deepEqual(lost.map((p) => p.type), ["heartbeat"]);
  const restarted = projectGateway({ ...gateway, state: "INACTIVE", sequence: 0, packets: 26, age_ms: 10 }, state, "mine", time + 11_000);
  assert.ok(restarted.some((p) => p.type === "observation" && p.hardware.activity === "INACTIVE"));
  assert.throws(() => projectGateway({ ...gateway, age_ms: null }, state, "mine", time), /Unexpected/);
});

test("latched SOS only changes identity on a new event, and survives process restart", () => {
  let state = {};
  const sos = { ...gateway, sos_active: true, sos_events: 1 };
  const original = projectGateway(sos, state, "mine", time).find((p) => p.type === "sos");
  state = JSON.parse(JSON.stringify(state));
  assert.deepEqual(projectGateway({ ...sos, sequence: 1, packets: 26 }, state, "mine", time + 500).find((p) => p.type === "sos"), original);
  projectGateway({ ...gateway, sequence: 0, packets: 0, state: "WAITING" }, state, "mine", time + 1000);
  const events = projectGateway({ ...sos, packets: 1, sequence: 1 }, state, "mine", time + 1500).filter((p) => p.type === "sos");
  assert.equal(events.length, 2);
  assert.equal(events[0].eventId, original.eventId);
  assert.notEqual(events[1].eventId, original.eventId);
});
