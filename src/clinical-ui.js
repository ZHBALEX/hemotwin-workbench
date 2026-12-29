/** Figure 1 dashboard. Rendering is separate from solver and display-snapshot data. */
const isNumber = value => typeof value === 'number' && Number.isFinite(value);
const bound = (value, low, high) => Math.max(low, Math.min(high, value));
const text = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const numeric = (value, digits=0) => isNumber(value) ? value.toLocaleString('en-US', {maximumFractionDigits:digits, minimumFractionDigits:digits}) : '—';
const latentNames = {
  bloodLoss:['Blood volume loss','失血比例'], strokeVolume:['Stroke volume','每搏量'],
  cardiacOutput:['Cardiac output','心输出量'], reserve:['Compensatory reserve','代偿储备'],
  svr:['Systemic vascular resistance','全身血管阻力'], perfusionIndex:['Tissue perfusion index','组织灌注指数'],
  oxygenDelivery:['O₂ delivery','氧输送'], oxygenDebt:['O₂ debt','氧债']
};
const stageNames = {compensated:['Compensated','代偿期'],decompensating:['Decompensating','失代偿进展期'],shock:['Shock','休克期']};
const signalNames = {hr:['Heart rate','心率'],abp:['Arterial pressure','动脉压'],spo2:['Oxygen saturation','血氧饱和度'],rr:['Respiratory rate','呼吸频率']};
const colors = {hr:'#20d265',abp:'#ff5b60',spo2:'#13d1e5',rr:'#f7d500'};
const probabilityColors = ['#efce94','#f3a16f','#df787f'];

export function latentLabel(item, tr) {const names=latentNames[item.id];return names?tr(...names):item.label;}
export function signalLabel(item, tr) {const names=signalNames[item.id];return names?tr(...names):item.label;}

function heading(number,title,classification,action='clinical-source') {
  return `<header class="clinical-panel-heading"><h2 id="clinical-title-${number}"><span class="panel-number">${number}</span>${title}</h2><div><span class="data-class">${classification}</span><button class="panel-info" data-action="${action}" aria-label="${text(title)} details" title="Details">i</button></div></header>`;
}

function waveformSvg(signal,phase=0) {
  const values=signal.waveform;
  const missing=signal.status==='missing'||!Array.isArray(values)||!values.some(isNumber);
  if(missing)return '';
  const finite=values.filter(isNumber),low=Math.min(...finite),high=Math.max(...finite),span=high-low||1;
  const shift=Math.floor(phase*120)%values.length;
  const parts=[];let segment=[];
  for(let i=0;i<values.length;i++) {
    const value=values[(i+shift)%values.length];
    if(!isNumber(value)){if(segment.length)parts.push(segment.join(' '));segment=[];continue;}
    const x=i/(values.length-1)*450,y=43-(value-low)/span*34;
    segment.push(`${segment.length?'L':'M'}${x.toFixed(2)},${y.toFixed(2)}`);
  }
  if(segment.length)parts.push(segment.join(' '));
  return `<svg viewBox="0 0 450 50" preserveAspectRatio="none" aria-hidden="true">${parts.map(path=>`<path d="${path}" fill="none" stroke="${colors[signal.id]||'#ddd'}" stroke-width="1.25" vector-effect="non-scaling-stroke"/>`).join('')}</svg>`;
}

function signalValue(signal) {
  if(signal.status==='missing'||signal.value===null)return '—';
  if(typeof signal.displayValue==='string')return text(signal.displayValue);
  if(isNumber(signal.value))return numeric(signal.value,0);
  if(Array.isArray(signal.value))return signal.value.map(value=>numeric(value)).join('/');
  if(typeof signal.value==='string')return text(signal.value);
  if(signal.value&&typeof signal.value==='object')return `${numeric(signal.value.systolic)}/${numeric(signal.value.diastolic)}`;
  return '—';
}

