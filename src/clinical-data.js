/**
 * Figure 1 dashboard data. The report calls all its figure values illustrative.
 * Default readable values are preserved; all other CI endpoints, waveform samples
 * and trajectory samples are DESIGNER-AUTHORED layout fixtures, not posteriors.
 *
 * Standalone JSON schema clinical-1.0: {id,title,source,method,provenance,clock,
 * signals:[{id,label,unit,value,status,waveform,range,color}],
 * stage:{label,probabilities:[{id,label,value}]|null,withheld,reason,atls,
 * bloodLossPercent,interval90},latents:[{id,label,unit,estimate,interval90,
 * domain,tone,identifiability}],trajectory:{timeMinutes,history,median,lower50,
 * upper50,lower90,upper90,missingRangesMinutes,reference,referenceLabel,bandKind},
 * alerts:[{time,level,category,message}]}.
 * Stage shares use [0,1]. Trajectory time is minutes relative to now; null means
 * unavailable and must never be bridged. Waveforms are arrays of numbers/nulls.
 */
import {sampleAt,buildWaveforms,isAbpMissing} from './engine.js';
export const DASHBOARD_SCHEMA_VERSION='clinical-1.0';
export const CLINICAL_FIXTURES=Object.freeze([
  {id:'report-dropout',name:'Report Figure 1',description:'The report’s illustrative ABP-loss dashboard.'},
  {id:'signal-restored',name:'ABP signal restored',description:'Authored recovery snapshot with the report-like physiological values.'},
  {id:'stable',name:'Stable observation',description:'Designer-authored reference scenario.'},
  {id:'progression',name:'Progressing scenario',description:'Designer-authored worsening trend.'},
  {id:'source-control',name:'Loss stopped scenario',description:'Designer-authored changed-input scenario.'},
]);
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const numericOrNull=v=>v===null||finite(v);
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const copy=v=>JSON.parse(JSON.stringify(v));
const STAGES=[{id:'compensated',label:'Compensated'},{id:'decompensating',label:'Decompensating'},{id:'shock',label:'Shock'}];
const DEFINITIONS=[
  {id:'bloodLoss',label:'Blood volume loss',unit:'%',domain:[0,55],tone:'danger'},
  {id:'strokeVolume',label:'Stroke volume',unit:'mL',domain:[0,100],tone:'amber'},
  {id:'cardiacOutput',label:'Cardiac output',unit:'L/min',domain:[0,10],tone:'amber'},
  {id:'reserve',label:'Compensatory reserve',unit:'',domain:[0,1],tone:'amber'},
  {id:'svr',label:'SVR',unit:'dyn·s/cm⁵',domain:[600,2600],tone:'amber'},
  {id:'perfusionIndex',label:'Tissue perfusion index',unit:'',domain:[0,1],tone:'amber'},
  {id:'oxygenDelivery',label:'O₂ delivery',unit:'mL/min',domain:[0,1400],tone:'amber'},
  {id:'oxygenDebt',label:'O₂ debt',unit:'mL/kg',domain:[0,80],tone:'neutral'},
];
// Only the default loss interval [16,44] is readable numerically in Figure 1.
// Every other endpoint is an authored placeholder, not a source measurement.
const CONFIGS={
  'report-dropout':{title:'Simulated signal-dropout scenario',hr:118,spo2:95,rr:24,sbp:106,dbp:70,map:82,missing:true,
    probabilities:[.34,.46,.20],atls:'II–III',values:[30,48,5.4,.35,1650,.62,700,21],
    intervals:[[16,44],[30,66],[3.6,7.2],[.12,.60],[1150,2150],[.31,.84],[450,950],[1,60]]},
  'signal-restored':{title:'Illustrative ABP signal-restored scenario',hr:118,spo2:95,rr:24,sbp:106,dbp:70,map:82,missing:false,
    probabilities:[.34,.56,.10],atls:'II–III',values:[30,48,5.664,.35,1650,.62,700,21],
    intervals:[[23,37],[39,57],[4.8,6.6],[.22,.48],[1400,1900],[.48,.76],[590,810],[5,47]]},
  stable:{title:'Stable observation scenario',hr:78,spo2:98,rr:16,sbp:122,dbp:77,map:92,missing:false,
    probabilities:[.86,.11,.03],atls:'I',values:[5,70,5.46,.80,1150,.90,1000,4],
    intervals:[[1,10],[60,80],[4.6,6.3],[.63,.94],[950,1350],[.74,.98],[800,1200],[0,20]]},
  progression:{title:'Progressing scenario',hr:124,spo2:96,rr:28,sbp:98,dbp:62,map:74,missing:false,
    probabilities:[.16,.65,.19],atls:'II–III',values:[28,43,5.332,.29,1730,.54,660,24],
    intervals:[[18,38],[28,58],[3.4,6.9],[.10,.48],[1260,2200],[.30,.76],[430,890],[2,65]]},
  'source-control':{title:'Scenario input stopped',hr:105,spo2:97,rr:22,sbp:110,dbp:68,map:82,missing:false,
    probabilities:[.57,.35,.08],atls:'II–III',values:[25,52,5.46,.50,1480,.73,820,16],
    intervals:[[15,37],[38,66],[4.0,6.9],[.28,.72],[1080,1880],[.49,.91],[580,1060],[0,52]]},
};
function stageFrom(prob,missing){
  if(!Array.isArray(prob)||prob.length!==3||!prob.every(finite))return {label:'MONITORING',probabilities:null,withheld:true,reason:'No stage-probability model supplied.'};
  const peak=Math.max(...prob),withheld=peak<=.5;
  return {label:withheld?'MONITORING':STAGES[prob.indexOf(peak)].label.toUpperCase(),
    probabilities:STAGES.map((s,i)=>({...s,value:prob[i]})),withheld,
    reason:withheld?(missing?'Stage withheld: no stage above 50% after arterial pressure loss.':'Stage withheld: no stage above the illustrative 50% display rule.'):'Designer-authored display; not a calibrated clinical classification.',
    rule:'Illustrative display rule: withhold a hard label when every supplied share is ≤ 0.50.'};
}
function gaussian(x,c,w){return Math.exp(-.5*((x-c)/w)**2);}
function fixtureWaves(c){
  const ecg=[],abp=[],ppg=[],rr=[];
  for(let i=0;i<720;i++){
    const t=i/120,p=(t*c.hr/60)%1;
    ecg.push(.12*gaussian(p,.14,.026)-.18*gaussian(p,.285,.012)+1.08*gaussian(p,.31,.009)-.27*gaussian(p,.337,.014)+.23*gaussian(p,.58,.065));
    const q=(p+.72)%1,shape=q<.12?Math.sin(q/.12*Math.PI/2):Math.exp(-(q-.12)/.21);
    abp.push(c.missing?null:c.dbp+(c.sbp-c.dbp)*shape);
    ppg.push(.76*gaussian(q,.22,.09)+.2*gaussian(q,.48,.11));
    rr.push(.7*Math.sin(2*Math.PI*t*c.rr/60-.6)+.06*Math.sin(4*Math.PI*t*c.rr/60));
  }
  return {ecg,abp,ppg,rr};
}
function signalRows(c,w){
  return [
    {id:'hr',label:'HR',unit:'bpm',value:c.hr,displayValue:String(c.hr),status:'available',waveform:w.ecg,range:[-.35,1.15],color:'#39e16c'},
    {id:'abp',label:'ABP',unit:'mmHg',value:c.missing?null:c.map,displayValue:c.missing?'--':`${c.sbp}/${c.dbp}`,systolic:c.missing?null:c.sbp,diastolic:c.missing?null:c.dbp,status:c.missing?'missing':'available',waveform:w.abp,range:[40,145],color:'#ff5252'},
    {id:'spo2',label:'SpO₂',unit:'%',value:c.spo2,displayValue:String(c.spo2),status:'available',waveform:w.ppg,range:[-.05,1],color:'#19d7e7'},
    {id:'rr',label:'RR',unit:'/min',value:c.rr,displayValue:String(c.rr),status:'available',waveform:w.rr,range:[-.9,.9],color:'#f4cd30'},
  ].map(row=>({...row,source:'designer-authored waveform',role:'simulated-input-slot'}));
}
function fixtureTrajectory(id,c){
  const s={timeMinutes:[],history:[],median:[],lower50:[],upper50:[],lower90:[],upper90:[]};
  for(let i=0;i<=60;i++){
    const t=-10+i*.5,f=Math.max(0,t);s.timeMinutes.push(t);
    const trend=id==='stable'?92+.04*t:id==='source-control'?82+9*(1-Math.exp(-f/6)):id==='progression'?74-1.05*f-.007*f*f:82-1.18*f-.018*f*f;
    const historical=id==='stable'?92:c.map+1.55*(-t);
    s.history.push(t<=0&&!(c.missing&&t>=-2.5)?historical+.7*Math.sin(i*1.9)+.35*Math.sin(i*4.3):null);
    s.median.push(t>=0?trend:null);
    const widen=c.missing?1.45:1,half50=(id==='stable'?2.2+.1*f:4+.28*f)*widen,half90=(id==='stable'?4+.2*f:7+.62*f)*widen;
    for(const [key,sign,half]of [['lower50',-1,half50],['upper50',1,half50],['lower90',-1,half90],['upper90',1,half90]])s[key].push(t>=0?Math.max(0,trend+sign*half):null);
  }
  return {...s,units:'mmHg',historyMinutes:10,horizonMinutes:20,missingRangesMinutes:c.missing?[[-2.5,0]]:[],
    reference:65,referenceLabel:'Illustrative reference · 65 mmHg',crossesReference:s.median.some(v=>finite(v)&&v<65),
    bandKind:'illustrative',bandLevels:[.50,.90],bandsWidened:c.missing,calibrated:false,
    method:'Designer-authored centerline and 50%/90%-labeled bands; not computed coverage or credible intervals.'};
}
/** Fresh reference fixture; all unknown interval endpoints are documented below. */
export function createReportFixture(id='report-dropout'){
  id=({dropout:'report-dropout',hemorrhage:'progression'})[id]??id;
  const c=CONFIGS[id];if(!c)throw new RangeError(`Unknown clinical fixture: ${String(id).slice(0,80)}`);
  const provenance={label:'Report-layout demo · designer-authored illustrative data',sourceKind:'illustrative-fixture',method:'designer-authored',calibrated:false,patientData:false,
    reference:id==='report-dropout'?'Supplied progress report, Figure 1':'Designer-authored alternative scenario',
    reproducedFields:id==='report-dropout'?['HR 118','SpO₂ 95','RR 24','ABP missing','stage shares 34/46/20%','MONITORING withheld','ATLS II–III display label','loss 30%, interval 16–44%','SV 48','CO 5.4','reserve 0.35','SVR 1650','perfusion 0.62','O₂ delivery 700','O₂ debt 21','timestamps 14:02:31/14:02:40']:[],
    authoredFields:['Waveform samples','Trajectory samples and bands','MAP reference 65 mmHg','Interval endpoints except default loss 16–44%','Alternative-scenario values'],
    intervalNotes:'Seven non-blood-loss interval endpoints are unreadable numerically in Figure 1. Chosen default ranges: SV 30–66 mL; CO 3.6–7.2 L/min; reserve 0.12–0.60; SVR 1150–2150 dyn·s/cm⁵; perfusion 0.31–0.84; O₂ delivery 450–950 mL/min; O₂ debt 1–60 mL/kg. These are authored design placeholders.',
    probabilityMeaning:'Designer-specified stage shares; not inferred or calibrated probabilities.',
    uncertaintyMeaning:'Illustrative 90%-labeled intervals and 50%/90%-labeled bands; labels do not establish statistical coverage.',
    atlsMeaning:'Illustrative report label; not an automatic equivalence between ATLS class and modeled compensation stage.',
    notes:id==='report-dropout'?'Figure 1 lists HR 118 bpm, SV 48 mL and CO 5.4 L/min. HR × SV / 1000 is 5.664 L/min, so the figure values are not mutually consistent. This reference fixture preserves them for layout comparison; other fixtures enforce CO = HR × SV / 1000.':id==='signal-restored'?'Designer-authored signal-recovery snapshot, not a real measurement or inference update. Report-like point values are retained, with CO corrected to HR × SV / 1000 = 5.664 L/min. Stage shares and narrower intervals are manually specified. The complete authored history supports layout comparison; it is not a reconstruction or backfill of previously missing observations.':'Alternative fixture CO equals HR × SV / 1000. No inference or clinical calibration is performed.'};
  const latents=DEFINITIONS.map((d,i)=>({...copy(d),estimate:c.values[i],interval90:[...c.intervals[i]],intervalLevel:.90,
    intervalMethod:'designer-authored',calibrated:false,status:'illustrative',identifiability:d.id==='oxygenDebt'?'weak / not established':'not assessed in this fixture'}));
  const stage={...stageFrom(c.probabilities,c.missing),atls:c.atls,atlsSource:'illustrative-label',bloodLossPercent:c.values[0],interval90:[...c.intervals[0]],probabilityMethod:'designer-authored',calibrated:false};
  const alerts=id==='signal-restored'?[
    {id:'abp-restored',time:'14:03:05',level:'info',category:'Data quality',message:'Arterial pressure signal restored.',status:'active'},
    {id:'display-updated',time:'14:03:06',level:'info',category:'Model uncertainty',message:'Display constraints updated: stage label resumed and illustrative intervals narrowed.',status:'active'},
    {id:'prior-abp-lost',time:'14:02:31',level:'error',category:'Data quality',message:'Prior event: arterial pressure signal lost.',status:'historical'},
    {id:'prior-stage-withheld',time:'14:02:40',level:'warning',category:'Model uncertainty',message:'Prior event: stage withheld and illustrative intervals widened.',status:'historical'},
  ]:c.missing?[
    {id:'abp-lost',time:'14:02:31',level:'error',category:'Data quality',message:'Arterial pressure signal lost.'},
    {id:'stage-withheld',time:'14:02:40',level:'warning',category:'Model uncertainty',message:'Stage withheld; illustrative intervals widened.'},
  ]:[{id:'fixture-info',time:'14:02:40',level:'info',category:'Scenario',message:id==='source-control'?'Prescribed loss input stopped; scenario remains under observation.':'All observations are designer-authored scenario data.'}];
  const clock=id==='signal-restored'?'14:03:06':'14:02:40';
  return {schemaVersion:DASHBOARD_SCHEMA_VERSION,id,title:c.title,source:'illustrative-fixture',method:'designer-authored',provenance,clock,timestamp:clock,signals:signalRows(c,fixtureWaves(c)),stage,latents,trajectory:fixtureTrajectory(id,c),alerts};
}

