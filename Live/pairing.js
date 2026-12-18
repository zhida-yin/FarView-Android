// Choose a subject from the new photograph alone. Registration with the
// original crop drives a transient hint and has no vote in the new title.
window.FieldPairing=(()=>{
  'use strict';
  const distance=t=>Math.hypot(t.x+t.w/2-.5,t.y+t.h/2-.5);


  function signature(canvas,t){
    const c=document.createElement('canvas');
    c.width=c.height=12;
    const ctx=c.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(canvas,t.x*canvas.width,t.y*canvas.height,t.w*canvas.width,t.h*canvas.height,0,0,12,12);
    const data=ctx.getImageData(0,0,12,12).data;
    const luma=[],rgb=[0,0,0];
    for(let i=0;i<data.length;i+=4){
      for(let channel=0;channel<3;channel++)rgb[channel]+=data[i+channel]/144;
      luma.push(.299*data[i]+.587*data[i+1]+.114*data[i+2]);
    }
    const avg=luma.reduce((a,b)=>a+b)/144;
    return {rgb,values:luma.map(v=>v-avg)};
  }

  function compare(a,b){
    let aa=0,bb=0,ab=0;
    for(let i=0;i<a.values.length;i++){
      const x=a.values[i],y=b.values[i];
      aa+=x*x;bb+=y*y;ab+=x*y;
    }
    const gap=Math.hypot(...a.rgb.map((v,i)=>v-b.rgb[i]));
    const correlation=ab/Math.sqrt(Math.max(1,aa*bb));
    return {gap,correlation,flat:Math.min(aa,bb)<144*8*8};
  }

  function closeSubject(objects){
    let winner,highest=-Infinity;
    for(const b of objects){
      const area=b.w*b.h,d=distance(b);
      if(!b.label||!(b.score>=.28&&area>=.0005&&d<=.35))continue;
      const {category,group}=window.FieldLabels.info(b.label);
      if(!category||category==='身体部位')continue;
      // A full-frame backdrop (foliage, a wall) should not win against a
      // small person or a bird in its centre. Keep it if it is all we have.
      const background=area>.78||((group==='nature'||group==='building')&&area>.6);
      const rank=b.score-1.25*d-(background ? .36 : 0)-.04*Math.abs(Math.log(area/.10));
      if(rank>highest){winner=b;highest=rank;}
    }
    return winner;
  }
  function match(wide,t,near,objects,zoom){
    const b=closeSubject(objects);
    if(!b)return {state:'uncertain',title:''};
    const O=window.Observe;
    const {color,share}=O.sample(near,b);
    const title=O.title({named:true,label:b.label,color:share>=.6?color:null});
    const focus={x:b.x,y:b.y,w:b.w,h:b.h};
    if(!wide||!t)return {state:'uncertain',title,focus};

    const {gap,correlation,flat}=compare(signature(wide,t),signature(near,b));
    const scale=Math.sqrt(b.w*b.h/(t.w*t.h));
    const drift=Math.abs(Math.log(scale/(zoom||scale)));
    const aspect=(b.w*near.width/(b.h*near.height))/(t.w*wide.width/(t.h*wide.height));
    const aligned=distance(b)<.20&&drift<.83&&Math.abs(Math.log(aspect))<.96;
    const compatible=t.named&&window.FieldLabels.compatible(t.label,b.label);
    const looksSimilar=gap<75&&(!flat&&correlation>.43||
      compatible&&gap<56&&(flat||correlation>.14));
    if(aligned&&looksSimilar)return {state:'match',title,focus};
    const likelyMiss=gap>105||distance(b)>.26||(!flat&&correlation<-.15)||
      t.named&&(!aligned||!compatible);
    return {state:likelyMiss?'conflict':'uncertain',title,focus};
  }
  return {match};
})();
