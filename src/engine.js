/**
 * HemoTwin educational forward model. All observations are synthetic.
 * This is NOT the Dong laboratory solver and is not a hemorrhage estimator.
 * Unit system: s, mL, mmHg; cardiac output is exported in L/min.
 */
export const ENGINE_VERSION = '0.1.0';

export const DEFAULT_PARAMETERS = Object.freeze({
  scenarioId: 'hemorrhage',
  durationMinutes: 30,
  heartRateBaseline: 72,
  initialBloodVolumeMl: 5000,
  bleedRateMlMin: 60,
  bleedStartMinute: 2,
  resistanceFactor: 1,
  complianceFactor: 1,
  sourceControlMinute: null,
});

export const SCENARIOS = Object.freeze([
  { id: 'stable', name: 'Stable reference', summary: 'A no-loss baseline for checking model behavior.',
    parameters: { bleedRateMlMin: 0, bleedStartMinute: 0, sourceControlMinute: null } },
  { id: 'hemorrhage', name: 'Progressive hemorrhage', summary: 'Prescribed loss starts at 2 min; compensatory responses are illustrative.',
    parameters: { bleedRateMlMin: 60, bleedStartMinute: 2, sourceControlMinute: null } },
  { id: 'dropout', name: 'Signal interruption', summary: 'Progressive loss with missing ABP at 8–9.5 and 13–13.5 min.',
    parameters: { bleedRateMlMin: 45, bleedStartMinute: 1, sourceControlMinute: null } },
  { id: 'source-control', name: 'Loss stops at 12 min', summary: 'The prescribed bleeding input stops; lost volume is not restored.',
    parameters: { bleedRateMlMin: 70, bleedStartMinute: 2, sourceControlMinute: 12 } },
]);

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const isFiniteNumber = value => typeof value === 'number' && Number.isFinite(value);

function normalizeParameters(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('Parameters must be an object.');
  const scenarioId = input.scenarioId ?? DEFAULT_PARAMETERS.scenarioId;
  const scenario = SCENARIOS.find(item => item.id === scenarioId);
  if (!scenario) throw new RangeError(`Unknown scenario: ${String(scenarioId).slice(0,60)}`);
  const p = { ...DEFAULT_PARAMETERS, ...scenario.parameters, ...input, scenarioId };
  const ranges = {
    durationMinutes: [1, 60], heartRateBaseline: [45, 140], initialBloodVolumeMl: [2000, 8000],
    bleedRateMlMin: [0, 150], bleedStartMinute: [0, 60], resistanceFactor: [0.5, 2], complianceFactor: [0.5, 2],
  };
  for (const [key, [lo, hi]] of Object.entries(ranges)) {
    if (!isFiniteNumber(p[key]) || p[key] < lo || p[key] > hi) throw new RangeError(`${key} must be a finite number between ${lo} and ${hi}.`);
  }
  if (p.sourceControlMinute !== null && (!isFiniteNumber(p.sourceControlMinute) || p.sourceControlMinute < 0 || p.sourceControlMinute > 60)) {
    throw new RangeError('sourceControlMinute must be null or a finite number from 0 to 60.');
  }
  return { p, scenario };
}

function constants(p) {
  const volumeScale = p.initialBloodVolumeMl / 5000;
  const ca = 1.5 * p.complianceFactor * volumeScale;
  const cv = 200 * p.complianceFactor * volumeScale;
  const pa0 = 92, pv0 = 8;
  const vaUnstressed = 0.12 * p.initialBloodVolumeMl;
  const va = vaUnstressed + ca * pa0;
  const vv = p.initialBloodVolumeMl - va;
  const vvUnstressed = vv - cv * pv0;
  const sv0 = 70 * Math.pow(p.initialBloodVolumeMl / 5000, 0.75);
  const q0 = p.heartRateBaseline * sv0 / 60;
  const r0 = (pa0 - pv0) / q0;
  return { ca, cv, pa0, pv0, va, vv, vaUnstressed, vvUnstressed, sv0, q0, r0 };
}

