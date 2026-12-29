/** Data-only import boundary. Never execute functions, expressions, or code from imported files. */
export const SCHEMA_VERSION = '1.0';
export const MAX_SAMPLES = 20000;
export const MAX_FILE_BYTES = 8 * 1024 * 1024;
const unitsRequired = { time:'s',pressure:'mmHg',flow:'mL/s',volume:'mL',cardiacOutput:'L/min' };
const signalRanges = {
  heartRate:[0,400], systolicPressure:[0,500],diastolicPressure:[0,500],map:[0,500],cardiacOutput:[0,50],
  bloodVolume:[0,15000],bloodLoss:[0,15000],spo2:[0,100],venousPressure:[0,100],strokeVolume:[0,500],
  arterialVolume:[0,15000],venousVolume:[0,15000],systemicResistance:[0,100],compensationIndex:[0,1],
};
const requiredSignals = ['heartRate','systolicPressure','diastolicPressure','map','cardiacOutput','bloodVolume','bloodLoss'];
const number = x => typeof x === 'number' && Number.isFinite(x);
const plain = x => x !== null && typeof x === 'object' && !Array.isArray(x) && (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null);
function safeText(value, max=500) { return typeof value === 'string' && value.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f<>]/u.test(value); }

export function validateModelResult(input) {
  const errors=[],warnings=[];
  const fail = message => { if(errors.length<30) errors.push(message); };
  if(!plain(input)) return {valid:false,errors:['Model result must be a JSON object.'],warnings};
  if(input.schemaVersion !== SCHEMA_VERSION) fail('schemaVersion must be "1.0".');
  if(typeof input.id!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(input.id)) fail('id must be a safe 1–80 character identifier.');
  if(!safeText(input.name,160)||!input.name.trim()) fail('name must be plain text with 1–160 characters.');
  if(!safeText(input.description,2000)) fail('description must be plain text up to 2000 characters.');
  if(!['0D','1D','3D','coupled'].includes(input.kind)) fail('kind must be 0D, 1D, 3D, or coupled.');
  if(!['synthetic','imported','solver'].includes(input.source)) fail('source must be synthetic, imported, or solver.');
  if(!plain(input.units)) fail('units must be an object.');
  else {
    for(const [key,value]of Object.entries(unitsRequired)) if(input.units[key]!==value) fail(`units.${key} must be "${value}"; convert explicitly before importing.`);
    if(input.units.heartRate!==undefined&&input.units.heartRate!=='bpm') fail('units.heartRate must be "bpm".');
    if(input.units.saturation!==undefined&&input.units.saturation!=='%') fail('units.saturation must be "%".');
  }
  if(!plain(input.provenance)) fail('provenance is required.');
  else {
    for(const field of ['solver','version']) if(!safeText(input.provenance[field],200)||!input.provenance[field]?.trim()) fail(`provenance.${field} is required plain text.`);
    if(!['demo-only','verification-only','research'].includes(input.provenance.validation)) fail('provenance.validation must be demo-only, verification-only, or research.');
    if(!safeText(input.provenance.notes,4000)) fail('provenance.notes is required plain text (maximum 4000 characters).');
    if(input.provenance.validation!=='demo-only') warnings.push('The validation label is supplied by the file author; importing does not verify clinical validity.');
  }
  const times=input.time;
  const n=Array.isArray(times)?times.length:0;
  if(n<2||n>MAX_SAMPLES) fail(`time must contain 2–${MAX_SAMPLES} samples.`);
  if(Array.isArray(times)&&n<=MAX_SAMPLES){
    for(let i=0;i<n;i++) if(!number(times[i])||times[i]<0||times[i]>86400||(i>0&&times[i]<=times[i-1])) {fail('time must contain finite, strictly increasing seconds between 0 and 86400.');break;}
  }
  if(!plain(input.signals)) fail('signals must be an object.');
  else {
    for(const key of requiredSignals) if(!Array.isArray(input.signals[key])) fail(`signals.${key} is required.`);
    for(const [key,values] of Object.entries(input.signals)){
      if(!(key in signalRanges)){fail(`Unknown signal "${key.slice(0,60)}". Extend the documented contract before using a new field.`);continue;}
      if(!Array.isArray(values)||values.length!==n||values.length>MAX_SAMPLES){fail(`signals.${key} must have the same length as time.`);continue;}
      const [lo,hi]=signalRanges[key];let missing=false;
      for(const value of values){
        if(value===null){missing=true;continue;}
        if(!number(value)||value<lo||value>hi){fail(`signals.${key} must contain null or finite values between ${lo} and ${hi}.`);break;}
      }
      if(missing) warnings.push(`${key} contains missing values; gaps will remain visible.`);
    }
    const sbp=input.signals.systolicPressure,dbp=input.signals.diastolicPressure,map=input.signals.map;
    if(Array.isArray(sbp)&&Array.isArray(dbp)&&Array.isArray(map)&&n<=MAX_SAMPLES){
      for(let i=0;i<n;i++) if(number(sbp[i])&&number(dbp[i])&&(sbp[i]<dbp[i]||(number(map[i])&&(map[i]<dbp[i]-0.01||map[i]>sbp[i]+0.01)))){fail('Pressure ordering must satisfy diastolicPressure ≤ map ≤ systolicPressure.');break;}
    }
  }
  if(input.parameters!==undefined){
    if(!plain(input.parameters)) fail('parameters must be a JSON object.');
    else for(const [key,value] of Object.entries(input.parameters)) {
      if(!/^[a-zA-Z][a-zA-Z0-9_]{0,79}$/.test(key)||key==='constructor'||key==='prototype') {fail('parameters contains an unsafe key.');continue;}
      if(!(value===null||typeof value==='boolean'||number(value)||safeText(value,200))) fail(`parameters.${key} must be a finite number, boolean, null, or short plain text.`);
    }
  }
  if(input.quality!==undefined){
    if(!plain(input.quality)||!Array.isArray(input.quality.abpMissingRanges)) fail('quality.abpMissingRanges must be an array.');
    else if(input.quality.abpMissingRanges.length>200) fail('At most 200 missing ABP ranges are permitted.');
    else for(const range of input.quality.abpMissingRanges) if(!Array.isArray(range)||range.length!==2||!range.every(number)||range[0]<0||range[1]<range[0]||range[1]>86400){fail('Each missing ABP range must be [start, end] in seconds.');break;}
  }
  if(input.source==='synthetic') warnings.push('Synthetic data: blood loss is scenario truth, not a clinical estimate.');
  if(input.source!=='synthetic') warnings.push('Imported results are displayed as supplied. The browser does not authenticate or validate the originating solver.');
  if(errors.length) return {valid:false,errors,warnings};
  // Whitelist the transported properties. Drop unexpected metadata, executable-looking fields, and prototype keys.
  const data={schemaVersion:SCHEMA_VERSION,id:input.id,name:input.name,kind:input.kind,source:input.source,description:input.description,
    units:{...unitsRequired,heartRate:'bpm',saturation:'%'},
    provenance:{solver:input.provenance.solver,version:input.provenance.version,validation:input.provenance.validation,notes:input.provenance.notes},
    time:[...input.time],signals:{},parameters:{},quality:{abpMissingRanges:[]}};
  for(const [key,values]of Object.entries(input.signals)) data.signals[key]=[...values];
  for(const [key,value]of Object.entries(input.parameters??{})) if(key!=='__proto__')data.parameters[key]=value;
  data.quality.abpMissingRanges=(input.quality?.abpMissingRanges??[]).map(range=>[...range]);
  return {valid:true,errors,warnings,data};
}

export function createTemplate() {
  return {
    schemaVersion:'1.0',id:'my-model-example',name:'My model example',kind:'0D',source:'synthetic',
    description:'Replace these synthetic arrays with an explicitly documented forward-model result. Keep units and array lengths consistent.',
    units:{time:'s',pressure:'mmHg',flow:'mL/s',volume:'mL',cardiacOutput:'L/min',heartRate:'bpm',saturation:'%'},
    provenance:{solver:'Replace with solver name',version:'0.1.0',validation:'demo-only',notes:'Synthetic template. No patient inference or clinical validation.'},
    time:[0,60,120],signals:{heartRate:[72,75,78],systolicPressure:[120,118,115],diastolicPressure:[78,77,75],map:[92,91,88],cardiacOutput:[5.04,4.9,4.7],bloodVolume:[5000,4950,4900],bloodLoss:[0,50,100],spo2:[98,98,98]},
    parameters:{initialBloodVolumeMl:5000},quality:{abpMissingRanges:[]},
  };
}
