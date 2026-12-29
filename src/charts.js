/** Small dependency-free plots. Missing values always create visible gaps. */
const finite = value => typeof value === 'number' && Number.isFinite(value);
const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
const font = 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

function surface(canvas, fallbackHeight=200) {
  const rect=canvas.getBoundingClientRect();
  const width=Math.max(1,rect.width||canvas.clientWidth||300);
  const height=Math.max(1,rect.height||canvas.clientHeight||fallbackHeight);
  const dpr=Math.min(3,Math.max(1,globalThis.devicePixelRatio||1));
  const pixelWidth=Math.round(width*dpr),pixelHeight=Math.round(height*dpr);
  if(canvas.width!==pixelWidth)canvas.width=pixelWidth;
  if(canvas.height!==pixelHeight)canvas.height=pixelHeight;
  const ctx=canvas.getContext('2d');
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.clearRect(0,0,width,height);
  ctx.lineJoin='round';ctx.lineCap='round';
  return {ctx,width,height};
}

function hatch(ctx,x,y,width,height,{dark=false}={}){
  if(width<=0)return;
  ctx.save();ctx.beginPath();ctx.rect(x,y,width,height);ctx.clip();
  ctx.fillStyle=dark?'rgba(170,190,197,0.025)':'rgba(165,183,189,0.065)';ctx.fillRect(x,y,width,height);
  ctx.strokeStyle=dark?'rgba(145,169,179,0.15)':'rgba(137,164,172,0.18)';ctx.lineWidth=0.75;
  for(let offset=-height;offset<width+height;offset+=8){ctx.beginPath();ctx.moveTo(x+offset,y+height);ctx.lineTo(x+offset+height,y);ctx.stroke();}
  ctx.restore();
}

export function drawWave(canvas,values,{color='#73d5ac',range=null,dark=true,labelMissing='Signal unavailable'}={}){
  if(!canvas)return;
  const {ctx,width,height}=surface(canvas,59);
  const data=Array.isArray(values)?values:[];
  const valid=data.filter(finite);
  const padY=7,left=1,right=width-1;
  ctx.strokeStyle=dark?'rgba(180,207,211,0.055)':'#edf2f3';ctx.lineWidth=0.5;
  for(let x=0;x<width;x+=24){ctx.beginPath();ctx.moveTo(x,3);ctx.lineTo(x,height-3);ctx.stroke();}
  for(let y=height/4;y<height;y+=height/4){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(width,y);ctx.stroke();}
  let minimum=range?.[0],maximum=range?.[1];
  if(!finite(minimum)||!finite(maximum)||maximum<=minimum){
    minimum=valid.length?Math.min(...valid):0;maximum=valid.length?Math.max(...valid):1;
    const span=maximum-minimum;
    if(span<1e-6){minimum-=0.5;maximum+=0.5;}
    else{minimum-=span*0.08;maximum+=span*0.08;}
  }
  const xOf=i=>left+(right-left)*i/Math.max(1,data.length-1);
  const yOf=v=>height-padY-clamp((v-minimum)/(maximum-minimum),0,1)*(height-2*padY);
  let missingStart=null;
  for(let i=0;i<=data.length;i++){
    const missing=i<data.length&&!finite(data[i]);
    if(missing&&missingStart===null)missingStart=i;
    if(!missing&&missingStart!==null){
      const a=xOf(Math.max(0,missingStart-0.5));const b=xOf(Math.min(data.length-1,i-0.5));
      hatch(ctx,a,3,Math.max(2,b-a),height-6,{dark});missingStart=null;
    }
  }
  ctx.strokeStyle=color;ctx.lineWidth=1.4;ctx.beginPath();let drawing=false;
  for(let i=0;i<data.length;i++){
    if(!finite(data[i])){drawing=false;continue;}
    const x=xOf(i),y=yOf(data[i]);
    if(drawing)ctx.lineTo(x,y);else ctx.moveTo(x,y);drawing=true;
  }
  ctx.stroke();
  if(valid.length<2){
    if(data.length===0)hatch(ctx,0,3,width,height-6,{dark});
    ctx.font=`9px ${font}`;ctx.textAlign='center';ctx.textBaseline='middle';
    const label=String(labelMissing).slice(0,100),textWidth=ctx.measureText(label).width;
    ctx.fillStyle=dark?'rgba(20,37,45,0.9)':'rgba(255,255,255,0.92)';ctx.fillRect((width-textWidth)/2-7,height/2-9,textWidth+14,18);
    ctx.fillStyle=dark?'#819ca7':'#8a9ca5';ctx.fillText(label,width/2,height/2);
  }
}

