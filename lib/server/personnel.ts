import { z } from "zod";
import { activeCheckIns } from "./checkins.ts";
import { declareEmergency } from "./emergency.ts";
import { publishedModel } from "./mine-model.ts";
import { atomic, DomainError, get, hash, idempotent, insert, list, update, type Context } from "./repository.ts";

const code = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/);
const source = z.enum(["physical", "demo"]);
const device = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("receiver"), code, source, zoneId: code }).strict(),
  z.object({ kind: z.literal("wearable"), code, source, personId: z.string().uuid() }).strict(),
]);
const hardware = z.object({
  activity: z.enum(["MOVING", "STATIONARY", "INACTIVE", "SIGNAL LOST", "OBSERVING", "WAITING"]),
  packets: z.number().int().nonnegative().safe(),
  gatewaySosActive: z.boolean(),
  gatewaySosAcknowledged: z.boolean(),
  sosCount: z.number().int().nonnegative().safe(),
  idle_ms: z.number().nonnegative().optional(),
  acceleration: z.number().finite().optional(), rotation: z.number().finite().optional(),
  ax: z.number().finite().optional(), ay: z.number().finite().optional(), az: z.number().finite().optional(),
  gx: z.number().finite().optional(), gy: z.number().finite().optional(), gz: z.number().finite().optional(),
}).strict();
const packet = z.object({
  mineId: z.string().uuid(),
  eventId: code,
  receiverId: code,
  deviceId: code.optional(),
  type: z.enum(["heartbeat", "observation", "sos"]),
  observedAt: z.string().datetime({ offset: true }),
  sequence: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  rssi: z.number().int().min(-127).max(0).optional(),
  hardware: hardware.optional(),
  batteryPercent: z.number().min(0).max(100).optional(),
}).strict().refine((p) => (p.type === "heartbeat") === (p.deviceId === undefined), "Supply a wearable for observations and SOS only.");

function requireOperator(ctx: Context) {
  if (!["supervisor", "administrator"].includes(ctx.role))
    throw new DomainError(403, "ROLE_REQUIRED", "A supervisor or administrator is required.");
}

export async function provisionPersonnelDevice(ctx: Context, input: unknown) {
  requireOperator(ctx);
  const body = device.parse(input);
  if (body.source === "demo") await requireDemoMine(ctx);
  if (body.kind === "wearable") await get(ctx, body.personId, "person");
  const devices = await list(ctx, "personnel-device");
  if (devices.some(({ data }) => data.source === body.source &&
    (data.code === body.code || (body.kind === "wearable" && data.personId === body.personId))))
    throw new DomainError(409, "DEVICE_EXISTS", "This device or person already has an assignment for this source.");
  return insert(ctx, "personnel-device", body, body.kind === "receiver" ? body.zoneId : null,
    body.kind === "wearable" ? [{ id: body.personId, relation: "person" }] : []);
}

async function requireDemoMine(ctx: Context) {
  if (process.env.FORESIGHT_PERSONNEL_DEMO !== "1" ||
    ((await publishedModel(ctx))?.data.model as { meta?: { fictional?: boolean } } | undefined)?.meta?.fictional !== true)
    throw new DomainError(403, "DEMO_DISABLED", "Demo telemetry requires an enabled fictional mine.");
}

