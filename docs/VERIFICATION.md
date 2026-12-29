# Demo verification record

Date: 2026-12-29 (America/New_York).

This record covers software behavior in the research demo. It does not establish physiological accuracy, patient-specific identifiability, clinical performance, or regulatory suitability.

## Automated checks

`node --test tests/engine.test.mjs`: **10 passed, 0 failed**.

Coverage includes the no-loss equilibrium, remaining-plus-lost volume conservation, stopping loss without restoring volume, finite outputs, the teaching model's termination envelope, missing ABP intervals, null preservation, result-contract validation, metadata filtering, and invalid numerical inputs.

`python -m unittest discover -s tests -p 'test_backend.py' -v`: **7 passed, 0 failed**.

Coverage includes registry persistence, replay jobs, duplicate identifiers, immutable replay inputs, invalid units and arrays, trusted adapter selection, origin restrictions, explicit job failure, and a real job invoking the shared JavaScript teaching engine through Node.js. The HTTP tests use an in-process FastAPI test client; they do not demonstrate availability of a public backend.

## Live GitHub Pages checks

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
