import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after } from "node:test";

process.env.FORESIGHT_DATABASE_PATH = path.join(mkdtempSync(path.join(tmpdir(), "foresight-personnel-")), "test.sqlite");
process.env.FORESIGHT_PERSONNEL_DEMO = "1";
const { closeDatabase } = await import("../lib/server/db.ts");
const { workspaceFor, list } = await import("../lib/server/repository.ts");
const { acknowledgePersonnelAlert, ingestPersonnel, provisionPersonnelDevice } = await import("../lib/server/personnel.ts");
after(closeDatabase);

test("personnel telemetry scopes identities and keeps late SOS separate from latest location and accountability", async () => {
  const ctx = await workspaceFor(randomUUID());
  const [person] = await list(ctx, "person");
  const initialRoll = await list(ctx, "check-in");
  await provisionPersonnelDevice(ctx, { kind: "receiver", source: "physical", code: "east", zoneId: "zone-b" });
  await provisionPersonnelDevice(ctx, { kind: "receiver", source: "physical", code: "north", zoneId: "zone-a" });
  await provisionPersonnelDevice(ctx, { kind: "wearable", source: "physical", code: "tag", personId: person.id });
  const receipt = new Date();
  const event = {
    mineId: ctx.workspaceId, eventId: "seen", deviceId: "tag", receiverId: "east", type: "observation",
    observedAt: receipt.toISOString(), sequence: 3, rssi: -65, batteryPercent: 84,
  };
  await assert.rejects(ingestPersonnel(ctx, event, "demo", receipt), /Provision/);
  await assert.rejects(ingestPersonnel(ctx, { ...event, mineId: randomUUID() }, "physical", receipt), /different mine/);
  await assert.rejects(ingestPersonnel(ctx, { ...event, batteryPercent: 101 }, "physical", receipt));
  const seen = await ingestPersonnel(ctx, event, "physical", receipt);
  assert.equal(seen.applied, true);
  assert.deepEqual(await ingestPersonnel(ctx, event, "physical", new Date(receipt.getTime() + 1000)), seen);
  await assert.rejects(ingestPersonnel(ctx, { ...event, rssi: -80 }, "physical", receipt), /already used/);

  const sos = { ...event, eventId: "sos", receiverId: "north", type: "sos", sequence: 2,
    observedAt: new Date(receipt.getTime() - 1000).toISOString() };
  assert.equal((await ingestPersonnel(ctx, sos, "physical", receipt)).applied, false);
  await ingestPersonnel(ctx, { ...sos, receiverId: "east" }, "physical", receipt);
  const [alert] = await list(ctx, "personnel-alert");
  assert.equal((await list(ctx, "personnel-alert")).length, 1);
  const tag = (await list(ctx, "personnel-device")).find((d) => d.data.kind === "wearable");
  assert.equal(tag?.data.lastZoneId, "zone-b");
  assert.equal(tag?.data.batteryPercent, 84);
  const acknowledged = await acknowledgePersonnelAlert(ctx, alert.id);
  assert.equal(acknowledged.data.status, "open");
  assert.ok(acknowledged.data.acknowledgedAt);
  assert.deepEqual(await list(ctx, "check-in"), initialRoll);
});

test("physical SOS acknowledgement sync and welfare are separate audited actions", async () => {
  const ctx = await workspaceFor(randomUUID());
  const [person] = await list(ctx, "person");
  const api = await import("../lib/server/personnel.ts");
  const { insert, get } = await import("../lib/server/repository.ts");
  const { updateRollEntry } = await import("../lib/server/emergency.ts");
  const now = new Date();
  await insert(ctx, "check-in", { personId: person.id, personName: person.data.name, shaftId: "main-shaft",
    shaftName: "Main shaft", declaredZoneId: "zone-a", timeIn: now.toISOString(),
    expectedReturn: new Date(now.getTime() + 60_000).toISOString(), status: "declared-underground", statusHistory: [] });
  await api.provisionPersonnelDevice(ctx, { kind: "receiver", source: "physical", code: "GATEWAY-001", zoneId: "zone-a" });
  const wearable = await api.provisionPersonnelDevice(ctx, { kind: "wearable", source: "physical", code: "WEARABLE-001", personId: person.id });
  await api.assignPersonnelZone(ctx, wearable.id, { zoneId: "zone-b" });
  await ingestPersonnel(ctx, { mineId: ctx.workspaceId, eventId: "event-1", receiverId: "GATEWAY-001", deviceId: "WEARABLE-001", sequence: 2,
    observedAt: now.toISOString(), type: "sos", hardware: { activity: "INACTIVE", packets: 2, sosCount: 1,
      gatewaySosActive: true, gatewaySosAcknowledged: false, ax: 1, gy: 0 } }, "physical", now);
  const [alert] = await list(ctx, "personnel-alert");
  assert.equal(alert.data.zoneId, "zone-b");
  assert.deepEqual(await api.gatewayAcknowledgement(ctx, "event-1"), { pending: false });
  await api.acknowledgePersonnelAlert(ctx, alert.id);
  assert.deepEqual(await api.gatewayAcknowledgement(ctx, "event-1"), { pending: true });
  await api.gatewayAcknowledgement(ctx, "event-1", true);
  assert.equal((await get(ctx, alert.id)).data.status, "open");
  const linked = await api.linkPersonnelEmergency(ctx, alert.id, { confirmReal: true });
  assert.equal((await get(ctx, String(linked.data.emergencyId))).data.personnelAlertId, alert.id);
  await assert.rejects(api.resolvePersonnelAlert(ctx, alert.id, { note: "Welfare still unknown" }), /rescue roll first/);
  const entry = await get(ctx, String(linked.data.rollEntryId), "roll-entry");
  await updateRollEntry(ctx, entry.id, { expectedRevision: entry.revision, status: "accounted-for", note: "Seen by supervisor" });
  assert.equal((await api.resolvePersonnelAlert(ctx, alert.id, { note: "Checked in person at muster" })).data.status, "resolved");
});