export function signalRows(data,tr,phase=0) {
  return ['hr','abp','spo2','rr'].map(id=>data.signals.find(signal=>signal.id===id)).filter(Boolean).map(signal=>{
    const index=data.signals.indexOf(signal);
    const missing=signal.status==='missing'||signal.value===null;
    return `<div class="clinical-signal ${missing?'unavailable':''}" style="--signal-color:${colors[signal.id]||'#ddd'}"><button class="signal-name" data-action="signal-detail" data-index="${index}" title="${text(signalLabel(signal,tr))}"><strong>${text(signal.label)}</strong><small>${text(signal.unit)}</small></button><div class="signal-trace" data-signal="${text(signal.id)}">${missing?`<div class="signal-missing"><span>${signal.status==='missing'?tr('Signal lost','信号丢失'):tr('Not supplied','未提供')}</span></div>`:waveformSvg(signal,phase)}</div><span class="signal-number">${signalValue(signal)}</span></div>`;
  }).join('');
}

function stageHTML(data,tr) {
  const stage=data.stage,probs=['compensated','decompensating','shock'].map(id=>(stage.probabilities||[]).find(p=>p.id===id)).filter(Boolean);
  const hasProbabilities=probs.length===3&&probs.every(p=>isNumber(p.value));
  const stageLabel=stage.withheld?tr('MONITORING','持续监测'):({COMPENSATED:tr('COMPENSATED','代偿期'),DECOMPENSATING:tr('DECOMPENSATING','失代偿进展期'),SHOCK:tr('SHOCK','休克期')})[String(stage.label).toUpperCase()]||stage.label||tr('MONITORING','持续监测');
  const tone=stage.withheld?'withheld':String(stage.label).toLowerCase().includes('shock')?'shock':String(stage.label).toLowerCase().includes('decomp')?'decompensating':'compensated';
  const interval=stage.interval90;
  const loss=isNumber(stage.bloodLossPercent)?`${numeric(stage.bloodLossPercent)}%`:'—';
  const reasons={
    'Stage withheld: no stage above 50% after arterial pressure loss.':'动脉压丢失后，各阶段概率均未超过 50%；暂不判定阶段。',
    'Stage withheld: no stage above the illustrative 50% display rule.':'各阶段概率均未超过示意显示规则 50%；暂不判定阶段。',
    'Designer-authored display; not a calibrated clinical classification.':'按设计情景显示阶段；尚未进行概率校准。',
    'No stage-probability model supplied.':'当前模型未提供阶段概率输出。'
  };
  const reason=stage.reason?tr(stage.reason,reasons[stage.reason]||stage.reason):tr('Stage shown as supplied by the source.','阶段状态按数据来源显示。');
  return `<div class="stage-body"><div class="stage-status ${tone}"><span class="stage-symbol" aria-hidden="true">${stage.withheld?'···':'•'}</span><div><strong>${text(stageLabel)}</strong><small>${stage.withheld?tr('Stage decision withheld','阶段判定暂缓'):tr('Displayed model stage','当前模型阶段')}</small></div></div><div class="probability-block"><div class="probability-bar" aria-label="${tr('Hemorrhage stage probabilities','失血阶段概率')}">${hasProbabilities?probs.map((p,i)=>`<span style="width:${bound(p.value*100,0,100)}%;background:${probabilityColors[i]}"></span>`).join(''):'<span class="probability-empty"></span>'}</div><div class="probability-labels">${[0,1,2].map(i=>{const p=probs[i]||{};const label=stageNames[p.id]||Object.values(stageNames)[i];return `<div><span>${tr(...label)}</span><strong>${isNumber(p.value)?numeric(p.value*100)+'%':'—'}</strong></div>`}).join('')}</div></div><p class="stage-reason">${text(reason)}</p><div class="stage-facts"><div><span>${tr('ATLS reference','ATLS 参考类别')}</span><strong>${text(stage.atls||tr('Not supplied','未提供'))}</strong></div><div><span>${data.source==='synthetic-forward-model'?tr('Scenario blood loss','情景失血比例'):tr('Estimated blood loss','估计失血比例')}</span><strong>${loss}<small>${Array.isArray(interval)&&interval.every(isNumber)?` (${numeric(interval[0])}–${numeric(interval[1])}%)`:''}</small></strong></div></div></div>`;
}

