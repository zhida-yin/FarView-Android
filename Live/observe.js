// All rectangles and tap locations are normalized to the full, oriented image.
window.Observe = (() => {
  'use strict';
  const palette = {
    '白色':'#f3f1ea','灰色':'#939998','黑色':'#202525','红色':'#d45a4f','橙色':'#ef9946',
    '棕色':'#956142','黄色':'#f1d564','绿色':'#75a860','青色':'#5abcb1','蓝色':'#619eda',
    '紫色':'#996bb9','粉色':'#df90ac'
  };
  const clamp = (x,a,b) => Math.min(b,Math.max(a,x));
  function swatch(r,g,b) {
    const hi = Math.max(r,g,b), lo = Math.min(r,g,b), delta=hi-lo;
    if (hi < 48) return '黑色';
    if (delta / hi < .16 || delta < 18) {
      if (lo > 187) return '白色';
      return hi < 72 ? '黑色' : '灰色';
    }
    const h = ((hi===r ? (g-b)/delta : hi===g ? 2+(b-r)/delta : 4+(r-g)/delta)*60+360)%360;
    if (h<14 || h>=345) return hi>175 && lo/hi>.45?'粉色':'红色';
    if (h<43) return hi<168?'棕色':'橙色';
    if (h<68) return '黄色';
    if (h<166) return '绿色';
    if (h<196) return '青色';
    if (h<254) return '蓝色';
    if (h<315) return '紫色';
    return '粉色';
  }

  // Use the same centre, axes and aspect ratio for the displayed ring and
  // the colour sample. A tall object should not include a wide strip of sky.
  const ring=window.FocusRing.bounds;

  function patch(canvas,t){
    const {cx,cy,rx,ry}=ring(t,canvas.width,canvas.height);
    const crop=document.createElement('canvas');
    crop.width=crop.height=40;
    const ctx=crop.getContext('2d',{willReadFrequently:true});
    // The visible ellipse maps to a disk of radius 15 in the patch.
    const dx=rx*20/15,dy=ry*20/15;
    ctx.drawImage(canvas,cx-dx,cy-dy,dx*2,dy*2,0,0,40,40);
    return ctx.getImageData(0,0,40,40).data;
  }
  function sample(canvas,t){
    const d=patch(canvas,t),bins={};
    let n=0,light=0,vivid=0;
    for(let y=13;y<27;y++)for(let x=13;x<27;x++){
      const i=4*(y*40+x);
      if((x-19.5)**2+(y-19.5)**2>6.5**2||!d[i+3])continue;
      const color=swatch(d[i],d[i+1],d[i+2]);
      bins[color]=(bins[color]||0)+1;
      const hi=Math.max(d[i],d[i+1],d[i+2]);
      if(hi>=110 && hi-Math.min(d[i],d[i+1],d[i+2])>.36*hi)vivid++;
      light+=.299*d[i]+.587*d[i+1]+.114*d[i+2];n++;
    }
    const colors=Object.keys(bins).sort((a,b)=>bins[b]-bins[a]);
    const color=colors[0];
    return {color,vivid:vivid/Math.max(1,n),share:(bins[color]||0)/Math.max(1,n),light:light/Math.max(1,n)};
  }
  const centerColor=(canvas,t)=>sample(canvas,t).color;

  // Check the image itself, including when the detector is confident. A
  // frame edge has mostly parallel gradients. Empty space between two objects
  // has neither a distinct core nor detail in the middle of the proposed box.
  function centered(canvas,t){
    const d=patch(canvas,t);
    let xx=0,yy=0,xy=0,inside=0;
    const quadrants=[0,0,0,0];
    for(let y=5;y<35;y++)for(let x=5;x<35;x++){
      const i=(y*40+x)*4;
      const alpha=i+3;
      if(!d[alpha]||!d[alpha-4]||!d[alpha-160])continue;
      let energy=0;
      for(let k=i;k<i+3;k++){
        const gx=d[k]-d[k-4],gy=d[k]-d[k-160];
        const weight=1/Math.max(32,Math.hypot(gx,gy));
        xx+=gx*gx*weight;yy+=gy*gy*weight;xy+=gx*gy*weight;
        energy+=Math.abs(gx)+Math.abs(gy);
      }
      if(energy>56){
        quadrants[(x>=20?1:0)+(y>=20?2:0)]++;
        if((x-19.5)**2+(y-19.5)**2<7**2)inside++;
      }
    }
    if(xx+yy<280||Math.hypot(xx-yy,2*xy)>.86*(xx+yy)||quadrants.some(n=>n<3))return false;
    function mean(x,y){
      const sum=[0,0,0];
      for(let j=y-2;j<y+2;j++)for(let i=x-2;i<x+2;i++){
        const p=(j*40+i)*4;
        if(!d[p+3])return null;
        for(let c=0;c<3;c++)sum[c]+=d[p+c]/16;
      }
      return sum;
    }
    const center=mean(20,20);
    if(!center)return false;
    let opposed=0;
    for(const [dx,dy] of [[16,0],[0,16],[12,12],[12,-12]]){
      const a=mean(20+dx,20+dy),b=mean(20-dx,20-dy);
      if(a&&b&&center.some((v,i)=>Math.max(Math.min(v-a[i],v-b[i]),Math.min(a[i]-v,b[i]-v))>18))opposed++;
    }
    return opposed>=3 || (inside>=12 && opposed>=1) || inside>=44;
  }

  function sameTarget(a,b){
    const w=Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x));
    const h=Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
    return w*h>.35*Math.min(a.w*a.h,b.w*b.h);
  }
  function separated(a,b,canvas){
    const {width:w,height:h}=canvas;
    const distance=Math.hypot((a.x+a.w/2-b.x-b.w/2)*w,(a.y+a.h/2-b.y-b.h/2)*h);
    const diameter=t=>Math.hypot(t.w*w,t.h*h);
    return !sameTarget(a,b) && distance>Math.max(.18*Math.min(w,h),.57*(diameter(a)+diameter(b)));
  }

  // For a 3-window axis, 40% leaves at least 1/4 of each tile in its
  // neighbour. Keep the entire frame separately for context and large objects.
  function tiles({width:W,height:H}){
    const d=Math.min(W,H,Math.ceil(Math.max(.5*Math.min(W,H),.4*Math.max(W,H))));
    const w=Math.max(d,Math.ceil(.4*W)),h=Math.max(d,Math.ceil(.4*H));
    const order=[[1,1],[1,0],[1,2],[0,1],[2,1],[0,0],[2,0],[0,2],[2,2]];
    const result=[];
    for(const [i,j] of order){
      const x=Math.round(i*(W-w)/2)/W,y=Math.round(j*(H-h)/2)/H;
      if(!result.some(t=>t.x===x&&t.y===y))result.push({x,y,w:w/W,h:h/H});
    }
    return result;
  }

  const info=t=>window.FieldLabels.info(t.label);
  const area=t=>t.w*t.h;
  const midX=t=>t.x+t.w/2,midY=t=>t.y+t.h/2;
  const kinds=new Set(['animal','building','tree','vehicle','person','machine','nature']);
  const landmark=new Set(['城堡','灯塔','塔','树屋','喷泉']);
  const neutral=new Set(['黑色','白色','灰色']);
  function visible(t,canvas){
    const {width:w,height:h}=canvas;
    const r=ring(t,w,h);
    return Math.min(t.w*w,t.h*h)>=10 && Math.max(t.w*w,t.h*h)>=20 &&
      r.cx>=r.rx && r.cy>=r.ry && r.cx+r.rx<=w && r.cy+r.ry<=h;
  }
  function duplicate(a,b){
    const ratio=Math.min(area(a),area(b))/Math.max(area(a),area(b));
    return ratio>=.5 && Math.abs(midX(a)-midX(b))<.28*Math.max(a.w,b.w) &&
      Math.abs(midY(a)-midY(b))<.28*Math.max(a.h,b.h) && sameTarget(a,b);
  }

  // Match each observation against the best intact box. Count a window
  // only once even if the network calls the same building both tower and house.
  function fuse(objects){
    const clusters=[];
    for(const o of [...objects].sort((a,b)=>b.score-a.score)){
      if(!o.label||!Number.isFinite(o.score)||o.score<.12||!(o.w>0&&o.h>0))continue;
      const {group,family}=info(o);
      if(!kinds.has(group))continue;
      const region=o.region??-1;
      const hit=clusters.find(c=>c.family===family&&duplicate(c.best,o));
      if(hit){
        if(!hit.votes.has(region))hit.votes.set(region,o);
        // OIV7 often calls a high-rise both a tower and a skyscraper.
        // Keep the common noun if there is real evidence for both names.
        if(group==='building'&&o.score>=.22&&o.score>=hit.best.score*.62&&
           !window.FieldLabels.compatible(hit.best.label,o.label))hit.ambiguous=true;
      }else clusters.push({best:o,family,group,votes:new Map([[region,o]])});
    }
    return clusters.map(({best,group,votes,ambiguous})=>{
      const t={label:ambiguous?'建筑物':best.label,score:best.score,support:votes.size};

      const sum=[...votes.values()].reduce((a,b)=>a+b.score**2,0);
      for(const k of ['x','y','w','h']){
        t[k]=0;
        for(const b of votes.values())t[k]+=b[k]*(b.score**2/sum);
      }
      return {t,group};
    });
  }
  function ranked(canvas,objects){
    const foreground=objects.filter(b=>b.score>=.35&&
      (area(b)>.04||Math.max(b.w,b.h)>.34)&&
      !['nature','building'].includes(info(b).group));
    const results=[];
    for(const {t,group} of fuse(objects)){
      const a=area(t),x=midX(t),y=midY(t),building=group==='building';
      const repeated=t.support>=2;
      if(t.score<(repeated ? (building ? .32 : .25) : .38)||a<.00035||a>(building ? .032 : .02)||
        Math.max(t.w,t.h)>(building ? .28 : .23)||y>.76||(y>.65&&a>.006)||
        Math.min(t.x,t.y,1-t.x-t.w,1-t.y-t.h)<.012||!visible(t,canvas))continue;
      if(foreground.some(b=>sameTarget(t,b)))continue;
      if(group==='nature'&&info(t).category!=='植物')continue;
      if(t.label==='摩天大楼'&&t.w*canvas.width>t.h*canvas.height)t.label='建筑物';
      if(!centered(canvas,t))continue;
      const {color,share,vivid}=sample(canvas,t);
      const distinctive=building&&(landmark.has(t.label)||vivid>=.38||
        (share>=.6&&!neutral.has(color)));
      const tier=group==='animal'?1:distinctive?2:group==='nature'?4:3;
      // Centre and third lines break ties, never exclude the four corners.
      const anchor=v=>Math.min(...[1/3,.5,2/3].map(p=>Math.abs(p-v)));
      const rank=(distinctive ? .5*vivid : 0)+.60*t.score+.055*Math.min(3,t.support-1)-.052*Math.log(a/.002)
        -.18*clamp((y-.52)/.24,0,1)-.18*(anchor(x)+anchor(y));
      t.named=true;
      if(share>=.6)t.color=color;
      results.push({t,tier,rank});
    }
    results.sort((a,b)=>a.tier-b.tier||b.rank-a.rank);
    const picked=[];
    for(const {t} of results)if(!picked.some(b=>sameTarget(t,b)))picked.push(t);
    return picked;
  }

  // Only use unlabelled scenery proposals with positive outdoor evidence.
  // In particular a bright rectangle in a room could just be a window.
  function landscape(canvas,objects){
    if(objects.some(b=>b.score>=.28&&(info(b).group==='indoor'||
       (area(b)>.26&&!['nature','tree','building'].includes(info(b).group)))))return false;
    if(objects.some(b=>b.score>=.45&&['tree','building'].includes(info(b).group)))return true;
    const thumb=document.createElement('canvas');
    thumb.width=thumb.height=32;
    const ctx=thumb.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(canvas,0,0,32,32);
    const data=ctx.getImageData(0,0,32,32).data;
    let vegetation=0,sky=0;
    for(let i=0;i<data.length;i+=4){
      const r=data[i],g=data[i+1],b=data[i+2];
      if(g>r*1.04&&g>b*1.35&&g-b>24)vegetation++;
      if(i<32*11*4&&b>124&&b>r+24&&b>g+8)sky++;
    }
    return vegetation>350||sky>205;
  }
  function targets(canvas,objects=[],candidates=ranked(canvas,objects)){
    const [first,...more]=candidates;
    if(first){
      const next=more.find(o=>separated(first,o,canvas));
      return next?[first,next]:[first];
    }
    if(!landscape(canvas,objects))return [];
    const avoid=objects.filter(o=>o.score>=.32&&area(o)>=.00045);
    return window.landscapeTargets(canvas,avoid).slice(0,2);
  }

  function mark(x,y,canvas,size=.10){
    const d=Math.min(canvas.width,canvas.height)*size;
    const w=d/canvas.width,h=d/canvas.height;
    return {x:clamp(x-w/2,0,1-w),y:clamp(y-h/2,0,1-h),w,h,manual:true};
  }
  function atPoint(canvas,x,y,candidates=[]){
    const hit=candidates.find(t=>Math.abs(x-midX(t))<=t.w/2&&Math.abs(y-midY(t))<=t.h/2);
    if(hit)return hit;
    for(const size of [.10,.075,.13]){
      const box=mark(x,y,canvas,size);
      if(Math.abs(box.x+box.w/2-x)>1e-6||Math.abs(box.y+box.h/2-y)>1e-6)continue;
      if(centered(canvas,box))return box;
    }
    return null;
  }

  const questions=(...args)=>window.FieldQuestions.make(...args);
  function title(t){
    if(!t?.named||!t.label)return '远处的发现';
    const name=t.label==='建筑物'?'楼房':t.label;
    return t.color?t.color+'的'+name:name;
  }

  return {questions,tiles,ranked,mark,atPoint,targets,ring,sameTarget,palette,sample,centerColor,swatch,title};
})();
