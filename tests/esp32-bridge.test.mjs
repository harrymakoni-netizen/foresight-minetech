import assert from "node:assert/strict";
import test from "node:test";
import { projectGateway } from "../scripts/esp32-bridge.mjs";

const time = Date.parse("2026-11-29T08:00:00Z");
const gateway = {
  device_id: "WEARABLE-001", gateway_id: "GATEWAY-001", received: true,
  state: "MOVING", sos_active: false, sos_acknowledged: false, sos_events: 0,
  sequence: 25, packets: 25, age_ms: 100, idle_ms: 0, rssi: -55, ax: 1,
};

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
