// Bounded fictional network. Only a validated loss value enters the INP.
import { FlowUnits, LinkProperty, Project, Workspace } from "epanet-js";

const loss = Number(process.argv[2]);
if (!Number.isFinite(loss) || loss < 1 || loss > 100) throw new Error("Invalid discharge head loss.");

const workspace = new Workspace();
await workspace.loadModule();
workspace.writeFile("discharge.inp", `[JUNCTIONS]
J 0 0
[RESERVOIRS]
S 0
D 10
[PUMPS]
P S J HEAD PUMP
[VALVES]
V J D 100 GPV LOSS 0
[CURVES]
PUMP 0 30
PUMP 5 20
PUMP 10 10
LOSS 0 0
LOSS 10 ${loss}
[OPTIONS]
UNITS LPS
HEADLOSS H-W
[TIMES]
DURATION 0
[END]
`);
const model = new Project(workspace);
model.open("discharge.inp", "discharge.rpt", "");
try {
  if (model.getFlowUnits() !== FlowUnits.LPS) throw new Error("Unexpected discharge units.");
  model.openH();
  try {
    model.initH(0);
    model.runH();
    const pump = model.getLinkValue(model.getLinkIndex("P"), LinkProperty.Flow);
    const outlet = model.getLinkValue(model.getLinkIndex("V"), LinkProperty.Flow);
    if (!Number.isFinite(pump) || !Number.isFinite(outlet) || pump <= 0 || pump > 10 || Math.abs(pump - outlet) > 1e-5) {
      throw new Error("The pump operating point is outside the forward modelled range.");
    }
    console.log(JSON.stringify({ dischargeM3s: pump / 1000 }));
  } finally {
    model.closeH();
  }
} finally {
  model.close();
}