function latentHTML(item,index,tr) {
  const domain=Array.isArray(item.domain)?item.domain:[0,100];
  const range=domain[1]-domain[0]||1;
  const position=value=>bound((value-domain[0])/range*100,0,100);
  const interval=Array.isArray(item.interval90)&&item.interval90.every(isNumber)?item.interval90:null;
  const digits=['reserve','perfusionIndex'].includes(item.id)?2:item.id==='cardiacOutput'?1:0;
  const color=item.id==='oxygenDebt'?'#a5a9ad':item.id==='bloodLoss'?'#d95964':'#eab45f';
  const unit=item.unit==='dyn·s/cm⁵'||item.unit==='dyn·s/cm5'?'dyn·s/cm⁵':item.unit;
  return `<button class="latent-row" data-action="latent-detail" data-index="${index}" title="${text(latentLabel(item,tr))}: ${tr('definition and source','定义与来源')}"><div class="latent-top"><span>${text(latentLabel(item,tr))}<small>${text(unit)}</small></span><strong>${numeric(item.estimate,digits)}</strong></div><div class="interval-track">${interval?`<span class="interval-range" style="left:${position(interval[0])}%;width:${Math.max(0,position(interval[1])-position(interval[0]))}%;background:${color}"></span>`:''}${isNumber(item.estimate)?`<i class="estimate-marker" style="left:${position(item.estimate)}%"></i>`:''}</div><div class="latent-bottom"><span>${interval?`${numeric(interval[0],digits)}–${numeric(interval[1],digits)}`:tr('Interval not supplied','区间未提供')}</span><span>${item.estimate===null?tr('Not estimated','未估计'):item.id==='oxygenDebt'&&/weak/i.test(item.identifiability||'')?tr('Weakly identifiable','弱可辨识'):interval?tr('90% interval','90% 区间'):tr('Point value only','仅点值')}</span></div></button>`;
}

function pathSegments(times,values,x,y) {
  const paths=[];let part=[];
  times.forEach((time,i)=>{if(!isNumber(values?.[i])){if(part.length)paths.push(part.join(' '));part=[];}else part.push(`${part.length?'L':'M'}${x(time).toFixed(2)},${y(values[i]).toFixed(2)}`);});
  if(part.length)paths.push(part.join(' '));return paths;
}
function bandPaths(times,low,high,x,y) {
  const segments=[];let indices=[];
  function flush(){if(indices.length>1){segments.push(indices.map((i,j)=>`${j?'L':'M'}${x(times[i]).toFixed(2)},${y(high[i]).toFixed(2)}`).join(' ')+indices.slice().reverse().map(i=>` L${x(times[i]).toFixed(2)},${y(low[i]).toFixed(2)}`).join('')+' Z');}indices=[];}
  times.forEach((_,i)=>{if(isNumber(low?.[i])&&isNumber(high?.[i]))indices.push(i);else flush();});flush();return segments;
}

