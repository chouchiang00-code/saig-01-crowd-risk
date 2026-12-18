'use strict';
const Logic = (() => {
 const foot = b=>[(b[0]+b[2])/2,b[3]];
 const area = a=>a.length<3?1:Math.abs(a.reduce((s,[x,y],i)=>{const [u,v]=a[(i+1)%a.length];return s+x*v-y*u},0))/2;
 const cross=([x,y],[u,v],[a,b])=>(u-x)*(b-y)-(v-y)*(a-x);
 const on=(a,b,c)=>Math.abs(cross(a,b,c))<1e-9&&c.every((x,i)=>x>=Math.min(a[i],b[i])-1e-9&&x<=Math.max(a[i],b[i])+1e-9);
 function inside(p,a){
   if(a.length<3)return true;
   let yes=false;
   for(let i=0,j=a.length-1;i<a.length;j=i++){
      if(on(a[j],a[i],p))return true;
      if((a[i][1]>p[1])!==(a[j][1]>p[1]) && p[0]<(a[j][0]-a[i][0])*(p[1]-a[i][1])/(a[j][1]-a[i][1])+a[i][0])yes=!yes;
   }
   return yes;
 }
 function cut(a,b,c,d){
    if(on(a,b,c)||on(a,b,d)||on(c,d,a)||on(c,d,b))return true;
    return cross(a,b,c)*cross(a,b,d)<0&&cross(c,d,a)*cross(c,d,b)<0;
 }
 function valid(a){
    if(a.length<3||area(a)<.001)return false;
    for(let i=0;i<a.length;i++){
      let k=(i+1)%a.length;
      if(Math.hypot(...a[i].map((x,d)=>x-a[k][d]))<.003)return false;
      for(let j=i+2;j<a.length;j++){
        let l=(j+1)%a.length;
        if(l!==i&&cut(a[i],a[k],a[j],a[l]))return false;
      }
    }return true;
 }
 const grade=(density,l)=>l.filter(v=>density>=v).length;
 function series(frames,polygon,line){
    const counts=[],hits=[],hashes=new Set();
    let entry=0,exit=0,tracks=[],last=-Infinity;
    const [a,b]=line,len=Math.hypot(b[0]-a[0],b[1]-a[1]);
    for(const f of frames){
       if(hashes.has(f.sha)||f.t<=last)continue;
       if(f.t-last>5)tracks=[];
       hashes.add(f.sha);last=f.t;
       let count=0,points=f.boxes.map(box=>{
          const p=foot(box),h=box[3]-box[1],dist=cross(a,b,p)/len;
          if(inside(p,polygon))count++;
          const side=Math.abs(dist)<Math.max(.005,.04*h)?0:Math.sign(dist);
          return {p,h,t:f.t,side,anchor:p};
       });
       counts.push({t:f.t,n:count});
       tracks=tracks.filter(k=>f.t-k.t<=2);
       const possible=[];
       for(const k of tracks)for(const q of points){
          let dt=f.t-k.t,h=Math.max(k.h,q.h),r=Math.abs(Math.log(k.h/q.h));
          const d=Math.hypot(k.p[0]-q.p[0],k.p[1]-q.p[1]);
          if(r<.7 && d<Math.min(.28,.014+.15*h+Math.min(1,dt)*h*.95)) possible.push([d/(h+.03)+.25*r+.08*dt,k,q]);
       }
       const matched=new Set();
       for(let [,k,q] of possible.sort((a,b)=>a[0]-b[0])){
          if(matched.has(k)||matched.has(q))continue;
          matched.add(k); matched.add(q);
          if(!q.side){q.side=k.side;q.anchor=k.anchor;continue}
          if(k.side&&q.side!==k.side&&cut(a,b,k.anchor,q.p)){
             const dir=q.side>0?'进':'出';
             if(q.side>0)entry++;else exit++;
             hits.push({t:q.t,dir});
          }
       }
       tracks=points.concat(tracks.filter(k=>!matched.has(k)));
    }
    const span=counts.length?counts.at(-1).t-counts[0].t:0;
    const future=[];
    if(counts.length>=6&&span>=5){
      const end=counts.at(-1);
      const recent=counts.filter(c=>end.t-c.t<=60);
      const mean=key=>recent.reduce((s,p)=>s+p[key],0)/recent.length;
      const x=mean('t'),y=mean('n');
      const slope=recent.reduce((s,p)=>s+(p.t-x)*(p.n-y),0)/Math.max(1,recent.reduce((s,p)=>s+(p.t-x)**2,0));
      // 仅采用截至当前帧的回归斜率。按实际观测长度衰减，限制短时噪声对十分钟外推的影响。
      const limit=Math.max(2,end.n*.3),tau=Math.min(90,span/2);
      const delta=Math.max(-limit,Math.min(limit,slope*tau));
      for(let sec=0;sec<=600;sec+=30)future.push({t:end.t+sec,n:Math.max(0,Math.round(end.n+delta*(1-Math.exp(-sec/tau))))});
    }
    return {entry,exit,hits,counts,future,span};
 }
 return {area,valid,foot,inside,grade,series};
})();
if(typeof module!=='undefined') module.exports=Logic;
