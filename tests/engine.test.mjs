import test from 'node:test';
import assert from 'node:assert/strict';
import { simulate, SCENARIOS, sampleAt, buildWaveforms } from '../src/engine.js';
import { validateModelResult, createTemplate, MAX_SAMPLES } from '../src/contracts.js';

test('no-loss reference preserves equilibrium and mass', () => {
  const r=simulate({scenarioId:'stable'});
  for(let i=0;i<r.time.length;i++) {
    assert.equal(r.signals.bloodLoss[i],0);
    assert.ok(Math.abs(r.signals.bloodVolume[i]-5000)<1e-7);
    assert.ok(Math.abs(r.signals.map[i]-92)<1e-7);
    assert.ok(Math.abs(r.signals.cardiacOutput[i]-5.04)<1e-7);
  }
  assert.equal(r.diagnostics.status,'completed');
});

test('prescribed hemorrhage conserves remaining plus lost volume', () => {
  const r=simulate({scenarioId:'hemorrhage',bleedRateMlMin:60});
  for(let i=0;i<r.time.length;i++) {
    assert.ok(Math.abs(r.signals.bloodVolume[i]+r.signals.bloodLoss[i]-5000)<1e-6);
    const expected=Math.max(0,r.time[i]/60-2)*60;
    assert.ok(Math.abs(r.signals.bloodLoss[i]-expected)<1e-6);
  }
  const end=sampleAt(r,r.time.at(-1));
  assert.ok(end.heartRate>72);
  assert.ok(end.cardiacOutput<5.04);
  assert.ok(end.map<92);
  assert.ok(r.diagnostics.maxMassBalanceErrorMl<1e-6);
});

test('source-control event stops loss without restoring volume', () => {
  const r=simulate({scenarioId:'source-control'});
  assert.ok(Math.abs(sampleAt(r,720).bloodLoss-700)<1e-6);
  assert.ok(Math.abs(sampleAt(r,1800).bloodLoss-700)<1e-6);
  assert.ok(Math.abs(sampleAt(r,1800).bloodVolume-4300)<1e-6);
});

test('all scenario outputs are finite and satisfy import contract', () => {
  for(const scenario of SCENARIOS) {
    const r=simulate({scenarioId:scenario.id});
    for(const values of Object.values(r.signals)) for(const value of values) assert.ok(Number.isFinite(value));
    const validation=validateModelResult(r);
    assert.equal(validation.valid,true,JSON.stringify(validation.errors));
  }
});

test('sustained high loss terminates outside the toy envelope', () => {
  const r=simulate({bleedRateMlMin:150,durationMinutes:60});
  assert.equal(r.diagnostics.status,'out-of-envelope');
  assert.ok(r.time.at(-1)<3600);
  assert.ok(r.signals.bloodLoss.at(-1)<=2250+1e-6);
  assert.ok(r.diagnostics.stopReason.length>20);
});

test('ABP dropout remains a visible gap rather than interpolation', () => {
  const r=simulate({scenarioId:'dropout'});
  assert.equal(sampleAt(r,540).abpMissing,true);
  const during=buildWaveforms(r,540);
  assert.ok(during.abp.every(value=>value===null));
  assert.ok(during.distalAbp.every(value=>value===null));
  assert.ok(during.ecg.some(value=>typeof value==='number'));
  const before=buildWaveforms(r,470);
  assert.ok(before.abp.every(value=>Number.isFinite(value)));
});

test('null imported sample is never bridged', () => {
  const r=createTemplate();r.signals.map[1]=null;
  assert.equal(sampleAt(r,30).map,null);
  assert.equal(sampleAt(r,90).map,null);
});

test('template is valid; wrong units, bad ordering, NaN, HTML and unknown fields are rejected', () => {
  assert.equal(validateModelResult(createTemplate()).valid,true);
  const badUnit=createTemplate();badUnit.units.pressure='Pa';
  assert.equal(validateModelResult(badUnit).valid,false);
  const badTime=createTemplate();badTime.time[2]=60;
  assert.equal(validateModelResult(badTime).valid,false);
  const badNumber=createTemplate();badNumber.signals.map[1]=NaN;
  assert.equal(validateModelResult(badNumber).valid,false);
  const badLength=createTemplate();badLength.signals.map.pop();
  assert.equal(validateModelResult(badLength).valid,false);
  const badText=createTemplate();badText.name='<script>alert(1)</script>';
  assert.equal(validateModelResult(badText).valid,false);
  const badPressure=createTemplate();badPressure.signals.systolicPressure[0]=30;
  assert.equal(validateModelResult(badPressure).valid,false);
  const badSignal=createTemplate();badSignal.signals.mystery=[1,2,3];
  assert.equal(validateModelResult(badSignal).valid,false);
  const huge=createTemplate();huge.time=Array.from({length:MAX_SAMPLES+1},(_,i)=>i);
  assert.equal(validateModelResult(huge).valid,false);
});

test('unrecognized metadata is not transported by the import boundary', () => {
  const input=createTemplate();input.execute='alert(1)';input.provenance.untrusted='ignored';
  const result=validateModelResult(input);
  assert.equal(result.valid,true);
  assert.equal(result.data.execute,undefined);
  assert.equal(result.data.provenance.untrusted,undefined);
});

test('invalid numerical inputs fail explicitly', () => {
  assert.throws(()=>simulate({heartRateBaseline:Infinity}),/heartRateBaseline/);
  assert.throws(()=>simulate({scenarioId:'unknown'}),/Unknown scenario/);
  assert.throws(()=>simulate({bleedRateMlMin:-1}),/bleedRateMlMin/);
});