const available=value=>finite(value)?value:null;
const formatted=(value,digits=0)=>finite(value)?value.toFixed(digits):'--';
function sampleInBounds(result,t){return t<result.time[0]||t>result.time.at(-1)?null:sampleAt(result,t);}

/**
 * Convert actual model results into available dashboard fields only. No ATLS
 * class, probability, uncertainty, reserve or oxygen quantity is invented.
 */
export function adaptModelResult(result,currentTime=600){
  if(!result?.time?.length||!result?.signals)throw new TypeError('A non-empty model result is required.');
  const now=clamp(finite(currentTime)?currentTime:result.time[0],result.time[0],result.time.at(-1));
  const sample=sampleAt(result,now),waves=buildWaveforms(result,now);
  const abpMissing=sample.abpMissing||!finite(sample.systolicPressure)||!finite(sample.diastolicPressure);
  const loss=available(sample.lossFraction===null?null:sample.lossFraction*100);
  const config={hr:available(sample.heartRate),spo2:available(sample.spo2),rr:available(sample.respiratoryRate),
    sbp:available(sample.systolicPressure),dbp:available(sample.diastolicPressure),map:abpMissing?null:available(sample.map),missing:abpMissing};
  const signals=signalRows(config,{...waves,rr:Array(waves.time.length).fill(null)}).map(row=>({...row,
    source:'supplied model output; monitor waves are illustrative reconstructions',role:'model-output-slot',
    status:row.value===null?(row.id==='abp'&&abpMissing?'missing':'unavailable'):'available',
    displayValue:row.id==='abp'?(abpMissing?'--':`${formatted(sample.systolicPressure)}/${formatted(sample.diastolicPressure)}`):formatted(row.value),
  }));
  const svr=finite(sample.systemicResistance)?sample.systemicResistance*1333.22:null;
  const estimates=[loss,available(sample.strokeVolume),available(sample.cardiacOutput),null,svr,null,null,null];
  const latents=DEFINITIONS.map((d,i)=>({...copy(d),estimate:estimates[i],interval90:null,intervalLevel:null,
    intervalMethod:'not supplied',calibrated:false,status:estimates[i]===null?'unavailable':'model-output',
    identifiability:d.id==='oxygenDebt'?'not estimated':'not assessed by this adapter',
    note:d.id==='bloodLoss'&&result.source==='synthetic'?'Known prescribed scenario loss; not inferred.':d.id==='svr'?'Converted from supplied mmHg·s/mL using × 1333.22.':'Only supplied model quantities are shown.'}));
  const trajectory={timeMinutes:[],history:[],median:[],lower50:[],upper50:[],lower90:[],upper90:[]};
  for(let i=0;i<=60;i++){
    const minute=-10+i*.5,t=now+minute*60,state=sampleInBounds(result,t);trajectory.timeMinutes.push(minute);
    trajectory.history.push(minute<=0&&state&&!isAbpMissing(result,t)?available(state.map):null);
    trajectory.median.push(minute>=0&&state?available(state.map):null);
    for(const field of ['lower50','upper50','lower90','upper90'])trajectory[field].push(null);
  }
  Object.assign(trajectory,{units:'mmHg',historyMinutes:10,horizonMinutes:20,
    missingRangesMinutes:(result.quality?.abpMissingRanges??[]).map(([a,b])=>[(a-now)/60,(b-now)/60]).filter(([a,b])=>a<=0&&b>=-10).map(([a,b])=>[Math.max(a,-10),Math.min(b,0)]),
    reference:65,referenceLabel:'Illustrative reference · 65 mmHg',crossesReference:trajectory.median.some(v=>finite(v)&&v<65),
    bandKind:'withheld',bandLevels:[],bandsWidened:false,calibrated:false,
    method:'Supplied model trajectory only; no extrapolation beyond its time range and no fabricated uncertainty.'});
  const clock=`${String(Math.floor(now/60)).padStart(2,'0')}:${String(Math.floor(now%60)).padStart(2,'0')}`;
  const alerts=[{id:'no-posterior',time:clock,level:'info',category:'Model availability',message:'Stage probabilities and uncertainty were not supplied; unavailable fields are withheld.'}];
  if(abpMissing)alerts.unshift({id:'missing-abp',time:clock,level:'warning',category:'Data quality',message:'ABP is unavailable at this time; the signal gap is preserved.'});
  if(result.diagnostics?.stopReason&&now>=result.time.at(-1)-1e-6)alerts.push({id:'model-envelope',time:clock,level:'warning',category:'Model availability',message:result.diagnostics.stopReason});
  return {schemaVersion:DASHBOARD_SCHEMA_VERSION,id:result.id??'model-result',title:result.name??'Model result',
    source:result.source==='synthetic'?'synthetic-forward-model':'imported-model-result',method:'available-output-adapter',clock,
    provenance:{label:result.source==='synthetic'?'Synthetic forward-model outputs · unvalidated demonstrator':'Imported model results · author-supplied provenance',
      sourceKind:result.source,method:'available-output-adapter',calibrated:false,patientData:result.source==='synthetic'?false:null,
      reference:result.provenance?.solver??'Not supplied',notes:result.provenance?.notes??'',
      probabilityMeaning:'No probability model supplied.',uncertaintyMeaning:'No uncertainty estimates supplied.',
      patientDataNote:'This adapter cannot determine whether an imported file contains patient data.'},
    signals,stage:{...stageFrom(null,abpMissing),atls:null,atlsSource:'not supplied',bloodLossPercent:loss,interval90:null,probabilityMethod:'not supplied',calibrated:false},
    latents,trajectory,alerts};
}

