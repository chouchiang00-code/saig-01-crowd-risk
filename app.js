'use strict';
const $=id=>document.getElementById(id), $all=q=>[...document.querySelectorAll(q)], txt=(id,v)=>$(id).textContent=v;
const levels=[10,25,50], labels=['蓝色 · 低','黄色 · 关注','橙色 · 较高','红色 · 高'];
const colors=[['#1958ae','#e7f1ff'],['#816200','#fff4c0'],['#aa4700','#ffebd7'],['#bd283b','#ffe7ec']];
const stage=$('stage'), ctx=stage.getContext('2d'), clamp=x=>Math.min(1,Math.max(x,0));
let meta, snapshots=[], queue=[], frames=[], pos=0, epoch=0, running=false, inflight=false, mode='box', tool='', draft=[], drag=null, polygon=[], gate=defaultLine(), review=null, pending, density=0, result, timer, duplicates=0;
function defaultLine(){return [[.5,.9],[.5,.12]]}
function current(){return frames[pos]}
function seq(){return queue.length>1}
function toast(s){txt('toast',s);$('toast').hidden=false;clearTimeout(timer);timer=setTimeout(()=>$('toast').hidden=true,2600)}
function error(e){txt('error',e.message||e);$('alert').hidden=false}
function pause(){running=false;txt('play',pos===frames.length-1&&frames.length+duplicates>=queue.length?'从头回看':'继续')}
async function request(url,body,blob=false){
  let response;
  try{ response=await fetch(url,body?{method:'POST',body}:{}); }catch{throw Error('本地服务未连接，请检查启动窗口后重试。')}
  if(!response.ok)throw Error((await response.json()).error||'处理失败，请重试。');
  return blob?response.blob():response.json();
}
const record=answer=>{meta.logs.unshift(answer);meta.logs=meta.logs.slice(0,100);txt('total',meta.logs.length)};
function setLevels(a){a.forEach((v,i)=>$('l'+i).value=v);levels.splice(0,3,...a)}
async function boot(){
  try{
    meta=await request('/meta');setLevels(meta.levels);
    txt('device','本机离线 · '+(meta.model.startsWith('YOLOX-')?meta.model:'YOLOX-S')+' 已加载 / '+(meta.device==='Dml'?'DirectML':meta.device));
    txt('total',meta.logs.length);
    if(meta.scenes.Sun){
      const b=document.createElement('button');b.textContent='晴天街区 · 8 秒快测';b.className='primary';
      b.onclick=()=>{$('groups').close();example('Sun',true,true)};$('scenes').append(b);
    }
    for(let key of Object.keys(meta.scenes).sort().reverse()){
      let b=document.createElement('button');b.textContent=(key==='Sun'?'完整街区':key==='Snow'?'雪天路口':'本机样例')+' · '+meta.scenes[key].length/((key==='Demo')?2.5:25)+' 秒';
      b.onclick=()=>{$('groups').close();example(key,true)};$('scenes').append(b);
    }
    if(!Object.keys(meta.scenes).length){
      $('demo').hidden=true;
      txt('scenes','未配置本地样例。请在下方选择同一场景的连续图片。');
    }
    clear();if(Object.keys(meta.scenes).length)example('Sun',false);
  }catch(e){error(e)}
}
function clear(){
  epoch++;pause();running=false;inflight=false;pending=null;
  frames.forEach(f=>f.img.close());frames=[];queue=[];pos=duplicates=0;
  polygon=[];draft=[];tool='';drag=null;gate=defaultLine();snapshots=[];review=null;
  $('playback').hidden=$('alert').hidden=$('gates').hidden=$('legend').hidden=$('badge').hidden=stage.hidden=true;
  $('bar').style.width='0';$('empty').hidden=false;
  txt('picture','图片预览');txt('elapsed','等待处理');txt('details','本机处理 · 不做人脸识别和身份比对');txt('risk','等待图片');
  $('risk').removeAttribute('style');['count','density','entry','exit','future'].forEach(i=>txt(i,'—'));
  txt('range','单张图片');txt('countTitle','全图人数');txt('area','全图 100%');
  $all('#scale span').forEach(s=>s.classList.remove('live'));
  $('chart').hidden=true;$('lack').hidden=false;txt('lack','数据不足，请导入同场景带时间信息的连续图片。');
  txt('method','过线统计限当前图组。短时趋势用于辅助研判，不自动处置。');
  controls();
}
function example(key,many,quick=false){
  if(!meta)return location.reload();
  if(!meta.scenes[key])key=Object.keys(meta.scenes)[0];
  if(!key)return error('未找到本地样例，请指定 SAIG_DATA_ROOT 或导入图片。');
  const list=meta.scenes[key].map((t,i)=>({url:'/sample?scene='+key+'&frame='+i,source:'CrowdSim2 · '+key,t}));
  start(many?list.filter((v,i)=>key==='Demo'||i%10===0).slice(0,quick?20:75):list.slice(0,1));
}
function start(items){
  clear();queue=items;
  if(!items.length)return;
  running=true;txt('play','暂停');txt('picture','正在分析图片…');processNext(epoch);
}
async function processNext(token){
  const index=frames.length+duplicates, item=queue[index];
  if(inflight||!item||!running||token!==epoch)return;
  const startTime=performance.now();
  inflight=true;pending=item;
  let img;
  try{
    $('alert').hidden=true;
    txt('elapsed','处理中 '+(index+1)+' / '+queue.length);
    let file=item.file||await request(item.url,null,true);
    if(file.size>20971520)throw Error('请使用不超过 20 MB 的图片。');
    const reply=await request('/infer',file);
    if(token!==epoch)return;
    if(frames.some(f=>f.sha===reply.sha)){duplicates++;toast('已跳过内容相同的重复帧')}
    else {
      const r=Math.min(1,(seq()?1100:1800)/Math.max(...reply.size));img=await createImageBitmap(file,{resizeWidth:Math.max(1,Math.round(reply.size[0]*r)),resizeHeight:Math.max(1,Math.round(reply.size[1]*r))});
      if(token!==epoch){img.close();return}
      frames.push({...item,...reply,img,idx:index});pos=frames.length-1;
      review=null; render();
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      if(token!==epoch)return;
      frames.at(-1).total=Math.round(performance.now()-startTime);
    }
    $('bar').style.width=((index+1)/queue.length*100)+'%';
    pending=null;inflight=false;timing();
    if(index+1>=queue.length)pause();
    else if(running)processNext(token);
  }catch(e){
    if(token!==epoch)return;
    inflight=false;pause();txt('elapsed','处理失败 · 第 '+(index+1)+' 张');if(!current())txt('picture','请更换图片或重试');error(e);
  }
}
function timing(){
  const f=current();if(!f)return;
  txt('elapsed',(f.backend==='CPU 回退'?'显卡异常 · CPU 回退 · ':'')+(f.total===undefined?'正在绘制…':'显示耗时 '+f.total+' ms'));
  const t=f.time;
  txt('details',(f.backend||meta.device)+' · 解码 '+t.decode+' ms　预处理 '+t.prep+' ms　推理 '+t.infer+' ms　后处理 '+t.post+' ms　服务端 '+t.server+' ms　·　模型加载 '+meta.load+' ms　预热 '+meta.warm+' ms　·　'+f.passes+' 路检测　置信阈值 '+f.threshold+'　NMS '+f.iou+'　·　图像摘要 '+f.sha.slice(0,12));
}
function controls(){
  const active=!!current();
  $('draw').classList.toggle('active',tool==='area');$('gate').classList.toggle('active',tool==='gate');
  txt('draw',tool==='area'?'取消绘制':'绘制选区');txt('gate',tool==='gate'?'取消画线':'画出入口');
  $('finish').hidden=tool!=='area';$('finish').disabled=draft.length<3;
  $('undo').disabled=tool?!draft.length:!snapshots.length;
  ['draw','all','gate','reverse'].forEach(id=>$(id).disabled=!active);
  $all('#review button').forEach(b=>b.disabled=!active||!!tool);
  txt('reviewState',review||'待复核');stage.classList.toggle('edit',!!tool);
  txt('hint',tool==='area'?'依次点击至少三个顶点，再按「闭合选区」。Esc 取消。':tool==='gate'?'依次点击出入口线两端，箭头所指为进入方向。':seq()?'箭头为进入方向，进出按整条线统计。可拖动端点调整，选区只作用于人数与趋势。':'按检测框底边中点计数，边界计入。可拖动顶点调整选区。');
}
function render(){
  controls();const f=current();if(!f)return;
  const part=Logic.area(polygon),boxes=f.boxes.filter(b=>Logic.inside(Logic.foot(b),polygon));
  density=+(boxes.length/part).toFixed(4);
  const grade=Logic.grade(density,levels);
  txt('picture',f.file?f.file.name:f.source+'　'+f.t.toFixed(2)+' 秒');$('picture').title=$('picture').textContent;
  $('empty').hidden=true;stage.hidden=false;$('badge').hidden=false;txt('badge',f.file?f.source:'合成图 · CrowdSim2');$('gates').hidden=$('playback').hidden=!seq();
  txt('area',polygon.length?'选区 '+(part*100).toFixed(1)+'%':'全图 100%');
  txt('countTitle',polygon.length?'选区人数 · 全图 '+f.boxes.length:'全图人数');
  txt('count',boxes.length);txt('density',density);$('density').style.fontSize=String(density).length>6?'19px':'';txt('risk',labels[grade]);
  $('risk').style.color=colors[grade][0];$('risk').style.background=colors[grade][1];
  $all('#scale span').forEach((s,i)=>s.classList.toggle('live',i===grade));
  txt('explain','相对密度 = '+boxes.length+' 人 ÷ '+(part*100).toFixed(1)+'% 画幅面积');
  $('seek').max=frames.length-1;$('seek').value=pos;
  txt('pos',(f.idx+1)+'/'+queue.length+' · '+f.t.toFixed(2)+'s');
  $('back').disabled=pos===0;$('next').disabled=pos+1===frames.length&&f.idx+1>=queue.length;
  result=Logic.series(frames.slice(0,pos+1),polygon,gate);
  if(seq()){
    txt('entry',result.entry);txt('exit',result.exit);txt('future',result.future.at(-1)?.n??'—');
    txt('range','已观测 '+result.span.toFixed(1)+' 秒 · '+result.counts.length+' 张'+(duplicates?' · 去重 '+duplicates:''));
    txt('method','按相邻帧匿名位置过线计数 · 近 60 秒线性斜率衰减外推，变幅限 ±30%（至少 2 人）。观测短，10 分钟估计只供参考。');
    chart();
  }
  paint();timing();
}
function chart(){
  const c=$('chart'),g=c.getContext('2d'),w=$('chartbox').clientWidth;
  if(!result?.future.length){
    c.hidden=true; $('lack').hidden=false;txt('lack','数据不足，至少需 6 张且覆盖 5 秒。');return;
  }
  c.hidden=false;$('lack').hidden=true;c.width=w*2;c.height=204;g.scale(2,2);
  const pivot=w*.53, data=result.counts, pred=result.future, max=Math.max(1,...data.concat(pred).map(p=>p.n));
  g.fillStyle='#e2f3f0';g.fillRect(pivot,0,w-pivot,102);
  g.strokeStyle='#a7babf';g.setLineDash([4,4]);g.beginPath();g.moveTo(pivot,0);g.lineTo(pivot,102);g.stroke();
  for(const [points,x1,x2,color] of [[data,15,pivot,'#1f62be'],[pred,pivot,w-16,'#047969']]){
    g.strokeStyle=g.fillStyle=color;g.lineWidth=2.2;g.setLineDash(points===data?[]:[5,3]);g.beginPath();
    points.forEach((p,i)=>g.lineTo(x1+(p.t-points[0].t)/(points.at(-1).t-points[0].t)*(x2-x1),76-p.n/max*49));g.stroke();
    g.font='12px Microsoft YaHei';g.fillText(points===data?'历史 · 峰值 '+Math.max(...data.map(p=>p.n))+' 人':'预测 · '+points.at(-1).n+' 人',x1+6,17);
  }
  g.fillStyle='#506879';g.fillText('0 秒',12,95);g.fillText('当前',pivot-12,95);g.fillText('+10 分钟',w-66,95)
}
function paint(){
 const f=current();if(!f)return;
 const w=stage.width=f.img.width,h=stage.height=f.img.height;
 const d=Math.max(.65,w/800,h/500), xy=p=>[p[0]*w,p[1]*h];
 ctx.drawImage(f.img,0,0);
 function path(a,closed=false){
   ctx.beginPath();a.forEach(p=>ctx.lineTo(...xy(p)));if(closed)ctx.closePath();
 }
 function node(p,c){
   ctx.beginPath();ctx.arc(...xy(p),4.4*d,0,2*Math.PI);ctx.fillStyle=c;ctx.fill();ctx.lineWidth=1.4*d;ctx.strokeStyle='white';ctx.stroke();
 }
 if(polygon.length){
   path(polygon,true);ctx.rect(0,0,w,h);ctx.fillStyle='#03192991';ctx.fill('evenodd');
 }
 $('legend').hidden=mode!=='heat';
 const subset=f.boxes.filter(b=>Logic.inside(Logic.foot(b),polygon));
 if(mode==='box')for(const b of subset){
   const [x,y,u,v]=b;
   ctx.lineWidth=1.7*d;ctx.strokeStyle='#51ffd8';ctx.strokeRect(x*w,y*h,(u-x)*w,(v-y)*h);ctx.beginPath();ctx.arc(...xy(Logic.foot(b)),2.7*d,0,Math.PI*2);ctx.fillStyle='#fff';ctx.fill();
 }
 if(mode==='heat'&&subset.length){
   ctx.save();if(polygon.length){path(polygon,true);ctx.clip()}
   const layer=document.createElement('canvas');layer.width=320;layer.height=Math.max(10,Math.round(320*h/w));
   const g=layer.getContext('2d'),r=.092*Math.min(layer.width,layer.height);
   for(const b of subset){
     const x=(b[0]+b[2])/2*layer.width,y=(b[1]*.35+b[3]*.65)*layer.height;
     const grad=g.createRadialGradient(x,y,0,x,y,r);grad.addColorStop(0,'#0009');grad.addColorStop(1,'#0000');g.fillStyle=grad;g.fillRect(x-r,y-r,2*r,2*r);
   }
   const heat=g.getImageData(0,0,layer.width,layer.height),pix=heat.data;
   const ramp=[[19,119,255],[15,248,220],[255,221,57],[255,43,33]];
   for(let i=0;i<pix.length;i+=4){
     let t=Math.min(2.999,pix[i+3]/220*3),j=Math.floor(t);
     for(let k=0;k<3;k++)pix[i+k]=ramp[j][k]*(1-t+j)+ramp[j+1][k]*(t-j);
     pix[i+3]=Math.min(215,pix[i+3]*1.6)
   }
   g.putImageData(heat,0,0);ctx.drawImage(layer,0,0,w,h);ctx.restore();
 }
 for(const [a,color,close] of [[polygon,'#30f3cf',true],[seq()?gate:[],'#ffdd52',false],[draft,'#fff',false]]){
   if(!a.length)continue;
   path(a,close);ctx.strokeStyle='#091a2899';ctx.lineWidth=4*d;ctx.stroke();ctx.strokeStyle=color;ctx.lineWidth=2*d;ctx.stroke();a.forEach(p=>node(p,color));
 }
 if(seq()){
   const [[x,y],[u,v]]=gate.map(xy);ctx.save();ctx.translate((x+u)/2,(y+v)/2);ctx.rotate(Math.atan2(v-y,u-x)+Math.PI/2);ctx.scale(d,d);
   ctx.fillStyle='#ffdd52';ctx.beginPath();ctx.moveTo(0,-3);ctx.lineTo(17,-3);ctx.lineTo(17,-9);ctx.lineTo(30,0);ctx.lineTo(17,9);ctx.lineTo(17,3);ctx.lineTo(0,3);ctx.fill();ctx.restore();
 }
}