function niceStep(span,target=4){
  const raw=Math.max(1e-6,span/target),scale=10**Math.floor(Math.log10(raw)),normalized=raw/scale;
  return (normalized<=1?1:normalized<=2?2:normalized<=5?5:10)*scale;
}

function sampleSeries(result,t){
  const time=result?.time,values=result?.signals?.map;
  if(!Array.isArray(time)||!Array.isArray(values)||!time.length||t<time[0]||t>time.at(-1))return null;
  let lo=0,hi=time.length-1;
  while(hi-lo>1){const mid=(lo+hi)>>>1;if(time[mid]<=t)lo=mid;else hi=mid;}
  if(t===time[lo])return finite(values[lo])?values[lo]:null;
  if(t===time[hi])return finite(values[hi])?values[hi]:null;
  if(!finite(values[lo])||!finite(values[hi]))return null;
  return values[lo]+(values[hi]-values[lo])*(t-time[lo])/(time[hi]-time[lo]);
}

function missingRanges(result){
  const ranges=(result.quality?.abpMissingRanges??[]).filter(r=>Array.isArray(r)&&r.length===2&&r.every(finite)).map(r=>[...r]);
  const data=result.signals?.map??[],time=result.time??[];
  let start=null;
  for(let i=0;i<=data.length;i++){
    if(i<data.length&&!finite(data[i])&&start===null)start=time[Math.max(0,i-1)];
    if((i===data.length||finite(data[i]))&&start!==null){ranges.push([start,time[Math.min(i,time.length-1)]]);start=null;}
  }
  return ranges;
}

function inGap(t,ranges){return ranges.some(([a,b])=>t>=a&&t<=b);}
function crossesGap(a,b,ranges){return ranges.some(([start,end])=>a<=end&&b>=start);}