export function trajectorySVG(data,tr,limits={}) {
  const t=data.trajectory,times=t.timeMinutes||[],width=620,height=254;
  const pad={left:45,right:18,top:31,bottom:39};
  const all=[...(t.history||[]),...(t.median||[]),...(t.lower90||[]),...(t.upper90||[])].filter(isNumber);
  const suggestedLow=all.length?Math.floor((Math.min(...all)-8)/20)*20:40;
  const suggestedHigh=all.length?Math.ceil((Math.max(...all)+8)/20)*20:140;
  const min=isNumber(limits.min)?limits.min:Math.max(0,Math.min(40,suggestedLow));
  const max=isNumber(limits.max)?limits.max:Math.max(min+20,suggestedHigh);
  const x=value=>pad.left+(value+10)/30*(width-pad.left-pad.right);
  const y=value=>height-pad.bottom-(value-min)/(max-min)*(height-pad.top-pad.bottom);
  const ref=isNumber(limits.reference)?limits.reference:t.reference;
  const yTicks=Array.from({length:5},(_,i)=>min+(max-min)*i/4);
  const lines=(values,color,dashed=false)=>pathSegments(times,values,x,y).map(path=>`<path d="${path}" fill="none" stroke="${color}" stroke-width="1.5" ${dashed?'stroke-dasharray="4 3"':''} vector-effect="non-scaling-stroke"/>`).join('');
  const gaps=(t.missingRangesMinutes||[]).map(range=>{const left=Math.max(-10,range[0]),right=Math.min(0,range[1]);return right>left?`<rect x="${x(left)}" y="${pad.top}" width="${x(right)-x(left)}" height="${height-pad.top-pad.bottom}" fill="url(#history-hatch)"/>`:'';}).join('');
  const marks=times.map((time,i)=>{const value=time<=0?t.history?.[i]:t.median?.[i];if(!isNumber(value))return '';return `<circle cx="${x(time)}" cy="${y(value)}" r="5" fill="transparent"><title>${time>0?'+':''}${time} min · MAP ${numeric(value,1)} mmHg${time>0&&isNumber(t.lower90?.[i])?` · 90% ${numeric(t.lower90[i],1)}–${numeric(t.upper90[i],1)}`:''}</title></circle>`;}).join('');
  return `<svg id="clinical-trajectory-svg" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${tr('MAP: 10 minutes history and 20 minutes projection with intervals','平均动脉压：过去10分钟与未来20分钟，含区间')}" style="background:#fff"><defs><pattern id="history-hatch" patternUnits="userSpaceOnUse" width="7" height="7"><rect width="7" height="7" fill="#f2f2f2"/><path d="M-2 2L2-2M0 7L7 0M5 9L9 5" stroke="#d0d0d0" stroke-width=".7"/></pattern><clipPath id="plot-clip"><rect x="${pad.left}" y="${pad.top}" width="${width-pad.left-pad.right}" height="${height-pad.top-pad.bottom}"/></clipPath></defs><g font-family="Arial, Microsoft YaHei, sans-serif" font-size="11"><text x="${pad.left+3}" y="15" fill="#292929">${tr('Measured history','观测历史')}</text><text x="${x(0)+10}" y="15" fill="#198b86">${tr('20-min projection','20 分钟投影')}</text><text x="${width-pad.right}" y="15" text-anchor="end" fill="#777" font-size="10">${t.bandsWidened===true?tr('Intervals widened after signal loss','信号丢失后区间加宽'):text(['unavailable','withheld'].includes(t.bandKind)?tr('Intervals not supplied','区间未提供'):'')}</text></g><g clip-path="url(#plot-clip)">${gaps}${bandPaths(times,t.lower90,t.upper90,x,y).map(path=>`<path d="${path}" fill="#b9e1dc" fill-opacity=".72"/>`).join('')}${bandPaths(times,t.lower50,t.upper50,x,y).map(path=>`<path d="${path}" fill="#6abeb5" fill-opacity=".65"/>`).join('')}${isNumber(ref)?`<path d="M${pad.left},${y(ref)}H${width-pad.right}" stroke="#c72228" stroke-dasharray="5 4" stroke-width="1"/>`:''}${lines(t.history,'#202020')}${lines(t.median,'#168d83',true)}<path d="M${x(0)},${pad.top}V${height-pad.bottom}" stroke="#777" stroke-width=".8" stroke-dasharray="3 3"/>${marks}</g><g stroke="#666" stroke-width=".8" fill="none"><rect x="${pad.left}" y="${pad.top}" width="${width-pad.left-pad.right}" height="${height-pad.top-pad.bottom}"/>${yTicks.map(value=>`<path d="M${pad.left},${y(value)}h5M${width-pad.right},${y(value)}h-5"/>`).join('')}${[-10,-5,0,5,10,15,20].map(value=>`<path d="M${x(value)},${height-pad.bottom}v-5M${x(value)},${pad.top}v5"/>`).join('')}</g><g fill="#444" font-family="Times New Roman,serif" font-size="13">${yTicks.map(value=>`<text x="${pad.left-8}" y="${y(value)+4}" text-anchor="end">${numeric(value)}</text>`).join('')}${[-10,-5,0,5,10,15,20].map(value=>`<text x="${x(value)}" y="${height-pad.bottom+19}" text-anchor="middle">${value===0?tr('now','当前'):value>0?'+'+value:value}</text>`).join('')}<text x="${width-pad.right}" y="${height-3}" text-anchor="end">min</text><text x="9" y="${pad.top-9}" font-size="11">mmHg</text></g>${isNumber(ref)&&ref>=min&&ref<=max?`<text x="${pad.left+5}" y="${y(ref)-5}" fill="#c72228" font-family="Arial,Microsoft YaHei,sans-serif" font-size="10">${tr('Display reference','演示参考')} ${numeric(ref)}</text>`:''}</svg>`;
}

