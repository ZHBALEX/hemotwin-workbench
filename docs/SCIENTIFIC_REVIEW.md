# Scientific scope and design review

Reviewed: 29 December 2026. This document separates the supplied project brief, supporting literature, and proposed implementation decisions. It describes a research and usability prototype; it does not establish clinical effectiveness.

## 1. What the supplied report establishes

The supplied progress report describes a clinician-reviewable interface for a reduced-order cardiovascular model in trauma care. Its three intended outcomes are blood-volume-loss estimation, compensation-stage estimation, and projected trajectory. It reports substantial progress on interface design, with model integration and validation still pending. The report's planned solvers are **0D and 1D**. A local **3D** module is an extension requested for this demonstrator, not a previously validated capability established by the report.

The original report remains outside this repository. This repository does not reproduce its signature, personal details, or images. A working interface demonstrates an integration workflow; it does not mean that the laboratory's original solvers, a clinical inference model, or a patient dataset have been supplied or validated.

## 2. Corrections that matter in the interface

| Proposed display | Scientific issue | Design decision for the demo |
| --- | --- | --- |
| Estimated blood loss | A value specified by a synthetic scenario is ground truth for that scenario, not an estimate recovered from vital signs. | Label it **Scenario blood loss** or **Synthetic ground truth**. Reserve **Estimated** for an actual inference adapter. |
| Compensation or shock probability | A deterministic score or threshold does not define a calibrated probability. | Show a **demonstration state** and its rule, or show **Not estimated**. Do not invent percentages. |
| Automatic ATLS class | A model's latent state and an educational shock classification are different constructs. | Keep any educational reference separate from model output; no automatic equivalence. |
| 50% and 90% credible intervals | A pair of manually widened curves or parameter sweeps is not a posterior credible interval. | Label the band **Scenario envelope** or **Sensitivity range** and disclose how it was generated. |
| Oxygen debt | A wide interval alone does not make an unsupported quantity identifiable. | Default to **Not estimated** until the relevant physiological model, data, inference procedure, and validation exist. |
| 3D blood-flow picture | Colored anatomy or particles are not evidence of a computed velocity or wall-shear-stress field. | Distinguish **schematic geometry**, **analytical illustration**, and **imported CFD result**. |
| “Live” monitoring | A replay clock and a connected monitor are different data sources. | Use **Synthetic replay** with a simulation clock. Show acquisition time and signal age for external data. |

These decisions preserve useful interaction while preventing visual polish from overstating evidence.

### Identifiability is a separate requirement

Cardiovascular parameter fitting can be underdetermined when observations are sparse. For example, arterial pressure alone does not uniquely separate cardiac-output and peripheral-resistance contributions. An original hemorrhage/resuscitation modeling study discusses this practical-identifiability problem and the role, and limitations, of regularization. A good waveform fit therefore does not by itself demonstrate accurate internal-state or blood-volume recovery. [1]

**Project recommendation:** calibrate only a defensible subset of parameters; report what is fixed, fitted, or prior-constrained. Evaluate blood-volume estimates against an independent reference, not against the input used to generate the same synthetic signal. A simple Windkessel response is a useful forward model but is not, by itself, a complete closed-loop hemorrhage-estimation model.

### Clinical context should remain visible

The 2023 European trauma-bleeding guideline supports repeated hemoglobin/hematocrit assessment and lactate or base-deficit assessment in the broader evaluation of bleeding and hypoperfusion. It also notes that a normal initial hemoglobin value can mask early bleeding. These observations support a time-stamped laboratory/context panel rather than treating vital signs as a sufficient diagnostic description. They do not validate this demo's numerical estimates. [2]

An original registry analysis of 36,504 trauma patients found that only 9.3% matched the combined heart-rate, systolic-pressure, and neurological criteria of the ATLS classification examined in that study. This finding concerns the classification and data studied at the time; it is not a claim about every later ATLS edition. It is sufficient reason not to convert a dashboard threshold into an authoritative ATLS class. [3]

## 3. Appropriate roles for 0D, 1D, and 3D

SimVascular's official documentation describes 0D networks of lumped components and 1D deformable-vessel models for pressure, flow, and wave propagation. Its 3D workflow uses spatial flow calculations and physiological boundary conditions. The reduced-order documentation specifies CGS units; adapters must therefore declare and convert units rather than assume that every solver uses SI or the clinical display units. [4, 5]