/** Accept a standalone dashboard JSON object, independently of the 0D result contract. */
export function validateDashboardPayload(input){
  const errors=[],warnings=[];const fail=message=>{if(errors.length<30)errors.push(message);};
  const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
  const text=(v,max=1000)=>typeof v==='string'&&v.length<=max&&!/[<>\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(v);
  if(!object(input))return {valid:false,errors:['Dashboard payload must be an object.'],warnings};
  // JSON-only bounded structure: no functions, prototypes, markup, or executable hooks.
  let nodes=0;
  const inspect=(value,depth=0)=>{
    if(++nodes>50000||depth>12){fail('Payload exceeds structural limits.');return;}
    if(value===null||typeof value==='boolean'||finite(value))return;
    if(typeof value==='string'){if(!text(value,10000))fail('Payload contains unsafe or excessive text.');return;}
    if(Array.isArray(value)){if(value.length>20000){fail('Payload array is too long.');return;}for(const entry of value)inspect(entry,depth+1);return;}
    if(object(value)){
      const proto=Object.getPrototypeOf(value);if(proto!==Object.prototype&&proto!==null){fail('Payload must contain plain JSON objects.');return;}
      for(const [key,entry]of Object.entries(value)){
        if(['__proto__','constructor','prototype'].includes(key)){fail('Payload contains an unsafe key.');continue;}
        inspect(entry,depth+1);
      }return;
    }
    fail('Payload contains a non-JSON or nonfinite value.');
  };inspect(input);
  if(errors.length)return {valid:false,errors,warnings};
  if(input.schemaVersion!==DASHBOARD_SCHEMA_VERSION)fail('schemaVersion must be clinical-1.0.');
  if(!text(input.id,80)||!input.id||!text(input.title,200))fail('id and title must be short plain text.');
  if(!['illustrative-fixture','synthetic-forward-model','imported-model-result'].includes(input.source))fail('Unsupported dashboard source.');
  if(!text(input.method,120)||!text(input.clock,40))fail('method and clock must be short plain text.');
  if(!object(input.provenance)||!text(input.provenance.label,500))fail('provenance.label is required.');
  const checkInterval=(value,estimate,label)=>{
    if(value===null)return;
    if(!Array.isArray(value)||value.length!==2||!value.every(finite)||value[0]>value[1]||(finite(estimate)&&(estimate<value[0]||estimate>value[1])))fail(`${label} must be null or a finite interval containing its estimate.`);
  };
  if(!Array.isArray(input.signals)||input.signals.length!==4)fail('Exactly four signal rows are required.');
  else {
    const seen=new Set(),units={hr:'bpm',abp:'mmHg',spo2:'%',rr:'/min'};
    for(const row of input.signals){
      if(!object(row)||!['hr','abp','spo2','rr'].includes(row.id)||seen.has(row.id)){fail('Signal ids must be unique hr, abp, spo2, rr.');continue;}seen.add(row.id);
      if(!text(row.label,40)||row.unit!==units[row.id]||!numericOrNull(row.value))fail(`Invalid signal metadata or unit: ${row.id}.`);
      if(!['available','missing','unavailable'].includes(row.status))fail(`Invalid signal status: ${row.id}.`);
      if(row.status!=='available'&&row.value!==null)fail(`Unavailable signal ${row.id} must have null value.`);
      if(!Array.isArray(row.waveform)||row.waveform.length>2400||!row.waveform.every(numericOrNull))fail(`Invalid waveform: ${row.id}.`);
      if(row.status!=='available'&&Array.isArray(row.waveform)&&row.waveform.some(finite))fail(`Unavailable signal ${row.id} must not contain a fabricated waveform.`);
      if(row.color!==undefined&&!/^#[0-9a-f]{6}$/i.test(row.color))fail(`Invalid signal color: ${row.id}.`);
    }
  }
  if(!object(input.stage))fail('stage is required.');
  else {
    const s=input.stage,p=s.probabilities;
    if(typeof s.withheld!=='boolean'||!text(s.label,80)||!text(s.reason,1000))fail('Stage display metadata is invalid.');
    if(p===null){if(!s.withheld)fail('A stage with no probability model must be withheld.');}
    else if(!Array.isArray(p)||p.length!==3||!p.every((entry,i)=>object(entry)&&entry.id===STAGES[i].id&&text(entry.label,50)&&finite(entry.value)&&entry.value>=0&&entry.value<=1))fail('Stage probabilities must provide the three named shares from 0 to 1.');
    else if(Math.abs(p.reduce((sum,entry)=>sum+entry.value,0)-1)>1e-6)fail('Stage shares must sum to one.');
    else if(!s.withheld&&Math.max(...p.map(entry=>entry.value))<=.5)fail('A hard stage label violates the demo withholding rule.');
    if(s.atls!==null&&!text(s.atls,40))fail('ATLS display label must be plain text or null.');
    if(!numericOrNull(s.bloodLossPercent)||(finite(s.bloodLossPercent)&&(s.bloodLossPercent<0||s.bloodLossPercent>100)))fail('bloodLossPercent must be 0–100 or null.');
    checkInterval(s.interval90,s.bloodLossPercent,'Stage blood-loss interval');
  }
  if(!Array.isArray(input.latents)||input.latents.length!==8)fail('Exactly eight latent-state rows are required.');
  else {
    const seen=new Set();
    for(const row of input.latents){
      const definition=object(row)&&DEFINITIONS.find(item=>item.id===row.id);
      if(!definition||seen.has(row.id)){fail('Latent identifiers must match the eight documented fields.');continue;}seen.add(row.id);
      if(!text(row.label,120)||row.unit!==definition.unit||!numericOrNull(row.estimate))fail(`Invalid latent state or unit: ${row.id}.`);
      checkInterval(row.interval90,row.estimate,`${row.id} interval`);
      if(!Array.isArray(row.domain)||row.domain.length!==2||!row.domain.every(finite)||row.domain[0]>=row.domain[1])fail(`Invalid display domain: ${row.id}.`);
    }
  }
  const t=input.trajectory;
  if(!object(t)||!Array.isArray(t.timeMinutes)||t.timeMinutes.length<2||t.timeMinutes.length>2000)fail('Trajectory requires 2–2000 relative-time samples.');
  else {
    const times=t.timeMinutes,n=times.length;
    if(!times.every((value,i)=>finite(value)&&value>=-60&&value<=120&&(i===0||value>times[i-1])))fail('Trajectory times must be finite, increasing minutes.');
    for(const key of ['history','median','lower50','upper50','lower90','upper90'])if(!Array.isArray(t[key])||t[key].length!==n||!t[key].every(numericOrNull))fail(`trajectory.${key} must align with timeMinutes and contain finite values or null.`);
    if(!['illustrative','withheld','supplied-unverified'].includes(t.bandKind))fail('Unknown trajectory bandKind.');
    if(t.bandKind==='withheld'&&['lower50','upper50','lower90','upper90'].some(key=>Array.isArray(t[key])&&t[key].some(finite)))fail('Withheld uncertainty must contain only nulls.');
    if(!Array.isArray(t.missingRangesMinutes)||t.missingRangesMinutes.length>100||!t.missingRangesMinutes.every(range=>Array.isArray(range)&&range.length===2&&range.every(finite)&&range[0]<=range[1]))fail('Invalid missing-signal intervals.');
    if(!finite(t.reference)||!text(t.referenceLabel,200))fail('A numeric, explicitly labeled reference is required.');
    if(['median','lower50','upper50','lower90','upper90'].every(key=>Array.isArray(t[key])&&t[key].length===n))for(let i=0;i<n;i++){
      const v=['lower90','lower50','median','upper50','upper90'].map(key=>t[key][i]);
      if(v.every(finite)&&v.some((value,j)=>j>0&&value<v[j-1])){fail('Trajectory bands must be nested around the centerline.');break;}
    }
  }
  if(!Array.isArray(input.alerts)||input.alerts.length>100)fail('alerts must contain at most 100 items.');
  else for(const a of input.alerts)if(!object(a)||!text(a.time,40)||!text(a.category,80)||!text(a.message,1000)||!['info','warning','error'].includes(a.level))fail('Invalid alert.');
  warnings.push('Structure checked only; clinical validity, probability calibration and interval coverage are unverified.');
  if(input.source==='illustrative-fixture')warnings.push('All displayed values are illustrative designer-authored data.');
  if(errors.length)return {valid:false,errors,warnings};
  const data=copy(input);data.provenance.importVerification='structure-only';data.provenance.calibrationVerified=false;
  return {valid:true,errors,warnings,data};
}