export function forecastCrosses(data,reference) {
  const ref=isNumber(reference)?reference:data.trajectory.reference;
  const median=data.trajectory.median?.filter(isNumber)||[];
  return isNumber(ref)&&median.length>0&&median.some(v=>v<ref);
}

export function alertText(alert,field,tr) {
  const categoryZh={'Scenario':'情景','Model availability':'模型可用性','Data quality':'数据质量','Model uncertainty':'模型不确定性','Threshold':'阈值','Model scope':'模型范围','Signal quality':'信号质量'};
  const messageZh={'Arterial pressure signal restored.':'动脉压信号已恢复','Display constraints updated: stage label resumed and illustrative intervals narrowed.':'恢复阶段显示，演示区间收窄','Prior event: arterial pressure signal lost.':'历史事件：动脉压信号丢失','Prior event: stage withheld and illustrative intervals widened.':'历史事件：阶段暂缓，演示区间加宽','Prescribed loss input stopped; scenario remains under observation.':'设定失血输入已停止，继续观察情景','All observations are designer-authored scenario data.':'当前观测均为设计者编写的情景数据','Stage probabilities and uncertainty were not supplied; unavailable fields are withheld.':'未提供阶段概率与不确定性；相应字段保留为空','ABP is unavailable at this time; the signal gap is preserved.':'此时刻无可用动脉压，保留信号缺口','Arterial pressure signal lost.':'动脉压信号丢失','Stage withheld; illustrative intervals widened.':'阶段判定暂缓，演示区间加宽','MAP projection crosses display reference':'MAP 投影越过演示参考线'};
  const raw=alert[field]||'';return tr(raw,(field==='category'?categoryZh:messageZh)[raw]||raw);
}

export function alertRows(data,tr) {
  const alerts=data.alerts||[];
  if(!alerts.length)return `<span class="no-alert">${tr('No active alerts in this snapshot.','当前快照没有活动警报。')}</span>`;
  return alerts.slice(0,2).map(alert=>`<button class="clinical-alert ${text(alert.level)}" data-action="clinical-alerts"><span class="alert-mark">${alert.level==='error'||alert.level==='critical'?'▲':'●'}</span><span class="alert-copy"><strong>${text(alertText(alert,'category',tr))}</strong><span>${text(alertText(alert,'message',tr))}</span></span><time>${text(alert.time)}</time></button>`).join('');
}

