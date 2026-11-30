import { expect, test } from "@playwright/test";
// Spec §16.1 browser rows: manual check-in, consent, server-first protection,
// accounted for, dry-run message state, phone width.
test("manual check-in needs consent, offline saves are 'not yet registered', accounted for stops the ladder", async ({ page, context }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Underground now", exact: true })).toBeVisible();
  await expect(page.getByText(/Escalation scheduler (stopped|has never reported)/)).toBeVisible();
  await page.getByRole("button", { name: "Manual check-in" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Person").selectOption({ label: "Rudo C. (fictional)" });
  await expect(dialog.getByText(/No consent recorded/)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Register check-in" })).toBeDisabled();
  await dialog.getByLabel("Consent note (how it was given)").fill("Signed paper form at the lamp room");
  await dialog.getByRole("button", { name: "Record consent given in person" }).click();
  await expect(dialog.getByRole("button", { name: "Register check-in" })).toBeEnabled();
  await dialog.getByLabel("Shaft").selectOption({ label: "2. East incline" });
  await dialog.getByLabel("Buddy").selectOption({ label: "Tendai M. (fictional)" });
  // Save on device first: shown as not yet registered until the server stores it.
  await dialog.getByRole("button", { name: "Save on this device (offline)" }).click();
  await expect(page.getByText(/not yet registered/).first()).toBeVisible();
  await expect(page.locator(".fs-count").first()).toContainText("0");
  await page.getByRole("button", { name: "Sync now" }).click();
  const card = page.getByRole("article", { name: /East incline: 1 declared underground/ });
  await expect(card).toBeVisible();
  await expect(card).toContainText("Rudo C. (fictional)");
  await expect(card).toContainText("Declared underground");
  await expect(card).toContainText("manual check-in");
  await card.getByRole("button", { name: "Accounted for" }).click();
  await page.getByRole("dialog").getByLabel(/Reason/).fill("Seen on surface by the shift boss");
  await page.getByRole("dialog").getByRole("button", { name: "Accounted for" }).click();
  await expect(page.getByRole("article", { name: /East incline: 0 declared underground/ })).toBeVisible();
  await page.goto("/#checkins");
  await expect(page.getByRole("heading", { name: "Check-ins", exact: true })).toBeVisible();
  await expect(page.locator("table").first()).toContainText("Accounted for");
  await expect(page.locator("table").first()).toContainText("Manual check-in");
  void context;
});
test("Underground now fits a 390 px phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Underground now", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Manual check-in" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("a manual zone places the wearable marker, and the marker pulses red on SOS in both plans", async ({ page }) => {
  let sos = false;
  await page.route("**/api/workspace/state", async (route) => {
    const response = await route.fetch();
    if (!sos || !response.ok()) return route.fulfill({ response });
    const body = await response.json();
    const tag = body.entities.find((row: { data: { code?: string } }) => row.data.code === "WEARABLE-001");
    if (tag) body.entities.push({
      id: "bench-sos", kind: "personnel-alert", data: {
        status: "open", source: "physical", deviceId: tag.data.code, personId: tag.data.personId,
        zoneId: tag.data.assignedZoneId, observedAt: new Date().toISOString(), acknowledgedAt: new Date().toISOString(),
      },
    });
    await route.fulfill({ response, json: body });
  });
  await page.goto("/#underground");
  const monitor = page.getByRole("region", { name: "Personnel observations" });
  await monitor.getByText("Sensor network (0 receivers)").click();
  await monitor.getByLabel("Device type").selectOption("wearable");
  await monitor.getByLabel("Device ID").fill("WEARABLE-001");
  await monitor.getByLabel("Assigned person").selectOption({ label: "Rudo C. (fictional)" });
  await monitor.getByRole("button", { name: "Register device" }).click();
  const assignment = monitor.getByLabel("Manual zone for WEARABLE-001");
  await assignment.selectOption("zone-b");
  await expect(assignment).toHaveValue("zone-b");
  const plan = monitor.getByLabel("Personnel observation zones on the published mine plan");
  const marker = plan.locator("g[aria-label]").filter({ has: page.locator("title", { hasText: "Rudo C. (fictional)" }) });
  await expect(marker).toHaveAttribute("aria-label", /Rudo C.*East development.*Not checked in/);
  sos = true;
  await expect(marker).toHaveAttribute("aria-label", /SOS unresolved/);
  await expect(marker.locator("circle")).toHaveCSS("animation-name", "fs-hardware-sos-pulse");
  await monitor.getByRole("button", { name: "Show 3D mine" }).click();
  const mine = monitor.getByRole("img", { name: "Manual personnel zones on the 3D mine" });
  const dot = mine.locator(".fs-3d-hardware-dot");
  await expect(dot).toBeVisible();
  await expect(dot).toHaveCSS("background-color", "rgb(217, 45, 32)");
  await expect(dot).toHaveCSS("animation-name", "fs-hardware-sos-pulse");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(dot).toHaveCSS("animation-name", "none");
  await expect(dot).toHaveCSS("background-color", "rgb(217, 45, 32)");
});

test("a demo SOS stays open after acknowledgement and leaves the roll intact", async ({ page }) => {
  test.skip(process.env.FORESIGHT_PERSONNEL_DEMO !== "1", "Enable the isolated personnel demo.");
  await page.goto("/");
  await page.getByRole("button", { name: "Manual check-in" }).click();
  const registration = page.getByRole("dialog");
  await registration.getByLabel("Person").selectOption({ label: "Rudo C. (fictional)" });
  await registration.getByLabel("Consent note (how it was given)").fill("Consent recorded at the bench station");
  await registration.getByRole("button", { name: "Record consent given in person" }).click();
  await registration.getByLabel("Shaft").selectOption({ label: "2. East incline" });
  await registration.getByRole("button", { name: "Register check-in" }).click();
  await expect(page.getByRole("article", { name: /East incline: 1 declared underground/ })).toBeVisible();
  const monitor = page.getByRole("region", { name: "Personnel observations" });
  await monitor.getByLabel("Observation source").selectOption("demo");
  await monitor.getByText("Sensor network (0 receivers)").click();
  await monitor.getByLabel("Device ID").fill("east-bench");
  await monitor.getByLabel("Receiver zone").selectOption("zone-b");
  await monitor.getByRole("button", { name: "Register device" }).click();
  await expect(monitor.getByText("Device registered.", { exact: true })).toBeVisible();
  await monitor.getByLabel("Device type").selectOption("wearable");
  await monitor.getByLabel("Device ID").fill("demo-tag");
  await monitor.getByLabel("Assigned person").selectOption({ label: "Rudo C. (fictional)" });
  await monitor.getByRole("button", { name: "Register device" }).click();
  await expect(monitor.getByText("Device registered.", { exact: true })).toBeVisible();
  await monitor.getByText("Send a controlled demo event").click();
  await monitor.getByLabel("Demo receiver").selectOption("east-bench");
  await monitor.getByLabel("Demo tag").selectOption("demo-tag");
  await monitor.getByRole("button", { name: "Start demo tracking" }).click();
  const pulse = monitor.getByTestId("demo-zone-pulse");
  await expect(pulse).toBeVisible();
  await expect(monitor.getByText(/Demo tracking · demo-tag · approximate zone/)).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(pulse.locator(".fs-demo-zone-ring")).toHaveCSS("animation-name", "none");
  await monitor.getByRole("button", { name: "Stop demo tracking" }).click();
  await expect(pulse).toHaveCount(0);
  await monitor.getByLabel("Demo event").selectOption("sos");
  await monitor.getByRole("button", { name: "Record demo event" }).click();
  await expect(monitor.getByText("SOS · Rudo C. (fictional)", { exact: true })).toBeVisible();
  await monitor.getByRole("button", { name: "Acknowledge SOS" }).click();
  await expect(monitor.getByText(/Acknowledged, still open/)).toBeVisible();
  await expect(page.getByRole("article", { name: /East incline: 1 declared underground/ })).toBeVisible();
  await monitor.getByLabel("Observation source").selectOption("physical");
  await expect(monitor.getByText("SOS · Rudo C. (fictional)", { exact: true })).toHaveCount(0);
});