export function drawTrajectory(canvas,result,currentTime,{lang='en',envelope=null}={}){
  if(!canvas||!result?.time?.length)return null;
  const {ctx,width:canvasWidth,height}=surface(canvas,210);
  const cn=lang==='zh',left=42,right=Math.max(43,canvasWidth-15),top=27,bottom=Math.max(45,height-29);
  const width=right-left,startTime=result.time[0],endTime=result.time.at(-1);
  const playTime=clamp(finite(currentTime)?currentTime:startTime,startTime,endTime);
  const time=result.time,values=result.signals?.map??[],gaps=missingRanges(result);
  const candidates=values.filter(finite);
  if(Array.isArray(envelope))for(const member of envelope)for(const value of member?.signals?.map??[])if(finite(value))candidates.push(value);
  candidates.push(65);
  let minimum=Infinity,maximum=-Infinity;
  for(const value of candidates){if(value<minimum)minimum=value;if(value>maximum)maximum=value;}
  const step=niceStep(Math.max(40,maximum-minimum+18));
  minimum=Math.max(0,Math.floor((minimum-8)/step)*step);maximum=Math.ceil((maximum+8)/step)*step;
  if(maximum-minimum<40)maximum=minimum+40;
  const xOf=t=>left+(t-startTime)/Math.max(1,endTime-startTime)*width;
  const yOf=value=>bottom-(value-minimum)/(maximum-minimum)*(bottom-top);
  const playX=xOf(playTime);
  ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvasWidth,height);
  ctx.fillStyle='#f8fbfb';ctx.fillRect(playX,top,Math.max(0,right-playX),bottom-top);
  ctx.font=`9px ${font}`;ctx.textBaseline='middle';ctx.textAlign='right';
  for(let y=minimum;y<=maximum+1e-8;y+=step){
    const py=yOf(y);ctx.strokeStyle='#e9eff1';ctx.lineWidth=0.7;ctx.beginPath();ctx.moveTo(left,py);ctx.lineTo(right,py);ctx.stroke();
    ctx.fillStyle='#8e9fa8';ctx.fillText(String(Math.round(y*10)/10),left-10,py);
  }
  const xStep=niceStep((endTime-startTime)/60,5);
  ctx.textAlign='center';
  for(let minutes=Math.ceil(startTime/60/xStep)*xStep;minutes<=endTime/60+1e-8;minutes+=xStep){
    const px=xOf(minutes*60);ctx.strokeStyle='#f0f4f5';ctx.beginPath();ctx.moveTo(px,top);ctx.lineTo(px,bottom);ctx.stroke();
    ctx.fillStyle='#8e9fa8';ctx.fillText(`${Number(minutes.toFixed(2))}`,px,bottom+13);
  }
  ctx.font=`8px ${font}`;ctx.textAlign='left';ctx.fillStyle='#8c9ca4';ctx.fillText('mmHg',3,top-10);
  ctx.textAlign='right';ctx.fillText(cn?'分钟':'min',right,bottom+25);

  // An envelope is the min/max of supplied parameter sweeps, never a confidence interval.
  if(Array.isArray(envelope)&&envelope.length>=2){
    const upper=[],lower=[];
    for(const t of time){
      if(t<playTime)continue;
      const samples=envelope.map(member=>sampleSeries(member,t)).filter(finite);
      if(samples.length<2||inGap(t,gaps)){upper.push(null);lower.push(null);continue;}
      upper.push([xOf(t),yOf(Math.max(...samples))]);lower.push([xOf(t),yOf(Math.min(...samples))]);
    }
    let run=[];
    const fillRun=()=>{
      if(run.length<2){run=[];return;}
      ctx.beginPath();ctx.moveTo(...upper[run[0]]);for(const i of run.slice(1))ctx.lineTo(...upper[i]);
      for(const i of [...run].reverse())ctx.lineTo(...lower[i]);ctx.closePath();ctx.fillStyle='rgba(51,143,151,0.12)';ctx.fill();run=[];
    };
    for(let i=0;i<upper.length;i++){if(upper[i])run.push(i);else fillRun();}fillRun();
  }

  const referenceY=yOf(65);
  ctx.save();ctx.setLineDash([3,4]);ctx.lineWidth=0.8;ctx.strokeStyle='#c7aa72';ctx.beginPath();ctx.moveTo(left,referenceY);ctx.lineTo(right,referenceY);ctx.stroke();ctx.restore();
  const refLabel=cn?'示例参考线 · 65':'Demo reference · 65';ctx.font=`8px ${font}`;ctx.textAlign='right';
  const refWidth=ctx.measureText(refLabel).width;ctx.fillStyle='rgba(255,255,255,0.92)';ctx.fillRect(right-refWidth-6,referenceY-13,refWidth+6,11);ctx.fillStyle='#a58b5c';ctx.fillText(refLabel,right-2,referenceY-7);

  for(const [a,b]of gaps){
    const x1=xOf(clamp(a,startTime,endTime)),x2=xOf(clamp(Math.min(b,playTime),startTime,endTime));
    if(x2>x1){hatch(ctx,x1,top,x2-x1,bottom-top);if(x2-x1>35){ctx.font=`8px ${font}`;ctx.fillStyle='#8a9ba3';ctx.textAlign='center';ctx.fillText(cn?'ABP 缺失':'ABP gap',(x1+x2)/2,top+10);}}
  }
  const drawLine=(clipLeft,clipRight,dashed)=>{
    if(clipRight<=clipLeft)return;
    ctx.save();ctx.beginPath();ctx.rect(clipLeft,top,clipRight-clipLeft,bottom-top);ctx.clip();
    ctx.setLineDash(dashed?[5,4]:[]);ctx.strokeStyle=dashed?'#6cabb2':'#087f8c';ctx.lineWidth=dashed?1.8:2.1;ctx.beginPath();let connected=false;
    for(let i=0;i<time.length;i++){
      if(!finite(values[i])||inGap(time[i],gaps)){connected=false;continue;}
      if(i>0&&crossesGap(time[i-1],time[i],gaps))connected=false;
      const x=xOf(time[i]),y=yOf(values[i]);if(connected)ctx.lineTo(x,y);else ctx.moveTo(x,y);connected=true;
    }
    ctx.stroke();ctx.restore();
  };
  drawLine(left,playX,false);drawLine(playX,right,true);

  ctx.save();ctx.setLineDash([2,3]);ctx.strokeStyle='#70a4aa';ctx.lineWidth=0.9;ctx.beginPath();ctx.moveTo(playX,top-2);ctx.lineTo(playX,bottom);ctx.stroke();ctx.restore();
  const current=sampleSeries(result,playTime);
  if(finite(current)&&!inGap(playTime,gaps)){
    ctx.beginPath();ctx.arc(playX,yOf(current),5,0,Math.PI*2);ctx.fillStyle='#fff';ctx.fill();
    ctx.beginPath();ctx.arc(playX,yOf(current),3,0,Math.PI*2);ctx.fillStyle='#087f8c';ctx.fill();
  }
  const minute=Math.floor(playTime/60),second=Math.floor(playTime%60);
  const pill=`${String(minute).padStart(2,'0')}:${String(second).padStart(2,'0')}`;
  ctx.font=`600 8px ${font}`;const pillWidth=ctx.measureText(pill).width+12;
  const pillX=clamp(playX-pillWidth/2,left,right-pillWidth);
  ctx.fillStyle='#edf6f5';ctx.beginPath();ctx.roundRect(pillX,5,pillWidth,15,4);ctx.fill();ctx.textAlign='center';ctx.fillStyle='#477e83';ctx.fillText(pill,pillX+pillWidth/2,12.5);
  return {left,right,width,startTime,endTime};
}

