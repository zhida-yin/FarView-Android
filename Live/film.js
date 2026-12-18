// Compose once in the WebView. The browser and Android use the same crops,
// type, transition and timing. Android receives four transparent text strips,
// a single ellipse and a short list of drawing commands, never a stream of bitmaps.
window.ValleyFilm = (() => {
  'use strict';
  const seconds=6,fps=24,ending=5;
  const slogan='精彩大自然，等你来发现';
  const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
  const mix=(a,b,t)=>a+(b-a)*t;
  const ease=(t,start,end)=>{
    const u=clamp((t-start)/(end-start),0,1);
    return u*u*u*(10+u*(6*u-15));
  };
  const family='Wangyuan,"Songti SC","Noto Serif CJK SC","Noto Serif SC",STSong,serif';
  function dimensions(wide,near){
    // Choose the least discarded area (distance in log aspect ratio).
    // Square establishing shots use the second shot to break the tie.
    const horizontal=wide.width===wide.height?near.width>near.height:wide.width>wide.height;
    return horizontal?{width:1280,height:720}:{width:720,height:1280};
  }

  // Use a single scale for both axes. A conventional centred crop is
  // shifted only as far as needed to keep the subject's outline in frame.
  function cover(photo,W,H,focus){
    const scale=Math.max(W/photo.width,H/photo.height);
    const w=Math.max(W,photo.width*scale),h=Math.max(H,photo.height*scale);
    const b=focus||{x:.5,y:.5,w:0,h:0};
    const x=b.x+b.w/2,y=b.y+b.h/2;
    const ring=window.FocusRing.bounds(b,w,h,8);
    const offset=(side,span,point,radius)=>{
      const pad=Math.min(side/2,Math.max(22,radius+9));
      return clamp(clamp((side-span)/2,pad-point*span,side-pad-point*span),side-span,0);
    };
    const left=offset(W,w,x,ring.rx),top=offset(H,h,y,ring.ry);
    return {w,h,x,y,left,top,ring};
  }

  function lines(text){
    const chars=Array.from(text.trim().replace(/\s+/g,' '));
    if(chars.length>28)chars.splice(27,Infinity,'…');
    if(chars.length<=10)return [chars.join('')];
    let cut=Math.ceil(chars.length/2);
    if('，。、！？：；）”'.includes(chars[cut]))cut++;
    return [chars.slice(0,cut).join(''),chars.slice(cut).join('')];
  }

  // Text is rasterised at the output resolution using the home page font.
  // Shadows stay local to the glyphs. There is no veil over the photograph.
  function lettering(words,size,spacing,limit,center=false){
    const bitmap=document.createElement('canvas'),c=bitmap.getContext('2d');
    const font=()=>('600 '+size+'px '+family);
    c.font=font();
    const measure=s=>c.measureText(s).width+Math.max(0,Array.from(s).length-1)*size*spacing;
    size*=Math.min(1,limit/Math.max(...words.map(measure),1));
    c.font=font();
    const pad=12,line=size*1.28;
    const width=Math.ceil(Math.max(...words.map(measure)))+pad*2;
    const height=Math.ceil(line*words.length)+pad*2;
    bitmap.width=width*2;bitmap.height=height*2;
    c.scale(2,2);c.font=font();c.textBaseline='middle';
    c.fillStyle=center?'#faf7f0':'#fffefa';
    if(!center){c.shadowColor='rgba(6,15,32,.84)';c.shadowBlur=7;c.shadowOffsetY=2;}
    for(const [row,word] of words.entries()){
      const y=pad+line*(row+.5);
      // Keep complex runs (e.g. emoji and combining accents) together.
      if('letterSpacing' in c){
        c.letterSpacing=(size*spacing)+'px';
        c.fillText(word,pad,y);
      }else if(/^[\u3000-\u9fff\uff00-\uffef]+$/.test(word)){
        let x=pad;
        for(const ch of word){c.fillText(ch,x,y);x+=c.measureText(ch).width+size*spacing;}
      }else c.fillText(word,pad,y);
    }
    return {bitmap,width,height,pad};
  }

  function compose({wide,near,target,caption,answer,zoom,focus}){
    const {width,height}=dimensions(wide,near);
    const W=width/2,H=height/2,land=W>H;
    const gutter=land?32:25,top=land?24:38,bottom=land?34:65;
    const a=cover(wide,W,H,target),b=cover(near,W,H,focus);
    const scale=clamp(Number(zoom)||4,1.25,6);
    const endX=clamp(W/2-a.x*a.w*scale,W-a.w*scale,0);
    const endY=clamp(H/2-a.y*a.h*scale,H-a.h*scale,0);
    const brand=lettering(['望远'],land?21:25,.12,100);
    const question=lettering(lines(caption||'圈里藏着什么？'),land?26:28,.055,W-gutter*2);
    const title=lettering(lines(answer||'远处的发现'),land?28:30,.055,W-gutter*2);
    const end=lettering([slogan],land?22:20,.10,W-gutter*2,true);
    const marker=window.FocusRing.stamp(a.ring,2);
    const images=[wide,near,brand.bitmap,question.bitmap,title.bitmap,end.bitmap,marker.bitmap];
    function frame(t){
      // Each operation is [image index, left, top, width, height, alpha].
      // The same antialiased marker is reused throughout the push-in.
      const ops=[];
      function layer(id,x,y,alpha){
        const im=images[id];
        if(alpha>0)ops.push([id,x,y,im.width/2,im.height/2,clamp(alpha,0,1)]);
      }
      if(t>=ending){
        layer(5,(W-end.width)/2,(H-end.height)/2,1);
        return ops;
      }
      const k=ease(t,1.5,3),reveal=ease(t,2.28,3);
      const s=Math.pow(scale,k)*(1+.018*ease(t,0,1.5)*(1-k));
      const u=clamp((s-1)/(scale-1),0,1);
      const left=mix(a.left,endX,u),upper=mix(a.top,endY,u);
      const cx=left+a.x*a.w*s,cy=upper+a.y*a.h*s;
      if(reveal<1){
        ops.push([0,left,upper,a.w*s,a.h*s,1]);
        const open=ease(t,.05,.42),opacity=open*(1-ease(t,1.48,1.9));
        if(opacity>0){
          const size=s*(1+.055*(1-open));
          const mw=marker.width*size,mh=marker.height*size;
          ops.push([6,cx-mw/2,cy-mh/2,mw,mh,opacity]);
        }
      }
      if(reveal>0){
        const push=1+.035*ease(t,2.28,5);
        ops.push([1,b.left-b.w*b.x*(push-1),b.top-b.h*b.y*(push-1),b.w*push,b.h*push,reveal]);
      }
      const fade=1-ease(t,4.74,5);
      const safeTop=a.top+a.y*a.h, safeLeft=a.left+a.x*a.w;
      const {rx:markerW,ry:markerH}=a.ring;
      const inBrand=safeTop-markerH<top+brand.height&&safeLeft-markerW<gutter+brand.width;
      const brandX=inBrand?W-gutter-brand.width+brand.pad:gutter-brand.pad;
      layer(2,brandX,top-brand.pad,fade);
      const before=ease(t,0,.32)*(1-ease(t,1.48,1.94));
      const base=H-bottom-question.height+question.pad;
      const raised=safeTop+markerH>base&&safeLeft-markerW<gutter+question.width;
      layer(3,gutter-question.pad,(raised?top+brand.height:base)+5*(1-before),before);
      const after=ease(t,2.79,3.23)*fade;
      layer(4,gutter-title.pad,H-bottom-title.height+title.pad+5*(1-after),after);
      return ops;
    }
    return {width,height,frame,images};
  }
  const cache=new WeakMap();
  function draw(c,config,t){
    if(!cache.has(config))cache.set(config,compose(config));
    const {width,height,images,frame}=cache.get(config);
    c.save();
    try{
      c.setTransform(2*c.canvas.width/width,0,0,2*c.canvas.height/height,0,0);
      c.imageSmoothingEnabled=true;
      c.fillStyle='#000';c.globalAlpha=1;c.fillRect(0,0,width/2,height/2);
      for(const [id,x,y,w,h,alpha] of frame(t)){
        c.globalAlpha=alpha;
        c.drawImage(images[id],x,y,w,h);
      }
    }finally{c.restore();}
  }
  function android(config){
    const {width,height,images,frame}=compose(config);
    const overlays=images.slice(2).map(c=>c.toDataURL('image/png').split(',')[1]);
    return {width,height,overlays,answer:config.answer,
      frames:Array.from({length:fps*seconds},(_,i)=>frame(i/fps))};
  }

  function formats() {
    if (!window.MediaRecorder?.isTypeSupported || !window.HTMLCanvasElement?.prototype.captureStream) return [];
    return ['video/mp4;codecs=avc1.42E01F', 'video/mp4;codecs=avc1', 'video/mp4',
            'video/webm;codecs=vp8', 'video/webm;codecs=vp9', 'video/webm']
      .filter(type => MediaRecorder.isTypeSupported(type));
  }
  const supported = () => formats().length > 0;
  const cancelled = () => new DOMException('已取消制作', 'AbortError');
  const background = () => new Error('制作时请保持页面在前台，再试一次。');

  // Record in real time. Skip late frames instead of queuing full-size images.
  function capture(recorder, ctx, config, progress, signal) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let bytes = 0, raf, finish, timeout, start, frame = -1, stopping = false;
      function settle(error, result) {
        cancelAnimationFrame(raf);
        clearTimeout(finish);
        clearTimeout(timeout);
        document.removeEventListener('visibilitychange', visibility);
        window.removeEventListener('pagehide', hidden);
        signal?.removeEventListener('abort', abort);
        recorder.onstop = recorder.onerror = recorder.ondataavailable = null;
        if (recorder.state !== 'inactive') recorder.stop();
        if (error) reject(error);
        else resolve(result);
      }
      const abort = () => settle(cancelled());
      const hidden = () => settle(background());
      const visibility = () => { if (document.hidden) hidden(); };
      recorder.ondataavailable = ({data}) => {
        if (!data?.size) return;
        bytes += data.size;
        if (bytes > 24*1024*1024) return settle(new Error('影片过大，请重新制作。'));
        chunks.push(data);
      };
      recorder.onerror = () => settle(frame < fps
        ? new DOMException('浏览器无法编码此格式。','NotSupportedError')
        : new Error('录制中断，请重新制作。'));
      recorder.onstop = () => {
        if (!stopping || !bytes) return settle(new Error('没有录到完整影片，请重新制作。'));
        const type = (recorder.mimeType || chunks[0].type).split(';')[0];
        if (type !== 'video/mp4' && type !== 'video/webm') return settle(new Error('不支持此视频格式。'));
        settle(null, new Blob(chunks, {type}));
      };
      function step() {
        const elapsed = (performance.now() - start)/1000;
        const next = Math.floor(elapsed * fps);
        if (next !== frame && elapsed < seconds) {
          frame = next;
          try {
            draw(ctx, config, elapsed);
            progress(elapsed/seconds);
          } catch (error) { return settle(error); }
        }
        if (recorder.state === 'recording') raf = requestAnimationFrame(step);
      }
      document.addEventListener('visibilitychange', visibility);
      window.addEventListener('pagehide', hidden);
      signal?.addEventListener('abort', abort);
      try { recorder.start(1000); }
      catch { return settle(new DOMException('浏览器无法启动录制。','NotSupportedError')); }
      start = performance.now();
      finish = setTimeout(() => {
        if (document.hidden) return hidden();
        if (frame < (seconds-.6)*fps || performance.now()-start > seconds*1000+600) {
          return settle(new Error('录制中断，请关闭其他应用后重试。'));
        }
        stopping = true;
        if (recorder.state === 'recording') recorder.stop();
      }, seconds*1000);
      timeout = setTimeout(() => settle(new Error('视频编码超时，请重试。')), 15000);
      step();
    });
  }

  let busy = false;
  async function render(config, onProgress = () => {}, signal) {
    if (signal?.aborted) throw cancelled();
    if (document.hidden) throw background();
    if (busy) throw new Error('另一段影片正在制作。');
    const candidates = formats();
    if (!candidates.length) throw new Error('当前浏览器不支持录制影片，请使用新版 Chrome。');
    const canvas = document.createElement('canvas');
    Object.assign(canvas,dimensions(config.wide,config.near));
    const ctx = canvas.getContext('2d', {alpha:false});
    if (!ctx) throw new Error('画面初始化失败，请关闭其他应用后重试。');
    busy = true;
    let stream;
    try {
      draw(ctx,config,0);
      stream = canvas.captureStream(fps);
      for (const type of candidates) {
        if (signal?.aborted) throw cancelled();
        if (document.hidden) throw background();
        let recorder;
        try { recorder = new MediaRecorder(stream, {mimeType:type, videoBitsPerSecond:4500000}); }
        catch { continue; }
        try {
          const movie = await capture(recorder, ctx, config, onProgress, signal);
          onProgress(1);
          return movie;
        } catch (error) {
          if (error.name !== 'NotSupportedError') throw error;
          // An advertised codec can still fail to start on a particular device.
        }
      }
      throw new Error('此设备无法完成视频编码，请换用新版 Chrome。');
    } finally {
      stream?.getTracks().forEach(track => track.stop());
      canvas.width = canvas.height = 0;
      busy = false;
    }
  }

  return {render, draw, supported, android, dimensions};
})();