export async function ingestPersonnel(ctx: Context, input: unknown, origin: z.infer<typeof source>, receipt = new Date()) {
  if (origin === "demo") {
    requireOperator(ctx);
    await requireDemoMine(ctx);
  }
  const event = packet.parse(input);
  if (origin === "demo" && event.hardware) throw new DomainError(422, "DEMO_HARDWARE", "Hardware fields are reserved for physical telemetry.");
  if (event.mineId !== ctx.workspaceId)
    throw new DomainError(403, "MINE_SCOPE", "The gateway is scoped to a different mine.");
  const observed = Date.parse(event.observedAt);
  const receivedAt = receipt.toISOString();
  if (observed > receipt.getTime() + 30_000)
    throw new DomainError(422, "CLOCK_SKEW", "Observation time is ahead of the server clock.");
  return idempotent(ctx, `telemetry_${hash([origin, event.receiverId, event.eventId])}`, event, async () => {
    const devices = (await list(ctx, "personnel-device")).filter((d) => d.data.source === origin);
    const receiver = devices.find((d) => d.data.kind === "receiver" && d.data.code === event.receiverId);
    const wearable = devices.find((d) => d.data.kind === "wearable" && d.data.code === event.deviceId);
    if (!receiver || (event.type !== "heartbeat" && !wearable))
      throw new DomainError(422, "UNKNOWN_DEVICE", "Provision the receiver and wearable for this source first.");
    const newer = (data: Record<string, unknown>) => {
      const previous = Date.parse(String(data.observedAt));
      return !Number.isFinite(previous) || observed > previous ||
        (observed === previous && event.receiverId === data.receiverId && event.sequence > Number(data.sequence));
    };
    const stamp = { observedAt: new Date(observed).toISOString(), receivedAt, sequence: event.sequence, receiverId: event.receiverId };
    const applied = newer((wearable ?? receiver).data);
    if (newer(receiver.data)) await update(ctx, receiver, receiver.revision, { ...receiver.data, ...stamp,
      ...(event.hardware ? { hardware: event.hardware } : {}), ...(event.rssi !== undefined ? { rssi: event.rssi } : {}) });
    const zoneId = wearable?.data.assignedZoneId ?? receiver.zoneId;
    if (wearable && applied) await update(ctx, wearable, wearable.revision, { ...wearable.data, ...stamp,
      lastZoneId: zoneId, ...(event.hardware ? { hardware: event.hardware } : {}), rssi: event.rssi ?? null, batteryPercent: event.batteryPercent ?? null });
    // A late SOS is still evidence. It must not move the tag backwards.
    if (wearable && event.type === "sos") {
      const duplicate = (await list(ctx, "personnel-alert")).some(({ data }) =>
        data.source === origin && data.deviceId === event.deviceId && data.eventId === event.eventId);
      if (!duplicate) await insert(ctx, "personnel-alert", {
        source: origin, status: "open", zoneId, gatewayAcknowledgement: event.hardware ? "available" : null, personId: wearable.data.personId,
        deviceId: event.deviceId, ...stamp, eventId: event.eventId,
      }, null, [{ id: wearable.id, relation: "wearable" }]);
    }
    return { applied, receivedAt };
  }, { category: "personnel-telemetry", maximum: 20_000 });
}

export async function acknowledgePersonnelAlert(ctx: Context, id: string) {
  requireOperator(ctx);
  return atomic(async () => {
    const alert = await get(ctx, id, "personnel-alert");
    if (alert.data.acknowledgedAt) return alert;
    return update(ctx, alert, alert.revision, {
      ...alert.data, ...(alert.data.gatewayAcknowledgement === "available" ? { gatewayAcknowledgement: "pending" } : {}), acknowledgedAt: new Date().toISOString(), acknowledgedBy: ctx.actor,
    });
  });
}

export async function gatewayAcknowledgement(ctx: Context, eventId: unknown, delivered = false) {
  const key = code.parse(eventId);
  return atomic(async () => {
    const alert = (await list(ctx, "personnel-alert")).find((row) => row.data.source === "physical" && row.data.eventId === key);
    if (alert?.data.gatewayAcknowledgement !== "pending") return { pending: false };
    if (delivered) await update(ctx, alert, alert.revision, { ...alert.data,
      gatewayAcknowledgement: "delivered", gatewayAcknowledgedAt: new Date().toISOString(),
    });
    return { pending: !delivered };
  });
}

