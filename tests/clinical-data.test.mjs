import test from 'node:test';
import assert from 'node:assert/strict';
import {createReportFixture,CLINICAL_FIXTURES,adaptModelResult,validateDashboardPayload} from '../src/clinical-data.js';
import {simulate} from '../src/engine.js';

test('default fixture preserves the readable Figure 1 values',()=>{
  const d=createReportFixture(),s=Object.fromEntries(d.signals.map(row=>[row.id,row]));
  assert.equal(s.hr.value,118);assert.equal(s.spo2.value,95);assert.equal(s.rr.value,24);
  assert.equal(s.abp.value,null);assert.equal(s.abp.status,'missing');assert.ok(s.abp.waveform.every(v=>v===null));
  assert.deepEqual(d.stage.probabilities.map(p=>p.value),[.34,.46,.20]);
  assert.equal(d.stage.label,'MONITORING');assert.equal(d.stage.withheld,true);assert.equal(d.stage.atls,'II–III');
  assert.deepEqual(d.latents.map(row=>row.estimate),[30,48,5.4,.35,1650,.62,700,21]);
  assert.deepEqual(d.latents[0].interval90,[16,44]);
  assert.deepEqual(d.alerts.map(row=>row.time),['14:02:31','14:02:40']);
  assert.equal(d.provenance.calibrated,false);assert.match(d.provenance.notes,/5\.664/);
});

test('report trajectory preserves missing history and nested illustrative bands',()=>{
  const t=createReportFixture().trajectory;
  assert.equal(t.timeMinutes[0],-10);assert.equal(t.timeMinutes.at(-1),20);
  for(let i=0;i<t.timeMinutes.length;i++){
    const minute=t.timeMinutes[i];if(minute>=-2.5)assert.equal(t.history[i],null);
    if(minute>=0){assert.ok(t.lower90[i]<=t.lower50[i]);assert.ok(t.lower50[i]<=t.median[i]);assert.ok(t.median[i]<=t.upper50[i]);assert.ok(t.upper50[i]<=t.upper90[i]);}
    else assert.equal(t.median[i],null);
  }
  assert.equal(t.bandsWidened,true);assert.equal(t.calibrated,false);assert.equal(t.crossesReference,true);
});

test('signal restoration uses a matched authored snapshot with narrower intervals and active recovery alerts',()=>{
  const lost=createReportFixture(),d=createReportFixture('signal-restored'),s=Object.fromEntries(d.signals.map(row=>[row.id,row]));
  assert.equal(s.hr.value,118);assert.equal(s.spo2.value,95);assert.equal(s.rr.value,24);
  assert.equal(s.abp.status,'available');assert.equal(s.abp.value,82);assert.equal(s.abp.systolic,106);assert.equal(s.abp.diastolic,70);
  assert.ok(s.abp.waveform.every(Number.isFinite));
  assert.deepEqual(d.latents.map(row=>row.estimate),[30,48,5.664,.35,1650,.62,700,21]);
  assert.deepEqual(d.stage.probabilities.map(p=>p.value),[.34,.56,.10]);assert.equal(d.stage.withheld,false);assert.equal(d.stage.label,'DECOMPENSATING');
  for(let i=0;i<d.latents.length;i++)assert.ok(d.latents[i].interval90[1]-d.latents[i].interval90[0]<lost.latents[i].interval90[1]-lost.latents[i].interval90[0]);
  assert.deepEqual(d.trajectory.missingRangesMinutes,[]);assert.equal(d.trajectory.bandsWidened,false);
  for(let i=0;i<d.trajectory.timeMinutes.length;i++)if(d.trajectory.timeMinutes[i]<=0)assert.ok(Number.isFinite(d.trajectory.history[i]));
  assert.deepEqual(d.alerts.slice(0,2).map(a=>[a.id,a.time,a.status]),[['abp-restored','14:03:05','active'],['display-updated','14:03:06','active']]);
  assert.ok(d.alerts.slice(2).every(a=>a.status==='historical'));assert.equal(d.clock,'14:03:06');assert.equal(d.timestamp,d.clock);
  assert.match(d.provenance.notes,/not a real measurement/);assert.equal(validateDashboardPayload(d).valid,true);
});