function physiology(state, p, c) {
  const [va, vv, lost] = state;
  const lossFraction = Math.max(0, lost / p.initialBloodVolumeMl);
  // The feedback rules below are transparent teaching assumptions, not fitted reflex laws.
  const compensation = clamp(lossFraction / 0.25, 0, 1);
  const venousReserve = 0.084 * p.initialBloodVolumeMl * compensation;
  const map = Math.max(0, (va - c.vaUnstressed) / c.ca);
  const venousPressure = Math.max(0, (vv - c.vvUnstressed + venousReserve) / c.cv);
  const heartRate = Math.min(180, p.heartRateBaseline * (1 + 0.7 * compensation));
  const afterloadFactor = 1 / (1 + 0.25 * Math.max(0, map - c.pa0) / c.pa0);
  const strokeVolume = c.sv0 * clamp(Math.pow(venousPressure / c.pv0, 1.1), 0, 1.4) * afterloadFactor;
  const pumpFlow = heartRate * strokeVolume / 60;
  const resistance = c.r0 * p.resistanceFactor * (1 + 0.6 * compensation);
  const peripheralFlow = Math.max(0, (map - venousPressure) / resistance);
  const pulsePressure = Math.max(0, strokeVolume / (c.ca * 1.12));
  return {
    heartRate, map, systolicPressure: map + 2 * pulsePressure / 3,
    diastolicPressure: Math.max(0, map - pulsePressure / 3),
    cardiacOutput: pumpFlow * 0.06,
    bloodVolume: va + vv, bloodLoss: lost,
    // Arterial oxygen saturation is not oxygen delivery or oxygen debt.
    spo2: 98 - Math.min(0.5, lossFraction),
    venousPressure, strokeVolume, arterialVolume: va, venousVolume: vv,
    systemicResistance: resistance, compensationIndex: compensation,
    pumpFlow, peripheralFlow,
  };
}

function derivative(state, bleed, p, c) {
  const f = physiology(state, p, c);
  return [f.pumpFlow - f.peripheralFlow, f.peripheralFlow - f.pumpFlow - bleed, bleed];
}

function rk4(state, dt, bleed, p, c) {
  const plus = (a, b, factor) => a.map((v, i) => v + factor * b[i]);
  const k1 = derivative(state, bleed, p, c);
  const k2 = derivative(plus(state, k1, dt / 2), bleed, p, c);
  const k3 = derivative(plus(state, k2, dt / 2), bleed, p, c);
  const k4 = derivative(plus(state, k3, dt), bleed, p, c);
  return state.map((value, i) => value + dt * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]) / 6);
}

