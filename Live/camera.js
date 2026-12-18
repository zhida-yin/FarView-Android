// Standalone browser preview only. The APK routes both shots through CameraActivity.
window.liveCamera = async function liveCamera(tele) {
  if(!navigator.mediaDevices?.getUserMedia)throw Error('请用支持实时拍摄的浏览器或 Android 应用。');
  let stream;
  try{
    stream=await navigator.mediaDevices.getUserMedia({
      video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1440}},audio:false
    });
  }catch{throw Error('无法使用相机，请允许相机权限后重试。');}
  const modal=document.createElement('dialog');
  modal.className='finder';
  modal.style.cssText='width:min(100vw,540px);height:96dvh;max-height:96dvh;padding:18px;display:flex;flex-direction:column;gap:12px;background:#191d21;color:#faf7f0;text-align:center';
  const label=document.createElement('div'),video=document.createElement('video');
  const preview=document.createElement('canvas'),ctx=preview.getContext('2d',{alpha:false});
  const lenses=document.createElement('div'),buttons=[];
  const shutter=document.createElement('button'),cancel=document.createElement('button');
  video.playsInline=video.muted=true;
  preview.style.cssText='width:100%;min-height:0;object-fit:contain;flex:1';
  label.setAttribute('aria-live','polite');
  label.textContent='正在开启相机';
  shutter.className='btn';shutter.textContent=tele?'拍下特写':'拍下远景';shutter.style.flex='none';
  shutter.disabled=true;
  cancel.textContent='取消';
  modal.append(label,preview);
  const track=stream.getVideoTracks()[0];
  function readZoom(){
    try{
      const z=track.getSettings?.().zoom;
      if(Number.isFinite(z)&&z>0)return z;
    }catch{}
  }
  const initial=readZoom(),base=tele ? initial||1 : 1;
  let range;
  if(tele&&initial&&track.applyConstraints){
    try{range=track.getCapabilities?.().zoom;}catch{}
  }
  if(range){
    lenses.style.cssText='display:flex;justify-content:center;gap:14px';
    lenses.setAttribute('role','group');
    lenses.setAttribute('aria-label','特写倍率');
    const {min=1,max=1,step=0}=range;
    for(const factor of [2,4,6]){
      if(factor<min||factor>max)continue;
      const steps=(factor-min)/step;
      if(step>0&&Math.abs(steps-Math.round(steps))>.00001)continue;
      const button=document.createElement('button');
      button.textContent=factor+'×';
      button.style.cssText='width:54px;border-radius:24px;font-weight:550';
      button.disabled=true;
      buttons.push({button,factor});
      lenses.append(button);
    }
    if(buttons.length)modal.append(lenses);
  }
  modal.append(shutter,cancel);document.body.append(modal);
  let active=true,shooting=false,frame,timeout;
  const leave=()=>{if(modal.open)modal.close();};
  window.addEventListener('pagehide',leave);
  try{
    return await new Promise((resolve,reject)=>{
      // null requests the original field of view with no zoom controls.
      let desired,confirmed,applying=false,settledAt=0,skipped=0;
      const interrupted=()=>reject(Error('相机画面已中断，请重拍。'));
      track.onended=video.onerror=interrupted;
      modal.onclose=()=>resolve(null);
      cancel.onclick=leave;
      function armTimeout(){
        clearTimeout(timeout);
        timeout=setTimeout(interrupted,6000);
      }
      function unavailable(factor){
        if(factor===null){reject(Error('相机无法恢复初始倍率，请重新拍摄。'));return;}
        const item=buttons.find(b=>b.factor===factor);
        item.button.hidden=true;
        const available=buttons.filter(b=>!b.button.hidden);
        lenses.hidden=!available.length;
        if(desired===factor){
          const previous=available.find(b=>b.factor===confirmed);
          choose(previous?.factor??available[0]?.factor??null);
        }
      }
      // Serialize changes. If a second tap arrives while the driver is
      // switching, only the most recent request can release the shutter.
      async function choose(factor){
        if(!active||shooting||factor===desired)return;
        desired=factor;
        shutter.disabled=true;preview.style.opacity='.55';
        label.textContent='正在对准　'+(desired??base)+'×';
        for(const item of buttons){
          const on=item.factor===desired;
          item.button.setAttribute('aria-pressed',String(on));
          item.button.style.color=on?'#191d21':'#faf7f0';
          item.button.style.background=on?'#e0c597':'#ffffff15';
        }
        armTimeout();
        if(applying)return;
        applying=true;
        try{
          let request;
          do{
            request=desired;
            const zoom=request??base;
            const current=readZoom();
            if(current===undefined ? initial!==undefined : Math.abs(current-zoom)>.001){
              try{await track.applyConstraints({advanced:[{zoom}]});}
              catch{if(active)unavailable(request);}
            }
          }while(active&&request!==desired);
          settledAt=performance.now();
          skipped=0;
        }catch{interrupted();}
        finally{applying=false;}
      }
      function next(){
        if(video.requestVideoFrameCallback)frame=video.requestVideoFrameCallback(paint);
        else frame=requestAnimationFrame(paint);
      }
      function paint(now,meta){
        if(!active||shooting)return;
        next();
        const w=video.videoWidth,h=video.videoHeight;
        if(applying||!w||!h||video.readyState<2||track.muted)return;
        // Ignore in-flight frames and give the lens time to settle even
        // when the browser lacks camera capture timestamps.
        if(meta?.captureTime<settledAt||skipped++<2||now-settledAt<140)return;
        // Advanced constraints can be ignored without an error. Only expose
        // a requested preset after checking the live camera's actual zoom.
        const actual=readZoom(),expected=desired??base;
        if(actual===undefined ? desired!==null : Math.abs(actual-expected)>.001){
          unavailable(desired);
          return;
        }
        if(preview.width!==w||preview.height!==h){
          preview.width=w;preview.height=h;
        }
        try{ctx.drawImage(video,0,0);}
        catch{interrupted();return;}
        if(shutter.disabled){
          confirmed=expected;
          clearTimeout(timeout);
          label.textContent=(tele?'对准刚才的目标':'选一处远景')+'　'+confirmed+'×';
          preview.style.opacity='1';
          shutter.disabled=false;
        }
      }
      shutter.onclick=()=>{
        if(shutter.disabled||shooting||!active)return;
        shooting=true;shutter.disabled=true;
        for(const {button} of buttons)button.disabled=true;
        if(video.readyState<2||track.muted||track.readyState==='ended'){interrupted();return;}
        preview.toBlob(blob=>blob?resolve(Object.assign(blob,{zoom:confirmed})):
          reject(Error('拍照失败，请重试。')),'image/jpeg',.94);
      };
      modal.showModal();
      video.srcObject=stream;armTimeout();
      video.play().then(()=>{
        if(!active)return;
        for(const {button,factor} of buttons){
          button.disabled=false;
          button.onclick=()=>choose(factor);
        }
        const initialLens=buttons.find(b=>b.factor===4)??buttons[0];
        choose(initialLens?.factor??null);next();
      }).catch(interrupted);
    });
  }finally{
    active=false;clearTimeout(timeout);
    if(video.cancelVideoFrameCallback)video.cancelVideoFrameCallback(frame);
    else cancelAnimationFrame(frame);
    window.removeEventListener('pagehide',leave);
    stream.getTracks().forEach(t=>t.stop());
    video.srcObject=null;
    leave();modal.remove();
  }
};