test('all selectable fixtures validate and alternative CO is internally consistent',()=>{
  for(const item of CLINICAL_FIXTURES){
    const d=createReportFixture(item.id),validation=validateDashboardPayload(d);
    assert.equal(validation.valid,true,validation.errors.join('; '));
    if(item.id!=='report-dropout'){
      const hr=d.signals.find(s=>s.id==='hr').value,sv=d.latents.find(s=>s.id==='strokeVolume').estimate,co=d.latents.find(s=>s.id==='cardiacOutput').estimate;
      assert.ok(Math.abs(hr*sv/1000-co)<1e-10);
    }
  }
  const a=createReportFixture(),b=createReportFixture();a.latents[0].interval90[0]=0;assert.equal(b.latents[0].interval90[0],16);
});

test('actual model adapter withholds unsupported posterior and oxygen claims',()=>{
  const d=adaptModelResult(simulate({scenarioId:'dropout'}),540),s=Object.fromEntries(d.signals.map(row=>[row.id,row]));
  assert.equal(d.stage.probabilities,null);assert.equal(d.stage.atls,null);assert.equal(d.stage.withheld,true);
  assert.ok(d.latents.every(row=>row.interval90===null));
  for(const id of ['reserve','perfusionIndex','oxygenDelivery','oxygenDebt'])assert.equal(d.latents.find(row=>row.id===id).estimate,null);
  assert.equal(s.abp.value,null);assert.ok(s.abp.waveform.every(v=>v===null));
  assert.equal(s.rr.value,null);assert.ok(s.rr.waveform.every(v=>v===null));
  assert.ok(d.trajectory.lower90.every(v=>v===null));
  const check=validateDashboardPayload(d);assert.equal(check.valid,true,check.errors.join('; '));
});

test('adapter never extrapolates outside supplied model result time range',()=>{
  const d=adaptModelResult(simulate({scenarioId:'stable',durationMinutes:5}),240);
  for(let i=0;i<d.trajectory.timeMinutes.length;i++)if(d.trajectory.timeMinutes[i]>1)assert.equal(d.trajectory.median[i],null);
});

test('standalone import rejects bad probabilities, filled gaps and invalid intervals',()=>{
  const a=createReportFixture();a.stage.probabilities[0].value=.9;assert.equal(validateDashboardPayload(a).valid,false);
  const b=createReportFixture();b.signals[1].waveform[0]=85;assert.equal(validateDashboardPayload(b).valid,false);
  const c=createReportFixture();c.trajectory.upper90.pop();assert.equal(validateDashboardPayload(c).valid,false);
  const d=createReportFixture();d.trajectory.lower90[25]=200;assert.equal(validateDashboardPayload(d).valid,false);
  const e=createReportFixture();e.latents[1].interval90=[60,70];assert.equal(validateDashboardPayload(e).valid,false);
  const f=createReportFixture();f.signals[1].unit='Pa';assert.equal(validateDashboardPayload(f).valid,false);
});

test('standalone import blocks non-JSON, unsafe metadata and missing-stage false confidence',()=>{
  const a=createReportFixture();a.provenance.notes='<script>alert(1)</script>';assert.equal(validateDashboardPayload(a).valid,false);
  const b=createReportFixture();b.hook=()=>null;assert.equal(validateDashboardPayload(b).valid,false);
  const c=createReportFixture();c.stage.probabilities=null;c.stage.withheld=false;assert.equal(validateDashboardPayload(c).valid,false);
  const d=validateDashboardPayload(createReportFixture());assert.equal(d.data.provenance.importVerification,'structure-only');assert.equal(d.data.provenance.calibrationVerified,false);
});


test('a completed-run stop event is not backdated into earlier replay frames',()=>{
  const result=simulate({bleedRateMlMin:80,durationMinutes:30});
  assert.ok(result.diagnostics.stopReason);
  const early=adaptModelResult(result,0);
  const final=adaptModelResult(result,result.time.at(-1));
  assert.equal(early.alerts.some(a=>a.id==='model-envelope'),false);
  assert.equal(final.alerts.some(a=>a.id==='model-envelope'),true);
});