const remember=()=>snapshots.push(structuredClone({polygon,gate}));
function changeTool(t=''){
 pause();tool=tool===t?'':t;draft=[];drag=null;render();
}
function pt(e){const r=stage.getBoundingClientRect();return [clamp((e.clientX-r.left)/r.width),clamp((e.clientY-r.top)/r.height)]}
const distance=(a,b)=>Math.hypot((a[0]-b[0])*stage.clientWidth,(a[1]-b[1])*stage.clientHeight);
stage.onpointerdown=e=>{
 if(!current())return;
 const p=pt(e);pause();
 if(tool){
    if(tool==='gate'&&draft.length&&distance(draft[0],p)<14)return toast('两个端点距离过近');
    if(tool==='area'&&draft.length>2&&distance(draft[0],p)<10)return $('finish').click();
    draft.push(p);
    if(tool==='gate'&&draft.length===2){remember();gate=draft;review=null;changeTool()}
    else{controls();paint()}
    return;
 }
 for(const obj of [polygon,...(seq()?[gate]:[])]){
   let i=obj.findIndex(q=>distance(p,q)<13);
   if(i>=0){remember();drag={obj,i};stage.setPointerCapture(e.pointerId);return}
 }
};
stage.onpointermove=e=>{
 if(!drag){if(mode==='box'&&current()){const [x,y]=pt(e),b=current().boxes.find(b=>x>=b[0]&&x<=b[2]&&y>=b[1]&&y<=b[3]);stage.title=b?'候选行人 · 加权置信度 '+(b[4]*100).toFixed(1)+'%':''}else stage.title='';return}
 const p=pt(e),{obj,i}=drag,old=obj[i];obj[i]=p;
 if((obj===polygon&&!Logic.valid(obj))||(obj===gate&&distance(...gate)<14)){obj[i]=old;return}
 review=null;render();
};
stage.onpointerup=stage.onpointercancel=()=>drag=null;
$('draw').onclick=()=>changeTool('area');$('gate').onclick=()=>changeTool('gate');
$('finish').onclick=()=>{
 if(!Logic.valid(draft))return toast('请绘制不交叉且占画幅至少 0.1% 的多边形。');
 remember();polygon=draft;review=null;changeTool();
};
$('all').onclick=()=>{remember();polygon=[];review=null;changeTool()};
$('reverse').onclick=()=>{remember();gate.reverse();review=null;changeTool()};
$('undo').onclick=()=>{
 if(tool)draft.pop();
 else if(snapshots.length){({polygon,gate}=snapshots.pop());review=null}
 render()
};
window.addEventListener('resize',()=>{if(seq()&&current())chart()});
window.onkeydown=e=>{if(e.key==='Escape'&&tool)changeTool();if(e.key==='Enter'&&tool==='area')$('finish').click()};
for(const b of $all('[data-mode]'))b.onclick=()=>{
 mode=b.dataset.mode;$all('[data-mode]').forEach(m=>m.classList.toggle('chosen',m===b));paint();
};
$('upload').onclick=()=>$('file').click();
$('file').onchange=e=>{if(e.target.files.length)start([{file:e.target.files[0],source:'本地导入',t:0}]);e.target.value=''};
$('drop').ondragover=e=>{e.preventDefault();$('drop').classList.add('hover')};
$('drop').ondragleave=()=>$('drop').classList.remove('hover');
$('drop').ondrop=e=>{
 e.preventDefault();$('drop').classList.remove('hover');
 if(e.dataTransfer.files.length!==1)return error('仅支持拖入一张图片，图组请使用「连续图片」。');
 start([{file:e.dataTransfer.files[0],source:'本地拖入',t:0}])
};
$('clear').onclick=clear;$('demo').onclick=()=>example('Sun',false);
$('group').onclick=()=>{pause();$('groups').showModal()};
$('selectMany').onclick=()=>{
 let step=Number($('step').value);
 if(!(step>=.01&&step<=5)){$('step').setCustomValidity('请输入 0.01 至 5 秒的真实间隔');$('step').reportValidity();return}
 $('many').click();
};
$('step').oninput=()=>$('step').setCustomValidity('');
$('many').onchange=e=>{
 let files=[...e.target.files].sort((a,b)=>a.name.localeCompare(b.name,'zh-CN',{numeric:true}));
 e.target.value='';$('groups').close();if(!files.length)return;
 if(files.length<2||files.length>150)return error('单组支持 2 至 150 张图片。');
 start(files.map((file,i)=>({file,t:i*Number($('step').value),source:'本地等距图组'})))
};
for(const b of $all('[data-close]'))b.onclick=()=>b.closest('dialog').close();
function jump(i){pause();pos=Math.max(0,Math.min(i,frames.length-1));review=null;render()}
$('seek').oninput=e=>jump(+e.target.value);
$('back').onclick=()=>jump(pos-1);
$('next').onclick=()=>{
 if(pos+1<frames.length)return jump(pos+1);
 if(inflight)return;running=true;processNext(epoch);pause();
};
$('play').onclick=async()=>{
 if(running)return pause();
 if(tool)changeTool();
 if(pos===frames.length-1&&frames.length+duplicates===queue.length)pos=-1;
 running=true;txt('play','暂停');
 const token=epoch;
 while(token===epoch&&running&&pos+1<frames.length){
   pos++;review=null;render();await new Promise(r=>setTimeout(r,260));
 }
 if(!running||token!==epoch)return;
 if(frames.length+duplicates===queue.length)pause();else processNext(token);
};
$('dismiss').onclick=()=>$('alert').hidden=true;
$('retry').onclick=()=>{if(!meta)return location.reload();if(pending){running=true;processNext(epoch)}else $('upload').click()};
function inputs(){
 const a=[0,1,2].map(i=>Number($('l'+i).value));
 if(!a.every((n,i)=>n>(a[i-1]||0)&&n<=100000)){
    txt('levelNote','无效，仍按 '+levels.join(' / ')+' 判级');$('save').disabled=true;return false;
 }
 $('save').disabled=false;levels.splice(0,3,...a);txt('levelNote','已预览 · 保存后重启保留');review=null;render();return true;
}
$all('#inputs input').forEach(i=>i.oninput=inputs);
$('save').onclick=async()=>{
 if(!inputs())return;
 try{meta.levels=await request('/levels',JSON.stringify(levels));txt('levelNote','已保存 · 等值进入高一级');toast('密度阈值已保存在本机')}
 catch(e){error(e)}
};
$('defaults').onclick=()=>{setLevels([10,25,50]);inputs()};
$('reset').onclick=()=>{setLevels(meta?.levels||[10,25,50]);$('save').disabled=false;txt('levelNote','严格递增 · 等值进入高一级');document.querySelector('[data-mode="box"]').click();if(meta && Object.keys(meta.scenes).length)example('Sun',false);else clear()};
$all('#review button').forEach(b=>b.onclick=async()=>{
 pause();let f=current();if(!f)return;
 try{
   const data=await request('/review',JSON.stringify({status:b.dataset.status,source:f.source,sha:f.sha,risk:$('risk').textContent,count:Number($('count').textContent),density,levels,polygon,stamp:f.t,entry:seq()?result.entry:null,exit:seq()?result.exit:null}));
   if(current()===f){review=data.status;controls()}
   record(data);toast('已记录复核结果 · '+data.id);
 }catch(e){error(e)}
});
$('history').onclick=async()=>{
 pause();
 try{meta.logs=(await request('/meta')).logs;txt('total',meta.logs.length)}catch(e){error(e)}
 $('rows').replaceChildren();
 if(!meta.logs.length)txt('rows','本机暂无复核记录。');
 for(const r of meta.logs){
    const div=document.createElement('div'),s=document.createElement('small');
    div.textContent=r.status+' · '+r.risk+' · '+r.count+' 人　'+r.at.replace('T',' ');
    s.textContent=r.source+' / '+r.stamp+' 秒 · 图像 '+r.sha.slice(0,12)+' · 记录 '+r.id;
    div.append(document.createElement('br'),s);$('rows').append(div);
 }
 $('records').showModal();
};
boot();