/** Deterministic forward simulation; no browser globals or external dependencies. */
export function simulate(parameters = {}) {
  const { p, scenario } = normalizeParameters(parameters);
  const c = constants(p);
  const duration = p.durationMinutes * 60;
  const bleedStart = p.bleedStartMinute * 60;
  const bleedEnd = p.sourceControlMinute == null ? duration : p.sourceControlMinute * 60;
  const maxLoss = 0.45 * p.initialBloodVolumeMl;
  const times = [], signals = {};
  const signalNames = ['heartRate','systolicPressure','diastolicPressure','map','cardiacOutput','bloodVolume','bloodLoss','spo2',
    'venousPressure','strokeVolume','arterialVolume','venousVolume','systemicResistance','compensationIndex'];
  for (const key of signalNames) signals[key] = [];
  let t = 0, state = [c.va, c.vv, 0], steps = 0, maxMassBalanceErrorMl = 0, stopReason = null;
  const record = () => {
    const f = physiology(state, p, c);
    times.push(Number(t.toFixed(8)));
    for (const key of signalNames) signals[key].push(f[key]);
    maxMassBalanceErrorMl = Math.max(maxMassBalanceErrorMl, Math.abs(f.bloodVolume + f.bloodLoss - p.initialBloodVolumeMl));
  };
  record();
  let nextOutput = 2;
  while (t < duration - 1e-8) {
    const bleed = t >= bleedStart - 1e-9 && t < bleedEnd - 1e-9 ? p.bleedRateMlMin / 60 : 0;
    let dt = Math.min(0.25, duration - t, nextOutput - t);
    // Align steps to the exact prescribed event time and envelope boundary.
    for (const eventTime of [bleedStart, bleedEnd]) if (eventTime > t + 1e-9) dt = Math.min(dt, eventTime - t);
    if (bleed > 0) dt = Math.min(dt, (maxLoss - state[2]) / bleed);
    if (dt < 1e-9) {
      stopReason = 'Toy-model envelope reached: prescribed loss is 45% of initial volume. No extrapolation is provided.';
      break;
    }
    state = rk4(state, dt, bleed, p, c);
    t += dt; steps++;
    if (state.some(value => !Number.isFinite(value))) throw new Error('Numerical integration failed; try parameters within the documented envelope.');
    if (t >= nextOutput - 1e-8 || t >= duration - 1e-8 || state[2] >= maxLoss - 1e-8) {
      record();
      nextOutput += 2;
    }
    if (state[2] >= maxLoss - 1e-8) {
      stopReason = 'Toy-model envelope reached: prescribed loss is 45% of initial volume. No extrapolation is provided.';
      break;
    }
    const current = physiology(state,p,c);
    if (current.cardiacOutput < 0.5 || current.map < 15) {
      stopReason = 'Toy-model operating envelope reached (low forward flow). This numerical stopping rule is not a clinical threshold.';
      break;
    }
  }
  if (times[times.length - 1] < t - 1e-8) record();
  const missing = p.scenarioId === 'dropout' ? [[480,570],[780,810]].filter(([start]) => start <= t).map(([a,b]) => [a,Math.min(b,t)]) : [];
  return {
    schemaVersion: '1.0', id: `demo-${p.scenarioId}`, name: scenario.name,
    kind: 'coupled', source: 'synthetic',
    description: 'Educational forward circulation model with analytic wave-transport and procedural geometry illustrations. Blood loss is a prescribed scenario input.',
    units: { time:'s', pressure:'mmHg', flow:'mL/s', volume:'mL', cardiacOutput:'L/min', heartRate:'bpm', saturation:'%' },
    provenance: { solver:'HemoTwin two-compartment teaching model', version:ENGINE_VERSION, validation:'demo-only',
      notes:'Not the Dong laboratory solver. No patient inference, full 1D PDE, 3D CFD, or calibrated uncertainty. HR, saturation, ECG, and PPG are synthetic. Oxygen debt is not estimated.' },
    parameters: p, time:times, signals,
    quality: { abpMissingRanges:missing },
    diagnostics: { integration:'RK4, dt ≤ 0.25 s; event-aligned', maxMassBalanceErrorMl, steps,
      status:stopReason ? 'out-of-envelope' : 'completed', stopReason, simulatedDurationSeconds:t,
      coupling:'One-way illustrative data transfer; not iterative bidirectional 0D/1D/3D coupling.' },
  };
}

function bracket(time, target) {
  if (target <= time[0]) return [0,0,0];
  const n = time.length;
  if (target >= time[n-1]) return [n-1,n-1,0];
  let lo = 0, hi = n-1;
  while (hi-lo > 1) { const mid = (lo+hi) >>> 1; if (time[mid] <= target) lo = mid; else hi = mid; }
  return [lo,hi,(target-time[lo])/(time[hi]-time[lo])];
}

export function isAbpMissing(result, timeSeconds) {
  return (result.quality?.abpMissingRanges ?? []).some(([a,b]) => timeSeconds >= a && timeSeconds <= b);
}

/** Interpolation never fills a null interval. Missing sensor status is returned explicitly. */
export function sampleAt(result, timeSeconds) {
  if (!result || !Array.isArray(result.time) || result.time.length === 0) throw new TypeError('A non-empty model result is required.');
  const target = clamp(Number.isFinite(timeSeconds) ? timeSeconds : 0, result.time[0], result.time.at(-1));
  const [a,b,w] = bracket(result.time,target);
  const sample = { time:target };
  for (const [name, values] of Object.entries(result.signals)) {
    const av = values[a], bv = values[b];
    sample[name] = isFiniteNumber(av) && isFiniteNumber(bv) ? av + w * (bv-av) : null;
  }
  sample.abpMissing = isAbpMissing(result,target) || sample.map == null;
  sample.lossFraction = isFiniteNumber(sample.bloodLoss) && result.parameters?.initialBloodVolumeMl > 0 ? sample.bloodLoss/result.parameters.initialBloodVolumeMl : null;
  return sample;
}