export function dashboardPage(ctx,data) {
  const {state,tr,fixtures,fixtureTitle}=ctx;
  const active=state.dashboardPayload?'dashboard:'+state.dashboardPayload.id:state.clinicalFixtureId?'fixture:'+state.clinicalFixtureId:'result';
  const options=fixtures.map(f=>`<option value="fixture:${text(f.id)}" ${active==='fixture:'+f.id?'selected':''}>${text(fixtureTitle(f.id))}</option>`).join('');
  const resultOption=`<option value="result" ${active==='result'?'selected':''}>${tr('Latest solver result','当前求解器结果')} · ${text(state.result.name)}</option>`;
  const imported=(state.dashboardImports||[]).map(item=>`<option value="dashboard:${text(item.id)}" ${active==='dashboard:'+item.id?'selected':''}>${text(item.title||item.name||item.id)}</option>`).join('');
  const extra=state.dashboardPayload&&!(state.dashboardImports||[]).some(d=>d.id===state.dashboardPayload.id)?`<option value="dashboard:${text(state.dashboardPayload.id)}" selected>${text(state.dashboardPayload.title||state.dashboardPayload.id)}</option>`:'';
  const cross=forecastCrosses(data,state.plotLimits?.reference);
  return `<section class="clinical-workspace"><div class="clinical-toolbar"><div class="case-control"><label for="clinical-case">${tr('Case / source','病例／来源')}</label><select id="clinical-case">${options}${resultOption}${imported}${extra}</select></div><div class="clinical-tools"><button class="btn" data-action="clinical-play">${state.playing?tr('Pause','暂停'):tr('Play signals','播放信号')}</button><button class="btn" data-action="clinical-reset">${tr('Reset','复位')}</button><button class="btn" data-action="clinical-toggle-abp" ${!state.clinicalFixtureId?'disabled':''}>${data.signals.find(s=>s.id==='abp')?.status==='missing'?tr('Restore ABP','恢复 ABP'):tr('Drop ABP','中断 ABP')}</button><button class="btn text-btn" data-action="clinical-source">${tr('Source / definitions','来源与定义')}</button></div>${active==='result'?`<label class="raw-time-control">${tr('Replay','回放')}<input type="range" id="model-time" min="${state.result.time[0]}" max="${state.result.time.at(-1)}" step="1" value="${state.time}" aria-label="${tr('Model replay time','模型回放时刻')}"><span>${text(data.clock)}</span></label>`:`<span class="snapshot-time">${text(data.clock||'—')}<small>${tr('snapshot','快照')}</small></span>`}</div><div class="dashboard-grid"><section class="clinical-panel physiological-panel" aria-labelledby="clinical-title-1">${heading('1',tr('Physiological signals','生理信号'),'MEASURED','signal-info')}<div class="clinical-signals" id="clinical-signals">${signalRows(data,tr,state.signalPhase)}</div><div class="signal-footer"><span>${tr('HR / ECG-like trace · ABP · SpO₂ / pleth · respiration','心率／ECG式波形 · 动脉压 · 血氧／脉搏波 · 呼吸')}</span><span>${tr('6 s window','6 秒窗口')}</span></div></section><section class="clinical-panel inferred-panel stage-panel">${heading('2',tr('Hemorrhage stage','失血阶段'),'MODEL-INFERRED','stage-info')}${stageHTML(data,tr)}</section><section class="clinical-panel inferred-panel latent-panel">${heading('3',tr('Latent states · 90% interval','潜在状态 · 90% 区间'),'MODEL-INFERRED','latent-info')}<div class="latent-grid">${['bloodLoss','svr','strokeVolume','perfusionIndex','cardiacOutput','oxygenDelivery','reserve','oxygenDebt'].map(id=>data.latents.findIndex(item=>item.id===id)).filter(i=>i>=0).map(i=>latentHTML(data.latents[i],i,tr)).join('')}</div></section><section class="clinical-panel inferred-panel clinical-trajectory ${cross?'crossing':''}">${heading('4',tr('Trajectory · MAP (mmHg)','轨迹 · MAP (mmHg)'),'MODEL-INFERRED','trajectory-info')}<div class="trajectory-toolbar"><div class="interval-legend"><span><i class="median-key"></i>${tr('Median','中位数')}</span><span><i class="band50-key"></i>50%</span><span><i class="band90-key"></i>90%</span></div><div><button data-action="plot-settings">${tr('Axes','坐标')}</button><button data-action="export-plot">SVG</button></div></div><div class="clinical-chart" id="clinical-chart">${trajectorySVG(data,tr,state.plotLimits)}</div></section><section class="clinical-alertbar" aria-label="${tr('Persistent alerts','持续警报')}"><span class="panel-number">5</span><div class="clinical-alerts">${alertRows(data,tr)}</div><button class="alert-log-button" data-action="clinical-alerts" title="${tr('Open alert log','打开警报记录')}">${tr('Log','记录')} ${data.alerts?.length||0}</button></section></div><footer class="dashboard-legend"><span><i class="border-sample measured"></i>${tr('Measured inputs','观测输入')}</span><span><i class="border-sample inferred"></i>${tr('Model-inferred outputs','模型推断输出')}</span><span><i class="border-sample forecast"></i>${tr('Projection crosses reference','投影越过参考线')}</span><button data-action="clinical-source">${state.clinicalFixtureId?tr('Synthetic display data · Figure 1 design','合成演示数据 · 图 1 设计'):tr('Result provenance','结果来源')} ↗</button></footer></section>`;
}
