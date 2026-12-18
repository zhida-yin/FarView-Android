// The APK and single-file browser preview both contain the complete detector.
window.LocalVision=(()=>{
  'use strict';
  const size=640,pixels=size*size,anchors=8400,classes=601;
  const full={x:0,y:0,w:1,h:1};
  const clamp=v=>Math.min(1,Math.max(0,v));

  function bytes(b64){
    if(Uint8Array.fromBase64)return Uint8Array.fromBase64(b64);
    const binary=atob(b64),data=new Uint8Array(binary.length);
    for(let i=0;i<binary.length;i++)data[i]=binary.charCodeAt(i);
    return data;
  }
  function readBlob(id,key,type){
    const parts=[];
    for(let i=0;i<512;i++){
      const chunk=window.Garden.read(id,key,i);
      if(!chunk)break;
      parts.push(bytes(chunk));
    }
    if(!parts.length)throw Error('无法读取本地文件。');
    return new Blob(parts,{type});
  }
  async function asset(id,type){
    if(window.Garden)return readBlob('asset',id,type);
    if(!window.DecompressionStream)throw Error('请升级手机浏览器后重试。');
    const packed=bytes(document.getElementById(id).textContent);
    const stream=new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream,{headers:{'Content-Type':type}}).blob();
  }
  async function notices(){
    return URL.createObjectURL(await asset('notices','text/plain;charset=utf-8'));
  }
  async function load(){
    const [loader,wasm,model]=await Promise.all([
      asset('ort-mjs','text/javascript'),asset('ort-wasm','application/wasm'),
      asset('yolo-640','application/octet-stream')
    ]);
    const paths={};
    let session,input;
    try{
      paths.mjs=URL.createObjectURL(loader);
      paths.wasm=URL.createObjectURL(wasm);
      ort.env.wasm.numThreads=1;
      ort.env.wasm.proxy=false;
      ort.env.wasm.wasmPaths=paths;
      session=await ort.InferenceSession.create(new Uint8Array(await model.arrayBuffer()),{
        executionProviders:['wasm'],executionMode:'sequential',graphOptimizationLevel:'all'
      });
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=size;
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      input=new ort.Tensor('float32',new Float32Array(3*pixels),[1,3,size,size]);
      return {ctx,session,input,score:new Float32Array(anchors),id:new Uint16Array(anchors)};
    }catch(error){
      input?.dispose();
      await session?.release();
      throw error;
    }finally{
      for(const url of Object.values(paths))URL.revokeObjectURL(url);
    }
  }

  // Letterbox with the training padding colour and pack RGB in CHW order.
  function prepare({ctx,input},canvas,r){
    const sw=canvas.width*r.w,sh=canvas.height*r.h,scale=size/Math.max(sw,sh);
    const w=Math.max(1,Math.round(sw*scale)),h=Math.max(1,Math.round(sh*scale));
    const left=Math.floor((size-w)/2),top=Math.floor((size-h)/2);
    ctx.fillStyle='#727272';
    ctx.fillRect(0,0,size,size);
    ctx.drawImage(canvas,canvas.width*r.x,canvas.height*r.y,sw,sh,left,top,w,h);
    const rgba=ctx.getImageData(0,0,size,size).data,x=input.data;
    for(let i=0,j=0;i<pixels;i++,j+=4){
      x[i]=rgba[j]/255;
      x[i+pixels]=rgba[j+1]/255;
      x[i+2*pixels]=rgba[j+2]/255;
    }
    return {left,top,w,h};
  }
  function iou(a,b){
    const w=Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x));
    const h=Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
    return w*h/(a.w*a.h+b.w*b.h-w*h);
  }
  function decode({score,id},output,r,{left,top,w,h}){
    // [1,605,8400] stores 4 box channels followed by one score plane per class.
    if(output.dims.join(',')!=='1,605,8400')throw Error('检测模型输出尺寸不符。');
    const data=output.data,n=anchors;
    score.fill(0);
    for(let k=0;k<classes;k++){
      const offset=(k+4)*n;
      for(let i=0;i<n;i++){
        const p=data[offset+i];
        if(p>score[i]){score[i]=p;id[i]=k;}
      }
    }
    const candidates=[];
    for(let i=0;i<n;i++){
      if(score[i]<.12)continue;
      const cx=data[i]-left,cy=data[i+n]-top,dx=data[i+2*n]/2,dy=data[i+3*n]/2;
      const x=clamp((cx-dx)/w),y=clamp((cy-dy)/h);
      const right=clamp((cx+dx)/w),bottom=clamp((cy+dy)/h);
      if(!(right>x&&bottom>y))continue;
      // Reject cut-off fragments only at internal crop edges.
      if((r.x>0&&x<.025)||(r.y>0&&y<.025)||
         (r.x+r.w<1-1e-6&&right>.975)||(r.y+r.h<1-1e-6&&bottom>.975))continue;
      const label=FieldLabels.object(id[i]);
      if(!label)continue;
      candidates.push({classId:id[i],label,score:score[i],x:r.x+x*r.w,y:r.y+y*r.h,
        w:(right-x)*r.w,h:(bottom-y)*r.h});
    }
    const kept=[];
    for(const box of candidates.sort((a,b)=>b.score-a.score)){
      if(!kept.some(b=>b.classId===box.classId&&iou(b,box)>.70))kept.push(box);
      if(kept.length===60)break;
    }
    return kept.map(({classId,...box})=>box);
  }

  let detector,pending=Promise.resolve();
  async function predict(canvas,region){
    detector ||= await load();
    const {session,input}=detector,r=region||full;
    // ORT Web 1.22 skips the WASM-to-CPU copy for preallocated fetches.
    // Keep the input and decoding buffers, release each output immediately.
    let output;
    try{
      const transform=prepare(detector,canvas,r);
      const result=await session.run({[session.inputNames[0]]:input});
      output=result[session.outputNames[0]];
      return decode(detector,output,r,transform);
    }catch(error){
      detector=null;
      input.dispose();
      await session.release();
      throw error;
    }finally{output?.dispose();}
  }
  // A second request must not overwrite the first one's shared input.
  function detect(canvas,region=null){
    const result=pending.then(()=>predict(canvas,region));
    pending=result.catch(()=>{});
    return result;
  }
  return {detect,notices,readBlob};
})();
