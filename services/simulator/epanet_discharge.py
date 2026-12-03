"""Bounded subprocess adapter for the fictional EPANET discharge study."""
import json
import math
from pathlib import Path
import subprocess


def validate_loss(loss):
    if type(loss) not in (float, int) or not math.isfinite(loss) or not 1 <= loss <= 100:
        raise ValueError("Discharge head loss must be between 1 and 100 m at 10 L/s.")


def solve_discharge(loss):
    validate_loss(loss)
    script = Path(__file__).with_suffix(".mjs")
    try:
        result = subprocess.run(
            ["node", str(script), str(loss)], check=True, capture_output=True, text=True, timeout=8,
        )
        # Toolkit warnings also appear on the process streams. Refuse an
        # ambiguous result rather than treating a hydraulic warning as success.
        if result.stderr.strip():
            raise ValueError("Hydraulic diagnostics were reported")
        discharge = json.loads(result.stdout)["dischargeM3s"]
        if type(discharge) not in (float, int) or not 0 < discharge <= 0.01:
            raise ValueError("Invalid forward discharge")
    except (OSError, subprocess.SubprocessError, ValueError, TypeError, KeyError) as error:
        raise ValueError("EPANET could not calculate a valid forward discharge for this run.") from error
    return discharge
