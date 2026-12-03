"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { MineModel } from "@/lib/domain/mine-model";
import { PlanView, zoneColour, type HardwareMarker } from "./mine";
import { activeBaseMap } from "./surface-data";
import { date, Field, rows, type ViewProps } from "./shared";

const HardwareMine = dynamic(() => import("./tunnels-3d"), { ssr: false });
const hardwareFreshMs = 25_000;
const resolvedSosHoldMs = 30_000;
const active = new Set(["declared-underground", "return-overdue", "confirmed-missing"]);
const isRecent = (value: unknown, now: number) => now - Date.parse(String(value)) < 90_000;

export function PersonnelMonitor({ data, post, refresh }: ViewProps) {
  const published = rows(data, "mine-model-revision").find((e) => e.data.status === "published");
  // A telemetry refresh returns a new copy of the same geometry. Preserve the
  // active 3D camera until the published revision changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const model = useMemo(() => published?.data.model as MineModel | undefined, [published?.id, published?.revision]);
  const people = rows(data, "person");
  const devices = rows(data, "personnel-device");
  const roster = rows(data, "check-in").filter((e) => active.has(e.data.status));
  const alertRecords = rows(data, "personnel-alert");
  const alerts = alertRecords.filter((e) => e.data.status === "open");
  const operator = ["administrator", "supervisor"].includes(data.workspace.role);
  const demo = data.features?.personnelDemo === true && model?.meta.fictional === true;
  const [source, setSource] = useState<"physical" | "demo">("physical");
  const [kind, setKind] = useState("receiver");
  const [selection, select] = useState("");
  const [trackingTag, setTrackingTag] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [show3D, setShow3D] = useState(false);
  const [audioEnabled, setAudioEnabled] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  const sounding = audioEnabled && source === "physical" && alerts.some((a) => a.data.source === "physical" && !a.data.acknowledgedAt);
  useEffect(() => () => { void audio.current?.close(); }, []);
  useEffect(() => {
    if (!sounding || !audio.current) return;
    const context = audio.current;
    function beep() {
      if (context.state !== "running") return;
      const oscillator = context.createOscillator();
      const volume = context.createGain();
      oscillator.frequency.value = 740;
      volume.gain.value = 0.15;
      oscillator.connect(volume).connect(context.destination);
      oscillator.onended = () => { oscillator.disconnect(); volume.disconnect(); };
      oscillator.start();
      oscillator.stop(context.currentTime + 0.25);
    }
    beep();
    const timer = setInterval(beep, 1500);
    return () => clearInterval(timer);
  }, [sounding]);
  async function toggleAudio() {
    if (audioEnabled) { setAudioEnabled(false); return; }
    try {
      audio.current ??= new AudioContext();
      await audio.current.resume();
      setAudioEnabled(true);
    } catch {
      setMessage("This browser could not enable the SOS alarm.");
    }
  }
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);
  if (!model || (!devices.length && !operator && !alerts.length)) return null;
  const origin = demo ? source : "physical";
  const visible = devices.filter((d) => d.data.source === origin);
  const activeAlerts = alerts.filter((alert) => alert.data.source === origin);
  const receivers = visible.filter((d) => d.data.kind === "receiver");
  const tags = visible.filter((d) => d.data.kind === "wearable");
  const selected = visible.find((d) => d.id === selection);
  const selectedAlert = activeAlerts.find((a) => a.id === selection);
  const tracked = origin === "demo" && tags.find((tag) => tag.data.code === trackingTag);
  const demoZone = tracked && isRecent(tracked.data.observedAt, now) && typeof tracked.data.lastZoneId === "string"
    ? tracked.data.lastZoneId : undefined;
  const focusZone = selectedAlert?.data.zoneId ?? (selected?.data.kind === "receiver" ? selected.zoneId : selected?.data.assignedZoneId ?? selected?.data.lastZoneId) ?? demoZone;
  const zone = (id: unknown) => model.zones.find((z) => z.id === id)?.name ?? "Unknown zone";
  const name = (id: unknown) => people.find((p) => p.id === id)?.data.name ?? "Unknown person";
  const tagFor = (personId: string) => tags.find((t) => t.data.personId === personId);
  const fresh = (value: unknown) => now - Date.parse(String(value)) < hardwareFreshMs;
  const recentResolutions = alertRecords.filter(({ data: alert }) =>
    alert.source === "physical" && alert.status === "resolved" &&
    Date.parse(String(alert.resolvedAt)) > now - resolvedSosHoldMs);
  const hardwareMarkers: HardwareMarker[] = [];
  if (origin === "physical") for (const tag of tags) {
    const checkIn = roster.find((row) => row.data.personId === tag.data.personId);
    const alert = activeAlerts.find((item) => item.data.deviceId === tag.data.code);
    const resolved = recentResolutions.find((item) => item.data.deviceId === tag.data.code);
    if (!tag.data.assignedZoneId && !checkIn && !alert && !resolved) continue;
    const zoneModel = [tag.data.assignedZoneId, (alert ?? resolved)?.data.zoneId, tag.data.lastZoneId, checkIn?.data.declaredZoneId]
      .map((id) => model.zones.find((item) => item.id === id))
      .find(Boolean);
    if (!zoneModel) continue;
    const segments = model.tunnels.filter((item) => zoneModel.tunnelIds.includes(item.id)).flatMap((tunnel) => {
      const from = model.junctions.find((item) => item.id === tunnel.from);
      const to = model.junctions.find((item) => item.id === tunnel.to);
      return from && to ? [{ from, to }] : [];
    });
    const segment = segments.find(({ from, to }) => from.z != null && to.z != null) ?? segments[0];
    if (!segment) continue;
    const { from, to } = segment;
    const receiver = receivers.find((item) => item.data.code === tag.data.receiverId);
    const state = fresh(tag.data.observedAt) && fresh(receiver?.data.observedAt)
      ? receiver?.data.hardware?.activity ?? tag.data.hardware?.activity
      : null;
    const color = alert || resolved ? "#d92d20" : "#13795b";
    const status = alert ? "SOS unresolved" : resolved ? "SOS recently resolved" : state ?? "Telemetry unavailable";
    hardwareMarkers.push({ id: tag.id, x: (from.x + to.x) / 2, y: (from.y + to.y) / 2,
      z: from.z == null || to.z == null ? null : (from.z + to.z) / 2, color, sos: !!alert,
      label: `${name(tag.data.personId)} · ${zoneModel.name} · approximate zone · ${status}${checkIn ? "" : " · Not checked in"}` });
  }
  const recent = roster.filter((r) => {
    const tag = tagFor(r.data.personId);
    return isRecent(tag?.data.observedAt, now) && Date.parse(String(tag?.data.observedAt)) >= Date.parse(String(r.data.timeIn)) && model.zones.some((z) => z.id === tag?.data.lastZoneId);
  }).length;

  async function action(run: () => Promise<unknown>, success: string) {
    setBusy(true);
    setMessage("");
    try {
      await run();
      await refresh();
      setMessage(success);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Operation failed.");
    } finally {
      setBusy(false);
    }
  }

  function provision(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void action(() => post("personnel/devices", {
      source: origin, kind, code: form.get("code"),
      ...(kind === "receiver" ? { zoneId: form.get("assignment") } : { personId: form.get("assignment") }),
    }), "Device registered.");
  }

  function demoPacket(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const timestamp = Date.now();
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const startsTracking = submitter?.getAttribute("value") === "start";
    const deviceId = String(form.get("wearable"));
    void action(async () => {
      await post("personnel/demo", {
        mineId: data.workspace.id, eventId: crypto.randomUUID(), observedAt: new Date(timestamp).toISOString(),
        type: startsTracking ? "observation" : form.get("type"),
        deviceId, receiverId: form.get("receiver"), sequence: timestamp,
      });
      if (startsTracking) {
        select("");
        setTrackingTag(deviceId);
      }
    }, startsTracking ? "Demo tracking started." : "Demo event recorded.");
  }

  return (
    <section className="fs-panel" aria-labelledby="personnel-monitor-heading">
      <div className="fs-section-heading">
        <div>
          <h3 id="personnel-monitor-heading">Personnel observations</h3>
          <p>{origin === "demo" ? "Demo telemetry" : "Physical telemetry"} · {recent} recently detected · {roster.length - recent} unknown or stale · {receivers.filter((d) => isRecent(d.data.observedAt, now)).length}/{receivers.length} receivers heard recently</p>
        </div>
        {demo && <Field label="Observation source"><select value={source} onChange={(event) => { setSource(event.target.value as typeof source); setTrackingTag(null); }}><option value="physical">Physical</option><option value="demo">Demo</option></select></Field>}
      </div>
      {activeAlerts.length > 0 && (
        <section className="fs-panel" aria-labelledby="personnel-sos-heading">
          <h4 id="personnel-sos-heading" className="fs-tone-red">Open SOS alerts</h4>
          <ul>{activeAlerts.map((alert) => (
            <li key={alert.id}>
              <strong>SOS · {name(alert.data.personId)}</strong> · {date(alert.data.observedAt)} · {alert.data.acknowledgedAt ? "Acknowledged, still open" : "Needs acknowledgement"}
              {" · "}<button type="button" className="fs-inline-link" aria-pressed={selection === alert.id} onClick={() => select(alert.id)}>{zone(alert.data.zoneId)}</button>
              {alert.data.gatewayAcknowledgement === "pending" && <> · Waiting for ESP32 acknowledgement</>}
              {alert.data.gatewayAcknowledgement === "delivered" && <> · ESP32 acknowledged</>}
              {operator && !alert.data.acknowledgedAt && (
                <button type="button" className="fs-button secondary" disabled={busy}
                  onClick={() => void action(() => post(`personnel/alerts/${alert.id}/acknowledge`), "Alert acknowledged and still open.")}>
                  Acknowledge SOS
                </button>
              )}
              {operator && origin === "physical" && !alert.data.emergencyId && (
                <form onSubmit={(event) => {
                  event.preventDefault();
                  void action(() => post(`personnel/alerts/${alert.id}/rescue-roll`, { confirmReal: true }), "SOS linked to an incident and rescue roll below.");
                }}>
                  <label><input type="checkbox" required /> Confirm this physical SOS response</label>{" "}
                  <button className="fs-button secondary" disabled={busy}>Start or link rescue roll</button>
                </form>
              )}
              {operator && alert.data.rollEntryId && (
                <form onSubmit={(event) => {
                  event.preventDefault();
                  const note = new FormData(event.currentTarget).get("note");
                  void action(() => post(`personnel/alerts/${alert.id}/resolve`, { note }), "SOS resolved with recorded welfare.");
                }}>
                  <Field label="SOS resolution note"><input name="note" minLength={3} maxLength={500} required /></Field>
                  <button className="fs-button secondary" disabled={busy}>Resolve after welfare confirmation</button>
                </form>
              )}
            </li>
          ))}</ul>
        </section>
      )}
      {origin === "physical" && (
        <section className="fs-panel" aria-label="Hardware connection">
          <div className="fs-section-heading">
            <h4>Hardware connection</h4>
            <button type="button" className="fs-button secondary" onClick={() => void toggleAudio()} aria-pressed={audioEnabled}>
              {audioEnabled ? "Mute SOS audio" : "Enable SOS audio"}
            </button>
          </div>
          {!receivers.length && <p>Register GATEWAY-001 under Sensor network to connect the bridge.</p>}
          <ul>{receivers.map((receiver) => <li key={receiver.id}>
            <strong>{receiver.data.code}</strong> · {fresh(receiver.data.observedAt) ? "Gateway online" : "Gateway offline or waiting"}
            {receiver.data.hardware && <> · {receiver.data.hardware.activity} · {receiver.data.hardware.packets} packets</>}
            {receiver.data.hardware?.gatewaySosActive && <> · SOS active at gateway</>}
          </li>)}</ul>
          <ul>{tags.map((tag) => <li key={tag.id}>
            <strong>{tag.data.code}</strong> · {name(tag.data.personId)} · {zone(tag.data.assignedZoneId ?? tag.data.lastZoneId)} (manual zone)
            {" · "}{fresh(tag.data.observedAt) ? tag.data.hardware?.activity ?? "Observed" : "Stale or unavailable"}
            {typeof tag.data.rssi === "number" && <> · {tag.data.rssi} dBm</>}
            {tag.data.observedAt && <> · Last seen {date(tag.data.observedAt)}</>}
            {operator && <Field label={`Manual zone for ${tag.data.code}`}>
              <select disabled={busy} value={tag.data.assignedZoneId ?? ""} onChange={(event) => {
                const zoneId = event.target.value;
                void action(async () => {
                  await post(`personnel/devices/${tag.id}/zone`, { zoneId: zoneId || null });
                  select(tag.id);
                }, "Manual zone saved.");
              }}>
                <option value="">Use receiver's assigned zone</option>
                {model.zones.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </Field>}
          </li>)}</ul>
          <button type="button" className="fs-button secondary" aria-pressed={show3D} onClick={() => setShow3D(!show3D)}>{show3D ? "Show 2D plan" : "Show 3D mine"}</button>
        </section>
      )}
      {origin === "physical" && show3D ? (
        <HardwareMine model={model} colour={zoneColour(model)} baseMap={activeBaseMap(data)} hardwareMarkers={hardwareMarkers} label="Manual personnel zones on the 3D mine" />
      ) : (
        <PlanView model={model} height="clamp(230px, 42vw, 460px)" baseMap={activeBaseMap(data)} focusZone={focusZone} demoZone={demoZone} hardwareMarkers={hardwareMarkers} label="Personnel observation zones on the published mine plan" />
      )}
      {hardwareMarkers.length > 0 && <p className="fs-help">Dots show approximate zones. Green means no current or recent SOS. An open SOS pulses red, then stays solid red for {resolvedSosHoldMs / 1000} seconds after resolution. Wearable activity and freshness are shown under Hardware connection.</p>}
      {trackingTag && origin === "demo" && (
        <div>
          <p>{demoZone ? `Demo tracking · ${trackingTag} · approximate zone: ${zone(demoZone)}` : "Demo observation is stale or unavailable."}</p>
          <button type="button" className="fs-button secondary" onClick={() => { setTrackingTag(null); setMessage(""); }}>Stop demo tracking</button>
        </div>
      )}
      <p className="fs-help">Selecting a device highlights its receiver zone. A zone is approximate. A stale observation does not change the declared roll.</p>
      <ul>
        {roster.map((checkIn) => {
          const tag = tagFor(checkIn.data.personId);
          const observedAt = tag?.data.observedAt;
          const status = !observedAt || zone(tag?.data.lastZoneId) === "Unknown zone" ? "Location unknown" : isRecent(observedAt, now) && Date.parse(observedAt) >= Date.parse(String(checkIn.data.timeIn)) ? "Recently detected" : "Stale last-known location";
          return <li key={checkIn.id}>
            <strong>{checkIn.data.personName}</strong> · {status}
            {tag && <> · <button type="button" className="fs-inline-link" onClick={() => select(tag.id)} aria-pressed={selection === tag.id}>{tag.data.code} · {zone(tag.data.lastZoneId)}</button></>}
            {observedAt && <> · {date(observedAt)}</>}
            {typeof tag?.data.batteryPercent === "number" && <> · {tag.data.batteryPercent}% battery</>}
          </li>;
        })}
      </ul>
      <details>
        <summary>Sensor network ({receivers.length} receivers)</summary>
        <ul>{receivers.map((r) => <li key={r.id}><button type="button" className="fs-inline-link" onClick={() => select(r.id)} aria-pressed={selection === r.id}>{r.data.code}</button> · {zone(r.zoneId)} · {isRecent(r.data.observedAt, now) ? "Heard recently" : "Unseen or stale"}</li>)}</ul>
        {operator && origin === "physical" && <form onSubmit={(event) => {
          event.preventDefault();
          const name = new FormData(event.currentTarget).get("name");
          void action(() => post("people", { name, role: "miner", channels: { sms: false, whatsapp: false } }), "Miner registered. Assign the wearable below and use Manual check-in to start the shift.");
        }}>
          <Field label="New miner name"><input name="name" minLength={2} maxLength={100} required /></Field>
          <button className="fs-button secondary" disabled={busy}>Register miner</button>
        </form>}
        {operator && <form onSubmit={provision}>
          <Field label="Device type"><select value={kind} onChange={(event) => setKind(event.target.value)}><option value="receiver">Receiver</option><option value="wearable">Wearable</option></select></Field>
          <Field label="Device ID"><input name="code" pattern="[a-zA-Z0-9_\\-]{1,64}" required /></Field>
          <Field label={kind === "receiver" ? "Receiver zone" : "Assigned person"}><select name="assignment" required>
            <option value="">Choose an assignment</option>
            {(kind === "receiver" ? model.zones.map((z) => ({ id: z.id, label: z.name })) : people.map((p) => ({ id: p.id, label: p.data.name }))).map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select></Field>
          <button className="fs-button secondary" disabled={busy}>Register device</button>
        </form>}
      </details>
      {operator && origin === "demo" && <details><summary>Send a controlled demo event</summary>
        <form onSubmit={demoPacket}>
          <Field label="Demo receiver"><select name="receiver" required><option value="">Choose a receiver</option>{receivers.map((r) => <option key={r.id}>{r.data.code}</option>)}</select></Field>
          <Field label="Demo tag"><select name="wearable" required><option value="">Choose a tag</option>{tags.map((t) => <option key={t.id}>{t.data.code}</option>)}</select></Field>
          <Field label="Demo event"><select name="type"><option value="observation">Zone observation</option><option value="sos">SOS</option></select></Field>
          <button className="fs-button secondary" disabled={busy}>Record demo event</button>{" "}
          <button type="submit" className="fs-button secondary" value="start" disabled={busy}>Start demo tracking</button>
        </form>
      </details>}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