export async function assignPersonnelZone(ctx: Context, id: string, input: unknown) {
  requireOperator(ctx);
  const { zoneId } = z.object({ zoneId: code.nullable() }).strict().parse(input);
  const model = await publishedModel(ctx);
  if (zoneId && !(model?.data.model as { zones?: { id: string }[] } | undefined)?.zones?.some((zone) => zone.id === zoneId))
    throw new DomainError(422, "UNKNOWN_ZONE", "Choose a published mine zone.");
  const tag = await get(ctx, id, "personnel-device");
  if (tag.data.kind !== "wearable" || tag.data.source !== "physical")
    throw new DomainError(422, "UNKNOWN_DEVICE", "Choose a physical wearable.");
  return update(ctx, tag, tag.revision, { ...tag.data, assignedZoneId: zoneId, assignedAt: new Date().toISOString(), assignedBy: ctx.actor });
}

export async function linkPersonnelEmergency(ctx: Context, id: string, input: unknown) {
  requireOperator(ctx);
  z.object({ confirmReal: z.literal(true) }).strict().parse(input);
  const alert = await get(ctx, id, "personnel-alert");
  if (alert.data.source !== "physical" || alert.data.status !== "open")
    throw new DomainError(422, "SOS_SOURCE", "Choose an open physical SOS.");
  if (alert.data.emergencyId) return alert;
  const shift = (await activeCheckIns(ctx)).find((row) => row.data.personId === alert.data.personId);
  if (!shift) throw new DomainError(409, "NOT_CHECKED_IN", "Check in the assigned miner before starting their rescue roll.");
  const existing = (await list(ctx, "emergency")).find((row) => row.data.status === "active" && row.data.shaftId === shift.data.shaftId);
  const emergency = existing ?? await declareEmergency(ctx, {
    shaftId: shift.data.shaftId, type: "unknown", confirmReal: true, note: `Physical wearable SOS ${alert.id}`,
  }, new Date(), { personnelAlertId: alert.id });
  const entry = (await list(ctx, "roll-entry")).find((row) => row.data.emergencyId === emergency.id && row.data.checkInId === shift.id);
  if (!entry) throw new DomainError(409, "ROLL_ENTRY_MISSING", "The active rescue roll predates this check-in. Review welfare using the shift records.");
  return update(ctx, alert, alert.revision, { ...alert.data, emergencyId: emergency.id, incidentId: emergency.data.incidentId, rollEntryId: entry.id });
}

export async function resolvePersonnelAlert(ctx: Context, id: string, input: unknown) {
  requireOperator(ctx);
  const { note } = z.object({ note: z.string().trim().min(3).max(500) }).strict().parse(input);
  const alert = await get(ctx, id, "personnel-alert");
  if (alert.data.status === "resolved") return alert;
  if (!alert.data.rollEntryId) throw new DomainError(409, "WELFARE_REQUIRED", "Link a rescue roll and record the miner's welfare first.");
  const entry = await get(ctx, String(alert.data.rollEntryId), "roll-entry");
  if (!["accounted-for", "injured"].includes(String(entry.data.status)))
    throw new DomainError(409, "WELFARE_REQUIRED", "Record accounted for or injured on the rescue roll first.");
  return update(ctx, alert, alert.revision, { ...alert.data, status: "resolved", resolvedAt: new Date().toISOString(),
    resolvedBy: ctx.actor, welfare: entry.data.status, resolutionNote: note,
  });
}

export async function personnelContext(ctx: Context) {
  const [shifts, devices] = await Promise.all([activeCheckIns(ctx), list(ctx, "personnel-device")]);
  return shifts.map((shift) => {
    const tag = devices.find((row) => row.data.kind === "wearable" && row.data.source === "physical" && row.data.personId === shift.data.personId);
    return { checkInId: shift.id, name: String(shift.data.personName), shaftId: String(shift.data.shaftId),
      declaredZoneId: shift.data.declaredZoneId ?? null, assignedZoneId: tag?.data.assignedZoneId ?? null,
      lastZoneId: tag?.data.lastZoneId ?? null, observedAt: tag?.data.observedAt ?? null };
  });
}