function gaussian(x, center, width) { return Math.exp(-0.5 * ((x-center)/width)**2); }
function arterialPulse(phase) {
  // A normalized pulse shape with a dicrotic feature; not a solved pressure waveform.
  const main = phase < 0.12 ? Math.sin(phase / 0.12 * Math.PI / 2) : Math.exp(-(phase-0.12)/0.21);
  return clamp(main - 0.09*gaussian(phase,0.36,0.014) + 0.065*gaussian(phase,0.40,0.028),0,1);
}
function syntheticPressure(sample, phase) {
  if (!isFiniteNumber(sample.systolicPressure) || !isFiniteNumber(sample.diastolicPressure)) return null;
  return sample.diastolicPressure + (sample.systolicPressure-sample.diastolicPressure)*arterialPulse(phase);
}

/**
 * Six-second monitor strip: all waveforms are constructed illustrations.
 * Analytic distal pressure = delayed, attenuated proximal pulse, not a 1D PDE solution.
 * Pre-simulation and missing-sensor intervals remain null.
 */
export function buildWaveforms(result, timeSeconds, durationSeconds=6) {
  const span = clamp(isFiniteNumber(durationSeconds) ? durationSeconds : 6,1,20);
  const end = clamp(Number.isFinite(timeSeconds) ? timeSeconds : 0,result.time[0],result.time.at(-1));
  const start = end-span, fs = 120, n = Math.round(span*fs)+1;
  const out = { time:[],ecg:[],abp:[],ppg:[],distalAbp:[],
    provenance:'Illustrative waveform reconstruction from model summary values, not measured ECG/ABP/PPG or a 1D PDE solution.',
    waveSpeedMPerS:5.5, distanceM:0.9, attenuation:0.82 };
  const transit = out.distanceM/out.waveSpeedMPerS;
  let phase = ((start*(sampleAt(result,Math.max(start,0)).heartRate ?? 72)/60)%1+1)%1;
  for (let i=0;i<n;i++) {
    const t = start+i/fs;
    out.time.push(t);
    if (t < result.time[0]-1e-8) { out.ecg.push(null);out.abp.push(null);out.ppg.push(null);out.distalAbp.push(null);continue; }
    const sample = sampleAt(result,t);
    const hr = sample.heartRate;
    if (!isFiniteNumber(hr) || hr <= 0) { out.ecg.push(null);out.abp.push(null);out.ppg.push(null);out.distalAbp.push(null);continue; }
    phase = (phase+hr/(60*fs))%1;
    const ecg = 0.14*gaussian(phase,0.14,0.025)-0.20*gaussian(phase,0.285,0.010)+1.1*gaussian(phase,0.31,0.009)-0.27*gaussian(phase,0.335,0.012)+0.28*gaussian(phase,0.58,0.06);
    const pressurePhase = (phase+0.72)%1;
    out.ecg.push(ecg);
    out.abp.push(sample.abpMissing ? null : syntheticPressure(sample,pressurePhase));
    out.ppg.push(isFiniteNumber(sample.spo2) ? (0.75*gaussian(pressurePhase,0.21,0.09)+0.2*gaussian(pressurePhase,0.48,0.1))*clamp((sample.strokeVolume ?? 70)/70,0.05,1.5) : null);
    const delayed = sampleAt(result,t-transit);
    const delayedPhase = ((pressurePhase-transit*hr/60)%1+1)%1;
    const distal = syntheticPressure(delayed,delayedPhase);
    out.distalAbp.push(sample.abpMissing || delayed.abpMissing || distal == null || t-transit < result.time[0] ? null : delayed.map + out.attenuation*(distal-delayed.map));
  }
  return out;
}

/** Transparent display helpers; these are not clinical diagnostic stages. */
export function deriveIndicators(sample) {
  const fraction = sample.lossFraction;
  return {
    shockIndex:isFiniteNumber(sample.heartRate) && sample.systolicPressure > 0 ? sample.heartRate/sample.systolicPressure : null,
    pulsePressure:isFiniteNumber(sample.systolicPressure) && isFiniteNumber(sample.diastolicPressure) ? sample.systolicPressure-sample.diastolicPressure : null,
    volumeRemainingPercent:isFiniteNumber(fraction) ? 100*(1-fraction) : null,
    oxygenDebt:null,
    label:'Forward-model display values; no inferred hemorrhage class or calibrated probability.',
  };
}