/** The returned SVG contains numeric coordinates and a sanitized CSS color only. */
export function sparkline(values,color='#087f8c'){
  const safeColor=typeof color==='string'&&/^(#[0-9a-f]{3,8}|[a-z]{1,20})$/i.test(color)?color:'#087f8c';
  const data=Array.isArray(values)?values.slice(0,20000):[],valid=data.filter(finite);
  if(!valid.length)return '<svg viewBox="0 0 112 32" aria-hidden="true"><path d="M 1 16 L 111 16" fill="none" stroke="#dbe5e8" stroke-dasharray="3 4"/></svg>';
  let lo=Math.min(...valid),hi=Math.max(...valid);if(hi-lo<1e-8){lo-=1;hi+=1;}
  const commands=[];let connected=false;
  // Preserve null gaps and keep enough precision for tiny inline plots.
  for(let i=0;i<data.length;i++){
    if(!finite(data[i])){connected=false;continue;}
    const x=(1+110*i/Math.max(1,data.length-1)).toFixed(2),y=(27-22*(data[i]-lo)/(hi-lo)).toFixed(2);
    commands.push(`${connected?'L':'M'} ${x} ${y}`);connected=true;
  }
  return `<svg viewBox="0 0 112 32" aria-hidden="true" focusable="false"><path d="${commands.join(' ')}" fill="none" stroke="${safeColor}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
