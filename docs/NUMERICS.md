# Numerical model and result contract

## What runs in this demo

The browser and the optional local API run the same dependency-free JavaScript forward model. It is a newly written educational demonstrator, **not the Dong laboratory 0D/1D solver**. No patient observations are assimilated. Prescribed blood loss is known scenario input, not an inverse estimate.

The 0D calculation integrates arterial and venous volume states using fourth-order Runge–Kutta with a maximum step of 0.25 seconds. Output is recorded every 2 seconds, with event-aligned steps for bleeding onset and cessation. The conserved budget is

`arterial volume + venous volume + cumulative prescribed loss = initial blood volume`.

The equations are `dVa/dt = Qpump − Qperipheral` and `dVv/dt = Qperipheral − Qpump − Qbleed`. Linear compliances give arterial and venous pressures. Peripheral flow is `(Pa − Pv) / R`, clipped at zero in this deliberately simple forward model. The pump flow is `HR × stroke volume / 60`, with preload-dependent stroke volume. The numerical implementation and all constants are in `src/engine.js`.

Heart-rate increase, vasoconstriction and venous recruitment are explicit heuristic functions of **known** fractional volume loss. They are not fitted baroreflex laws. This is a two-compartment systemic circulation with a mean-flow pump; it lacks separate cardiac chambers, pulmonary circulation, valve mechanics, beat-to-beat elastance, transcapillary refill, organ regulation, transfusion and fluid kinetics, and patient-specific calibration. A smooth curve should not be confused with physiological validation.

The model stops if loss reaches 45% of the supplied initial volume or if its low-flow operating-envelope rule is crossed. These are limits of this demonstrator, **not clinical thresholds**. A stopped simulation returns a shorter time array and a reason in `diagnostics.stopReason`; it does not silently extrapolate. Sliders explore model assumptions rather than recommended treatment parameters.

## Waveforms and dimensional modules

- **0D:** the two volume states are actually integrated. The mean pressure, forward flow, and mass balance come from that calculation. Systolic/diastolic pressures are approximate summaries constructed from stroke volume and arterial compliance.
- **1D illustration:** the distal pulse is a delayed, attenuated proximal pulse, using 0.9 m transit distance, 5.5 m/s wave speed, and amplitude factor 0.82. No 1D conservation-law PDE is solved. These are teaching parameters, not patient measurements.
- **3D illustration:** a procedural vessel geometry and illustrative field can be rendered by the interface. It is not a patient segmentation, a Navier–Stokes solution, CFD validation, or wall-shear-stress calculation.
- **Coupling:** these modules pass display quantities in one direction. The demonstrator does not claim converged, bidirectional 0D/1D/3D multiphysics coupling.

ECG, pulse-oximetry waveforms, ABP pulse morphology, and oxygen saturation are synthetic. Arterial oxygen saturation is intentionally kept nearly unchanged under loss: it is not a substitute for hemoglobin concentration, oxygen delivery, lactate, oxygen extraction, or oxygen debt. Oxygen debt is not estimated. There are no calibrated stage probabilities or Bayesian credible intervals.

## Scenarios

| ID | Prescribed input | Purpose |
| --- | --- | --- |
| `stable` | No loss | Reference equilibrium and conservation |
| `hemorrhage` | 60 mL/min starting at 2 min | Forward response to continuing loss |
| `dropout` | 45 mL/min starting at 1 min; missing ABP at 8–9.5 and 13–13.5 min | Data-quality handling |
| `source-control` | 70 mL/min from 2 to 12 min | Stop the input without restoring lost volume |

The source-control case is a counterfactual change to a known input. It does not prescribe an intervention, dose, or clinical action.

## Public JavaScript interface

```js
import { SCENARIOS, DEFAULT_PARAMETERS, simulate, sampleAt, buildWaveforms } from './src/engine.js';
import { validateModelResult, createTemplate } from './src/contracts.js';

const result = simulate({ scenarioId: 'hemorrhage', bleedRateMlMin: 50 });
const state = sampleAt(result, 600); // seconds
const waveforms = buildWaveforms(result, 600, 6);
const validation = validateModelResult(result);
```

`simulate` is deterministic and runs in both a browser and Node. `sampleAt` returns interpolated summary values plus `time`, `abpMissing` and `lossFraction`. Null values are never bridged. `buildWaveforms` returns arrays named `time`, `ecg`, `abp`, `ppg` and `distalAbp`. Missing ABP is null, not a guessed or flattened waveform. Intervals before simulation start are null as well.

## Result schema, version 1.0

The import format is a JSON object, never executable code. `examples/model-template.json` is a minimal valid example; the other example files contain full forward simulations.

| Field | Meaning |
| --- | --- |
| `schemaVersion` | Exactly `"1.0"` |
| `id`, `name`, `description` | Safe identifier and plain text |
| `kind` | `"0D"`, `"1D"`, `"3D"`, or `"coupled"` |
| `source` | `"synthetic"`, `"imported"`, or `"solver"`; an author-supplied provenance label |
| `units` | `time:"s"`, `pressure:"mmHg"`, `flow:"mL/s"`, `volume:"mL"`, `cardiacOutput:"L/min"` |
| `provenance` | Solver, version, validation label, notes; a validation label does not certify a model |
| `time` | 2–20,000 strictly increasing finite time points from 0 to 86,400 s |
| `signals` | Same-length numeric arrays; `null` means missing, not zero |
| `parameters` | Optional scalar metadata only; no formulas or executable content |
| `quality.abpMissingRanges` | Optional `[start,end]` intervals in seconds |

Required signal arrays are `heartRate` (bpm), `systolicPressure`, `diastolicPressure`, `map` (mmHg), `cardiacOutput` (L/min), `bloodVolume`, and `bloodLoss` (mL). A real solver that cannot identify blood loss should provide nulls and explanatory provenance; it should not invent a value to satisfy the UI. Optional signals include `spo2` (%), `venousPressure` (mmHg), `strokeVolume` (mL), compartment volumes (mL), `systemicResistance` (mmHg·s/mL), and the teaching model's dimensionless `compensationIndex`.

The importer rejects unit mismatches, nonfinite values, incompatible array lengths, nonmonotonic time, invalid pressure ordering, excessive data lengths, unsafe text, and unknown signal names. Unknown top-level metadata is dropped. The interface should also apply the exported 8 MiB file limit **before** parsing JSON. JSON imports never run adapters or arbitrary Python/JavaScript. Units are not guessed or silently converted.

Range checks catch data-contract errors; they are not a definition of the clinically plausible range. Changes to the signal contract should be accompanied by a schema-version change and an explicit adapter.

## Verification versus validation

Run `node --test tests/engine.test.mjs` to check reference equilibrium, mass conservation, exact event timing, finite outputs, declared units, missing-signal behavior, simulation limits, and invalid-import rejection. These tests establish software properties of this toy model. They do not establish clinical accuracy, numerical convergence of a full cardiovascular solver, predictive calibration, sensitivity/specificity, or clinical utility. See `SCIENTIFIC_REVIEW.md` for the independent scientific review and intended validation path.
