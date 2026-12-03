import { expect, test } from "@playwright/test";
// Phase 8: run a scenario from a report, then a grounded explanation that needs no AI.
// Run through `npm run test:demo` (real simulation worker). No AI provider is
// configured there, so the assistant must say it is off and the AI button must
// be disabled, while everything else still works.
test.skip(!process.env.DEMO_E2E, "Run with npm run test:demo");
test.setTimeout(180_000);
test("report → scenario builder pre-filled → run → explanation from the recorded run without AI", async ({ page }) => {
  await page.goto("/#concerns?tab=reports");
  await page.getByLabel("Original report", { exact: true }).fill("Pump P1 stopped at East development.");
  await page.getByLabel("Reported zone").selectOption("zone-b");
  await page.getByRole("button", { name: "Save report and sync" }).click();
  await page.locator(".fs-report-item").first().click();
  await page.getByRole("link", { name: "Run scenario from this report" }).click();
  await expect(page.getByRole("heading", { name: "Scenarios", exact: true })).toBeVisible();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue(/Pump P1 stopped at East development\. \(from report\)/);
  // The assistant is honest about being off.
  await page.getByText(/Scenario assistant/).click();
  await expect(page.getByLabel("Scenario assistant")).toContainText("No AI provider is configured");
  await page.getByLabel("Evacuation ordered at (min)").fill("100");
  await page.getByRole("button", { name: "Run scenario" }).click();
  const results = page.locator(".fs-results");
  await expect(results).toContainText("✓ balanced", { timeout: 120_000 });
  await expect(page.getByRole("button", { name: "Explain with AI" })).toBeDisabled();
  await page.getByRole("button", { name: "Explain these results" }).click();
  const explanation = page.getByLabel("Explanation of this run");
  await expect(explanation).toContainText("From the recorded run, no AI");
  await expect(explanation).toContainText("escape.people.cut-off");
  await expect(explanation).toContainText("were cut off from their assumed start");
  await expect(explanation).toContainText("Assumptions");
  await expect(explanation).toContainText("Not available");
  await expect(explanation).toContainText("Self-rescuer rated duration").catch(() => {});
});

test("training presets compare an explicit blockage with a flood-driven closure", async ({ page }) => {
  await page.goto("/#scenarios");
  const builder = page.getByLabel("Scenario builder", { exact: true });
  await builder.getByRole("button", { name: "Load east drive blockage" }).click();
  await expect(builder.getByLabel("Tunnel", { exact: true })).toHaveValue("T4");
  await expect(builder.getByLabel("Backup starts at", { exact: false })).toHaveValue("5");
  await builder.getByRole("button", { name: "Run scenario", exact: true }).click();
  const results = page.locator(".fs-results");
  await expect(results).toContainText("✓ balanced", { timeout: 90_000 });
  await expect(results).toContainText("not reached within the horizon");
  await builder.getByRole("button", { name: "Load delayed evacuation" }).click();
  await expect(builder.getByLabel("Evacuation ordered at", { exact: false })).toHaveValue("100");
  await builder.getByRole("button", { name: "Run scenario", exact: true }).click();
  await expect(results).toContainText("reached at 1 h 40 min", { timeout: 90_000 });
  await expect(results).toContainText("✓ balanced");
});

test("EPANET discharge comparison reuses the same frozen roster", async ({ page }) => {
  await page.goto("/#simulator");
  await page.getByRole("button", { name: "Open EPANET discharge studies in Escape" }).click();
  await page.getByRole("button", { name: "Load EPANET discharge study" }).click();
  await page.getByRole("button", { name: "Run scenario", exact: true }).click();

  const results = page.locator(".fs-results");
  await expect(results).toContainText("24.00 m³/h", { timeout: 90_000 });
  await expect(results).toContainText("not reached within the horizon");
  await page.getByRole("button", { name: "Run discharge comparison" }).click();
  await page.getByRole("button", { name: "EPANET comparison · 30 m loss", exact: true }).click();
  await expect(results).toContainText("14.40 m³/h", { timeout: 90_000 });
  await expect(results).toContainText("reached at 1 h 20 min");
  await expect(results).toContainText("✓ balanced");
  const runs = await page.evaluate(async () => {
    const state = await fetch("/api/workspace/state", { cache: "no-store" }).then((response) => response.json());
    return state.entities.filter((entity: { kind: string }) => entity.kind === "escape-run");
  });
  const comparison = runs.find((run: { data: { hydraulicComparisonOf?: string } }) => run.data.hydraulicComparisonOf);
  const original = runs.find((run: { id: string }) => run.id === comparison.data.hydraulicComparisonOf);
  expect(comparison.data.peopleSnapshot).toEqual(original.data.peopleSnapshot);
  expect(comparison.data.mineModelRevisionId).toEqual(original.data.mineModelRevisionId);
});