| Layer | Appropriate question | Typical state/output | Required scope statement |
| --- | --- | --- | --- |
| 0D | How do aggregate pressure, flow, and compartment volume respond? | Compartment pressure/volume; branch flow; lumped resistance, compliance, inertance | Specify open-loop versus closed-loop circulation, represented compartments, and feedback laws. |
| 1D | How do pressure and flow waves travel through a vessel network? | Cross-sectional area, pressure, flow as functions of centerline distance and time | Specify vessel geometry, wall law, terminal models, and wave-speed assumptions. |
| 3D | What happens locally within a resolved vascular region? | Velocity and pressure fields; derived quantities if computed | Specify geometry origin, mesh, boundary conditions, blood properties, wall assumptions, and convergence. |

**Project recommendation:** use the lowest-dimensional model that answers the current question. Make local 3D analysis an optional asynchronous job or a clearly identified result replay. Do not require a new 3D solve for every dashboard refresh. Neither higher dimension nor more detailed rendering automatically improves hemorrhage identifiability.

### A coupling interface is a physical contract

A complete multiscale model is not merely three independent outputs displayed together. The original SimVascular methods paper describes coupled downstream lumped models and a formulation that can represent the circulation outside the 3D region. Its coupling is part of the numerical model. [6]

For this project's future adapters, record the following explicitly:

1. **Port identity:** named inlet/outlet, geometry or network node, and outward-normal convention.
2. **Exchanged variables:** volumetric flow and pressure/traction, with units, reference pressure, and sign convention. Do not prescribe incompatible pressure and flow constraints at the same port.
3. **Time contract:** simulation start, time unit, step, subcycling/interpolation policy, and synchronization points.
4. **Domain ownership:** which model owns a vascular region, its compliance, and its resistance. Avoid counting the same physical region twice.
5. **Numerical contract:** one-way replay, explicit two-way exchange, or implicit iteration; relaxation and convergence criteria where applicable.
6. **Diagnostics:** interface flow/pressure residuals, storage terms, solver status, and the last converged time.

Flow through a 3D surface must be obtained from the velocity flux integral using the agreed normal. A compliant region can store volume, so its instantaneous inlet and outlet flows need not be equal. Conservation checks must include the storage term. For a whole-circulation hemorrhage model, external blood loss, fluid input, and any modeled transcapillary exchange must appear in its volume accounting.

The current demo must describe the actual coupling implemented. File import or sequential replay should not be advertised as a validated, bidirectionally coupled 0D-1D-3D solver. Availability of a library interface also does not establish that a particular local solver version supports every desired coupling mode.

## 4. Data and result provenance

Each displayed quantity should retain these fields through import, calculation, export, and display:

- Quantity name, unit, value or explicit `null`, and timestamp.
- Origin: synthetic input, external observation, numerical model output, or derived index.
- Quality flag, source channel, and age of the last valid observation.
- Model ID/version and relevant configuration or run identifier.
- Uncertainty type and method, if uncertainty is supplied.

Missing values must remain missing. A dropped arterial-pressure channel must not become zero, silently hold a stale value without a label, or turn into a fabricated measured waveform. The display can continue to show a prediction, but its provenance and the loss of observational support must remain visible.

For imported runs, distinguish the acquisition clock from the simulation clock. A color legend must state its quantity and unit. A field imported for one case must not silently remain attached when the user switches to a different case.

## 5. Forecast and uncertainty requirements

The demo's forecast is a conditional forward scenario: its meaning depends on the assumed bleeding trajectory and other configured inputs. “What if bleeding continues?” and “What if the specified external loss stops?” are different scenarios. Neither is an individualized clinical recommendation.

Before displaying probabilistic forecasts in a later research version, the adapter should expose:

- The inference or ensemble method, data window, prior assumptions, and forecast horizon.
- Whether the interval represents parameter uncertainty, observational noise, model discrepancy, scenario variation, or a combination.
- Out-of-domain and insufficient-data conditions that suppress the estimate.
- Evidence of calibration on held-out subjects and conditions, including empirical interval coverage and width.

A published blood-volume-model credibility study evaluated structural/practical identifiability, separated calibration and validation data, quantified parameter and experimental uncertainty, propagated uncertainty, and performed validation tests. This is a relevant methodological precedent, not validation of the present software. [7]

## 6. Verification and validation plan

The following are proposed project gates, not completed clinical results.

