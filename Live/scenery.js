// Propose interesting crops without assuming a class, distance, or camera orientation.
window.landscapeTargets = function landscapeTargets(canvas, avoid) {
  'use strict';
  avoid=avoid||[];
  const width = canvas.width || 1, height = canvas.height || 1;
  const short = Math.min(width, height);
  const scale = Math.min(144 / short, 360 / Math.max(width, height));
  const W = Math.max(48, Math.round(width * scale));
  const H = Math.max(48, Math.round(height * scale));
  const S = Math.min(W, H);
  const clamp = v => Math.max(0, Math.min(1, v));
  const crop = (cx, cy, size) => {
    const w = size * short / width, h = size * short / height;
    return {x: cx - w/2, y: cy - h/2, w, h, scenic: true};
  };
  // A big foreground detection can hide a perfectly good skyline. Avoid
  // proposing a detail from inside it as a second, allegedly distant object.
  const clear = (cx,cy,size) => avoid.every(b =>
    Math.abs(cx-b.x-b.w/2) > b.w/2 + .55*size*short/width ||
    Math.abs(cy-b.y-b.h/2) > b.h/2 + .55*size*short/height);
  if (!canvas.width || !canvas.height) return [];
  const thumb = document.createElement('canvas');
  thumb.width = W;
  thumb.height = H;
  const ctx = thumb.getContext('2d', {willReadFrequently: true});
  ctx.drawImage(canvas, 0, 0, W, H);
  const data = ctx.getImageData(0, 0, W, H).data;

  // Summed-area tables keep all window sizes constant cost. Use luminance,
  // two colour differences and a bounded edge response (not raw fine noise).
  const stride = W + 1;
  const table = () => new Float64Array(stride * (H + 1));
  const lum = table(), squared = table(), red = table(), blue = table(), edges = table();
  const pixels = new Float32Array(W * H);
  function add(t, i, value) {
    t[i] = value + t[i-1] + t[i-stride] - t[i-stride-1];
  }
  for (let y = 0; y < H; ++y) {
    for (let x = 0; x < W; ++x) {
      const j = y*W + x, i = (y+1)*stride + x+1, k = j*4;
      const r = data[k], g = data[k+1], b = data[k+2];
      const l = pixels[j] = .299*r + .587*g + .114*b;
      const dx = x ? Math.abs(l - pixels[j-1]) : 0;
      const dy = y ? Math.abs(l - pixels[j-W]) : 0;
      add(lum, i, l);
      add(squared, i, l*l);
      add(red, i, r-g);
      add(blue, i, b-g);
      add(edges, i, clamp((dx+dy-5)/36));
    }
  }
  function mean(t, x, y, r) {
    const a = (y-r)*stride + x-r, b = a + 2*r*stride;
    return (t[b+2*r] - t[b] - t[a+2*r] + t[a]) / (4*r*r);
  }
  // At each scale, probe the interior, boundary and surrounding area on
  // 12 rays. A single edge has no support on one side, a rail continues in
  // opposite directions, and a corner continues along two different rays.
  const candidates = [];
  const step = Math.max(1, Math.round(S/75));
  const directions = Array.from({length:12},(_,i)=>[Math.cos(i*Math.PI/6),Math.sin(i*Math.PI/6)]);
  const rim=new Float32Array(12),outside=new Float32Array(12);
  // Reject a rail, door frame or grid that happens to pass between rays.
  // Trace only the connected material containing the centre pixel. A peak
  // may extend into the hillside below it but never horizontally or up.
  const visited=new Uint8Array(W*H),queue=new Int32Array(W*H);
  function contained(x,y,r,l,cr,cb,contrast,peak){
    const limit=Math.round(1.65*r),tolerance=Math.max(10,.32*contrast)**2;
    const seed=y*W+x;
    let n=1,ok=true;
    queue[0]=seed;visited[seed]=1;
    for(let i=0;i<n;i++){
      const j=queue[i],k=4*j;
      const gap=(pixels[j]-l)**2+.32*((data[k]-data[k+1]-cr)**2+(data[k+2]-data[k+1]-cb)**2);
      if(gap>tolerance){if(!i)ok=false;continue;}
      const dx=j%W-x,dy=Math.floor(j/W)-y;
      if(Math.max(Math.abs(dx),Math.abs(dy))>=limit){
        if(!peak||dy<=0){ok=false;break;}
        continue;
      }
      for(let row=-W;row<=W;row+=W)for(let a=j+row-1;a<=j+row+1;a++){
        if(!visited[a]){visited[a]=1;queue[n++]=a;}
      }
    }
    for(let i=0;i<n;i++)visited[queue[i]]=0;
    return ok;
  }
  for (const size of [.075,.096,.12]) {
    const r = Math.max(2,Math.round(S*size/2));
    const core=Math.max(1,Math.round(r*.32)), probe=Math.max(1,Math.round(r*.22));
    const rays=directions.map(([u,v])=>[.44,1,1.6,2.1].map(d=>[Math.round(u*r*d),Math.round(v*r*d)]));
    const margin=Math.ceil(2.1*r)+probe;
    // Stagger the largest windows by half a row so shallow skylines are
    // sampled just inside the peak even when it falls between grid lines.
    const firstRow=margin+(size===.12 ? Math.floor(step/2) : 0);
    for (let y=firstRow;y<=Math.min(.76*H,H-margin);y+=step) {
      for (let x=margin;x<=W-margin;x+=step) {
        if(!clear(x/W,y/H,size))continue;
        const l=mean(lum,x,y,core), cr=mean(red,x,y,core), cb=mean(blue,x,y,core);
        const spread=Math.sqrt(Math.max(0,mean(squared,x,y,core)-l*l));
        const area=mean(lum,x,y,r);
        if(Math.abs(area-l)<3 && mean(edges,x,y,r)<.012 &&
           Math.abs(mean(red,x,y,r)-cr)+Math.abs(mean(blue,x,y,r)-cb)<8)continue;
        const difference=([dx,dy])=>{
          const a=mean(lum,x+dx,y+dy,probe)-l;
          const b=mean(red,x+dx,y+dy,probe)-cr;
          const c=mean(blue,x+dx,y+dy,probe)-cb;
          return Math.sqrt(a*a+.32*(b*b+c*c));
        };
        let sum=0,inside=0;
        for(let i=0;i<12;i++){
          const ray=rays[i];
          outside[i]=difference(ray[2]);
          sum+=Math.min(110,outside[i]);
          inside+=Math.min(110,difference(ray[0]));
        }
        const contrast=sum/12;
        // A square straddling a boundary often has a high-contrast average
        // that matches neither side. Demand a homogeneous, supported core.
        if(contrast<13||spread>contrast*.52+3||inside>sum*.57)continue;
        const threshold=Math.max(10,contrast*.53);
        let clearRays=0,ends=0,trails=0,opposed=0;
        for(let i=0;i<12;i++){
          const ray=rays[i];
          rim[i]=difference(ray[1]);
          if(outside[i]>threshold){
            clearRays++;
            if(rim[i]>threshold)ends++;
          }else if(rim[i]<threshold&&difference(ray[3])<threshold)trails++;
          if(i>=6&&outside[i]>threshold&&outside[i-6]>threshold)opposed++;
        }
        const closed=clearRays>=10&&ends>=6&&opposed>=4&&trails===0;
        // A summit or treetop may continue downwards. Require bright sky
        // on both shoulders AND overhead, and solid support directly below.
        const sky=mean(lum,x,y-r,probe);
        const relief=Math.min(sky,mean(lum,x-r,y,probe),mean(lum,x+r,y,probe))-l;
        const peak=y<.59*H&&relief>Math.max(15,contrast*.55)
          && mean(lum,x,y+r,core)<l+relief*.4
          && Math.max(outside[3],rim[3])<contrast*.65
          && [0,6,7,8,9,10,11].every(i=>outside[i]>threshold)
          && mean(edges,x,y-r,probe)<.22;
        if(!(peak||closed)||!contained(x,y,r,l,cr,cb,contrast,peak))continue;
        // White foam may be low in a waterscape. Other lower-frame patches
        // are likely to be foreground and are deliberately left unmarked.
        const foam=l>175&&l-area>25&&mean(blue,x,y,r)>12;
        if(y>.65*H&&!foam)continue;
        const isolation=peak ? .8+.2*clamp(relief/70) : (clearRays+ends)/24;
        const score=(.53*clamp(contrast/66)+.29*isolation+.18*(1-inside/sum))
          * (1-.29*Math.hypot(x/W-.5,y/H-.38))
          * (1-.30*clamp((y/H-.50)/.23))*(1-.35*clamp(spread/contrast));
        candidates.push({x,y,size,score,l,red:cr,blue:cb});
      }
    }
  }

  // Only allow a second round for a well-separated, salient feature. No
  // additional boxes are fabricated for empty sky or flat horizons.
  if (!candidates.length) return [];
  const chosen = [];
  while (chosen.length < 2) {
    // A second detail should stand out almost as clearly as the first.
    // Apply this limit before rewarding separation and colour diversity.
    const minimum = chosen.length ? Math.max(.72,chosen[0].score*.88) : .61;
    let best, highest = 0;
    for (const a of candidates) {
      if (a.score < minimum) continue;
      let score = a.score;
      for (const b of chosen) {
        const distance = Math.hypot(a.x-b.x,a.y-b.y)/S;
        const separation = Math.max(.32,a.size+b.size);
        if (distance < separation) { score = 0; break; }
        const colour = Math.hypot(a.l-b.l, a.red-b.red, a.blue-b.blue);
        score *= .48 + .22*clamp((distance-separation)/.3) + .30*clamp(colour/65);
      }
      if (score > highest) { highest = score; best = a; }
    }
    if (!best) break;
    chosen.push(best);
  }
  return chosen.map(a => ({...crop(a.x/W, a.y/H, a.size),salience:a.score}));
};
