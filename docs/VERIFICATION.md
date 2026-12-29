# Demo verification record

Date: 2026-12-29 (America/New_York).

This record covers software behavior in the research demo. It does not establish physiological accuracy, patient-specific identifiability, clinical performance, or regulatory suitability.

## Automated checks

`node --test tests/*.test.mjs`: **19 passed, 0 failed** (10 numerical/contract checks and 9 clinical-display data checks).

Coverage includes the no-loss equilibrium, remaining-plus-lost volume conservation, stopping loss without restoring volume, finite outputs, the teaching model's termination envelope, missing ABP intervals, null preservation, result-contract validation, metadata filtering, and invalid numerical inputs.

The nine display checks cover the report’s readable point values, missing history, nested authored intervals, the ABP-restoration fixture, CO consistency outside the reference figure, missing model outputs, no extrapolation outside supplied times, invalid import rejection, and not backdating a model-stop event into an earlier replay frame.

`python -m unittest discover -s tests -p 'test_backend.py' -v`: **7 passed, 0 failed**.

Coverage includes registry persistence, replay jobs, duplicate identifiers, immutable replay inputs, invalid units and arrays, trusted adapter selection, origin restrictions, explicit job failure, and a real job invoking the shared JavaScript teaching engine through Node.js. The HTTP tests use an in-process FastAPI test client; they do not demonstrate availability of a public backend.

## Report-layout redesign: live browser checks

The v0.2 dashboard was opened on GitHub Pages and inspected visually against the report layout. The four main panels and persistent alerts fit in one desktop viewport. The following were verified in the live interface:

- Four signal channels, three stage shares and all eight latent-state fields are visible.
- ABP loss is shown as a hatched gap.
- Restoring ABP switches to the authored recovery snapshot: pressure appears, the stage shares change and intervals narrow.
- Clicking CO opens its definition and exact value (5.664 in the restored fixture).
- Reverting to ABP loss restores the report-reference display.
- Downloading the clinical JSON template and importing that same file succeeds, with a visible provenance/time entry.
- Imported and built-in clinical snapshots save into the same history table and compare all eight quantities.
- The parameter inspector is on the right. Changing a numeric input also updates its slider and marks the plotted result stale; running updates the result.
- The numerical-result dashboard withholds RR, probability, interval and oxygen fields that the solver does not supply.
- Saving a numerical replay at 00:00 and opening that record restores 00:00.
- Editing the MAP upper axis limit changes the SVG tick labels; resetting restores automatic axes.
- Chinese and English dashboard controls were exercised.

## Earlier v0.1 numerical-workbench checks

The deployed website was opened in a browser and the following controls were exercised:

- Dashboard loading and the current-time metrics.
- Selecting the ABP-interruption scenario: MAP and ABP become unavailable in the specified gap.
- Editing the loss-rate parameter and running a new simulation: the calculated trajectory changes, and high loss can end at the model's stated envelope.
- Saving two runs and comparing both at the same simulation time.
- Opening the 0D circuit, analytic 1D wave panel, and interactive 3D vessel panel.
- Switching the 3D color mode and rotating the geometry with the keyboard.
- Opening the JSON paste dialog and rejecting an invalid result package with specific validation errors.

The desktop layout was inspected visually. Responsive CSS is included, but this verification is not a comprehensive device, browser, accessibility, performance, or clinical usability study.

## Deployment boundary

GitHub Pages serves the frontend and synthetic examples. Browser-side teaching calculations work without a server. The optional Python backend is supplied as code and tested locally; no public Python/CFD service is hosted by this repository's Pages deployment.

## Research work still required

Actual laboratory solvers require separate adapter integration and solver-level verification. True bidirectional multiscale coupling requires explicit interface conditions and conservation checks. Physiological and clinical claims require independent evidence matched to the intended use. See [NUMERICS.md](NUMERICS.md), [PLUGIN_GUIDE.md](PLUGIN_GUIDE.md), and [SCIENTIFIC_REVIEW.md](SCIENTIFIC_REVIEW.md).