| Gate | Evidence to collect | What passing would support |
| --- | --- | --- |
| Software contract | Invalid-unit and malformed-file rejection; stable case IDs; explicit missing values; repeatable import/export | Correct handling of the implemented data contract |
| Numerical verification | Analytical limits where available; mass balance; time-step and mesh refinement; coupling residuals | Correct numerical implementation within the tested scope |
| Physiological validation | Independent data, documented reference measurements, separate calibration subjects and conditions | Predictive performance in those populations and conditions |
| Uncertainty assessment | Interval coverage/width by horizon and subgroup; probability calibration if probabilities exist | Honest uncertainty reporting in the tested domain |
| Clinical usability | Scenario-based reviews; time to identify deterioration; source/uncertainty comprehension; error recovery | Usability for the tested tasks |
| Prospective clinical evaluation | Appropriate study governance, workflow integration, monitoring, and predefined outcomes | Evidence for a proposed clinical context of use |

FDA's 2023 guidance provides a risk-informed credibility framework for physics-based computational models used in medical-device submissions. Its relevance here is the need to define a context of use and the evidence supporting model claims. Citing the guidance is not regulatory clearance or a determination of this prototype's regulatory status. [8]

For initial technical experiments, include a stable baseline, ongoing loss, changed external-loss rate, missing ABP, sensor artifact, a parameter outside the supported range, and a failed external solver. A failure should produce a legible state and preserve the last run's provenance. It must not be presented as a successful new prediction.

## 7. Questions for clinician co-design

1. What exact decision or communication task should the first screen support, and at what point in the trauma workflow?
2. Which quantities are actually measured at that point, how often, and with what delays or artifacts?
3. Can users correctly distinguish measured data, synthetic replay, inferred states, and conditional forecasts without opening documentation?
4. Which missing-channel conditions should suppress a forecast, and which should show a degraded-confidence state?
5. Do users interpret a band as uncertainty, physiological variability, or a range of scenarios? Can they explain its intended meaning?
6. What does a displayed compensation state mean operationally? What independent reference would evaluate it?
7. Which alert frequency, persistence, acknowledgment, and escalation behavior is useful without adding unnecessary interruptions?
8. What would make an incorrect estimate dangerous or distracting? Which outputs should remain research-only until stronger evidence exists?

## References

1. **Practical Use of Regularization in Individualizing a Mathematical Model of Cardiovascular Hemodynamics Using Scarce Data.** Original research, *Frontiers in Physiology* (2020). [Full text](https://www.frontiersin.org/journals/physiology/articles/10.3389/fphys.2020.00452/full). DOI: 10.3389/fphys.2020.00452.
2. Rossaint et al. **The European guideline on management of major bleeding and coagulopathy following trauma: sixth edition.** *Critical Care* 27, 80 (2023). [Guideline](https://link.springer.com/article/10.1186/s13054-023-04327-7). DOI: 10.1186/s13054-023-04327-7. Relevant sections: Recommendations 9 and 10.
3. Mutschler et al. **A critical reappraisal of the ATLS classification of hypovolaemic shock: does it really reflect clinical reality?** Original research, *Resuscitation* (2013). [PubMed record](https://pubmed.ncbi.nlm.nih.gov/22835498/).
4. SimVascular. **Reduced-order simulation documentation.** [Official documentation](https://simvascular.github.io/documentation/rom_simulation.html). Accessed 29 December 2026.
5. SimVascular. **svMultiPhysics documentation.** [Official documentation](https://simvascular.github.io/documentation/multi_physics.html). Accessed 29 December 2026.
6. **SimVascular: An Open Source Pipeline for Cardiovascular Simulation.** Original software/methods paper. [Full text](https://pmc.ncbi.nlm.nih.gov/articles/PMC6546171/).
7. Parvinian et al. **Credibility Assessment of a Subject-Specific Mathematical Model of Blood Volume Kinetics for Prediction of Physiological Response to Hemorrhagic Shock and Fluid Resuscitation.** Original research, *Frontiers in Physiology* (2021). [Full text](https://www.frontiersin.org/journals/physiology/articles/10.3389/fphys.2021.705222/full). DOI: 10.3389/fphys.2021.705222.
8. U.S. FDA. **Assessing the Credibility of Computational Modeling and Simulation in Medical Device Submissions.** Final guidance, November 2023. [Official guidance](https://www.fda.gov/regulatory-information/search-fda-guidance-documents/assessing-credibility-computational-modeling-and-simulation-medical-device-submissions).
