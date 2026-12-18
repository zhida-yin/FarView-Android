(()=>{
'use strict';
const $=id=>document.getElementById(id);
const bridge=window.Garden;
const demo=new Map(),scratch=new Map();
const states=['home','work','book','detail','moviePanel'];
let entry,wide,near,target,items=[],quiz=[],answers=[],round=0,selected=0,scene='home',flow='',epoch=0;
let candidates=[];
let currentMovie,mediaItem,activeNear,frameRect,busy=false,timer,cancelRender,cvFailed=false,loadingCamera=false;
const pausePaint=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
const stamp=ms=>{
  const d=new Date(ms), pad=x=>String(x).padStart(2,'0');
  return d.getFullYear()+'.'+pad(d.getMonth()+1)+'.'+pad(d.getDate())+'  '+pad(d.getHours())+':'+pad(d.getMinutes());
};
function hint(msg,quiet=false){
  $('toast').className=quiet?'quiet':'';
  clearTimeout(timer);$('toast').textContent=msg;$('toast').hidden=false;
  timer=setTimeout(()=>{$('toast').hidden=true;},quiet?1700:3300);
}
// Consent is versioned in Android. Only reading bundled assets is allowed
// before agreement. The browser-only camera demo keeps its existing behaviour.
const agreed=()=>!bridge||bridge.privacyState()==='agreed';
function requestPrivacy(next){
  const prompt=$('consent');
  const decide=allow=>{
    bridge.setPrivacy(allow);
    prompt.close();
    if(allow&&agreed())next?.();
  };
  $('decline').onclick=()=>decide(false);
  $('agree').onclick=()=>decide(true);
  prompt.oncancel=e=>{e.preventDefault();decide(false);};
  prompt.showModal();
}
function openPolicy(){
  $('policyPage').showModal();
  $('policyPage').scrollTop=0;
}
$('readPolicy').onclick=$('openPolicy').onclick=openPolicy;
$('closePolicy').onclick=()=>$('policyPage').close();
$('openRights').onclick=()=>$('rights').showModal();
$('closeRights').onclick=()=>$('rights').close();
$('settings').onclick=()=>bridge.permissionSettings();
$('withdraw').onclick=()=>{
  $('dialog').close();
  dialog('撤回隐私同意？','撤回后将停止拍摄、定位和读取发现簿。已保存的记录会留在本机，再次同意后可查看。','撤回同意',()=>{
    bridge.setPrivacy(false);
    if(agreed()){hint('未能撤回，请重试。');return;}
    // Drop references to the last observation and its hidden view.
    openHome();
    $('mediaList').replaceChildren();
    $('picks').replaceChildren();
    $('stage').width=1;
    for(const id of ['title','place','rename','relocate'])$(id).value='';
    for(const id of ['when','entryTitle','placeLine','shotTime','guess','movieTitle','bookCount'])$(id).textContent='';
    quiz=[];activeNear=null;
    hint('已撤回同意，发现簿记录仍保存在本机。');
  });
};
function dialog(title,text,yes,fn,note='',cancel='取消'){
  $('aboutPrivacy').hidden=!bridge||title!=='关于望远';
  $('withdraw').hidden=!agreed();
  $('licenseBtn').textContent='查看摄影与开源许可';
  $('licenses').hidden=true;$('licenseBtn').hidden=title!=='关于望远';
  $('dialogTitle').textContent=title;$('bodyText').textContent=text;$('credits').textContent=note;
  $('no').textContent=cancel;$('no').hidden=title==='关于望远';
  $('yes').textContent=yes;
  $('yes').onclick=()=>{$('dialog').close();fn()};
  $('no').onclick=()=>$('dialog').close();
  $('dialog').showModal();
}
$('licenseBtn').onclick=async()=>{
  const el=$('licenses');
  if(!el.textContent){
    const url=await LocalVision.notices();
    try{el.textContent=await (await fetch(url)).text();}finally{URL.revokeObjectURL(url);}
  }
  el.hidden=!el.hidden;
  $('licenseBtn').textContent=el.hidden?'查看摄影与开源许可':'收起摄影与开源许可';
};
// The atlas is display-only. It never feeds an image into a user's journal.
const covers=JSON.parse($('coverInfo').textContent);
const coverBlobs=new Map(),reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
let order=shuffleCovers(),cursor=0,anchor=null,coverTimer,pendingCover,finishFade;
function shuffleCovers(previous){
  const deck=covers.map((_,i)=>i);
  for(let i=deck.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));
    [deck[i],deck[j]]=[deck[j],deck[i]];
  }
  if(deck.length>1&&deck[0]===previous){
    const j=1+Math.floor(Math.random()*(deck.length-1));
    [deck[0],deck[j]]=[deck[j],deck[0]];
  }
  return deck;
}
function stepCover(direction){
  const n=covers.length;
  if(n<2||scene!=='home'||document.hidden)return;
  // Keep a previous deck so reversing a swipe returns to the same photograph.
  if(cursor+direction>=order.length){
    order=order.slice(-n).concat(shuffleCovers(order[cursor]));cursor=n-1;
  }else if(cursor+direction<0){
    order=shuffleCovers(order[cursor]).reverse().concat(order.slice(0,n));cursor=n;
  }
  cursor+=direction;
  showCover();
}
function scheduleCover(){
  clearTimeout(coverTimer);
  if(scene==='home'&&!document.hidden&&!anchor&&covers.length>1)
    coverTimer=setTimeout(()=>stepCover(1),10000);
}
function discardCover(img){
  img.remove();source(img,null);
}
async function showCover(){
  clearTimeout(coverTimer);
  if(pendingCover)discardCover(pendingCover);
  const index=order[cursor],current=covers[index],key='cover-'+index;
  const img=pendingCover=new Image();
  img.draggable=false;img.alt=current.alt;img.style.objectPosition=current.position;
  try{
    if(bridge){
      if(!coverBlobs.has(key))coverBlobs.set(key,LocalVision.readBlob('asset',key,'image/jpeg'));
      img.src=URL.createObjectURL(coverBlobs.get(key));
    }else img.src='data:image/jpeg;base64,'+$(key).textContent;
    await img.decode();
  }catch{
    if(pendingCover===img){pendingCover=null;discardCover(img);scheduleCover();}
    return;
  }
  if(pendingCover!==img)return;
  pendingCover=null;
  finishFade?.();
  const old=$('cover');
  old.removeAttribute('id');old.setAttribute('aria-hidden','true');
  img.id='cover';old.after(img);
  $('region').textContent=current.location;$('placeName').textContent=current.title;
  if(old.hasAttribute('src')&&!reducedMotion.matches&&img.animate){
    // Keep the old image fully opaque underneath until its replacement is ready.
    const fade=img.animate([{opacity:0},{opacity:1}],{duration:900,easing:'ease-in-out'});
    const label=$('legend').animate([{opacity:0},{opacity:0,offset:.35},{opacity:1}],{duration:900});
    finishFade=fade.onfinish=()=>{
      fade.onfinish=null;fade.cancel();label.cancel();discardCover(old);finishFade=null;
    };
  }else discardCover(old);
  scheduleCover();
}
function syncCovers(){
  if(scene!=='home'||document.hidden){
    clearTimeout(coverTimer);anchor=null;
    if(pendingCover){discardCover(pendingCover);pendingCover=null;}
    finishFade?.();coverBlobs.clear();
  }else if(!$('cover').hasAttribute('src')&&!pendingCover)showCover();
  else scheduleCover();
}
document.addEventListener('visibilitychange',syncCovers);
$('atlas').onkeydown=e=>{
  if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
    e.preventDefault();stepCover(e.key==='ArrowRight'?1:-1);
  }
};
$('atlas').onpointerdown=e=>{
  if(!e.isPrimary||e.target.closest('button'))return;
  clearTimeout(coverTimer);
  anchor={x:e.clientX,y:e.clientY,id:e.pointerId};
  $('atlas').setPointerCapture(e.pointerId);
};
$('atlas').onpointercancel=()=>{anchor=null;scheduleCover();};
$('atlas').onpointerup=e=>{
  if(!anchor||anchor.id!==e.pointerId)return;
  const dx=e.clientX-anchor.x,dy=e.clientY-anchor.y;
  anchor=null;
  if(Math.abs(dx)>38&&Math.abs(dx)>Math.abs(dy)*1.25)stepCover(dx<0?1:-1);
  else scheduleCover();
};
function source(el,url) {
  const previous=el.getAttribute('src');
  if(url)el.src=url;
  else if(previous){
    el.removeAttribute('src');
    // Release a pending video read before revoking its URL when changing views.
    if(el instanceof HTMLMediaElement)el.load();
  }
  if(previous?.startsWith('blob:'))URL.revokeObjectURL(previous);
}
function show(view) {
  if(view!=='work'||flow!=='review'){
    if($('toast').className==='quiet')$('toast').hidden=true;
  }
  if(view!=='detail')clearAlbum();
  if(view!=='moviePanel'){$('player').pause();source($('player'),null);}
  if(view!=='book'){
    $('entries').querySelectorAll('img').forEach(i=>source(i,null));$('entries').replaceChildren();
  }
  scene=view;
  syncCovers();
  for(const id of states)$(id).hidden=id!==view;
  $('back').hidden=view==='home';
  const nav=view==='home'?$('homeActions'):$('bar');
  if($('history').parentElement!==nav)nav.append($('history'));
  $('history').hidden=view==='book';
  $('history').disabled=busy;
  document.body.dataset.view=view;
  const dark=view==='home'||view==='moviePanel';
  if(bridge)bridge.lightIcons(dark);
  document.querySelector('meta[name=theme-color]').content=dark?'#191d21':'#faf8f3';
  const title={book:'',detail:'发现详情',moviePanel:'分享短片',work:'远景观察'}[view];
  $('barTitle').hidden=!title;
  $('barTitle').textContent=title||'';
  window.scrollTo(0,0);
}
function action(id,label,fn){
  const el=$(id); el.hidden=!label;el.textContent=label||'';el.onclick=fn||null;
}
function openHome() {
  epoch++;busy=false;flow='';entry=null;wide=near=target=currentMovie=mediaItem=null;
  answers=[];items=[];candidates=[];show('home');
}
function status(mode,title,sub='',phase='busy') {
  flow=phase;busy=['busy','detailRead','encoding'].includes(flow);
  $('work').dataset.phase=phase;
  show('work');
  $('mode').textContent=mode;$('prompt').textContent=title;
  $('explanation').textContent=sub;$('explanation').hidden=!sub;
  $('notice').textContent='';
  $('picks').hidden=$('fields').hidden=$('guess').hidden=true;
  $('progress').hidden=flow!=='encoding';$('scan').hidden=!['busy','detailRead'].includes(phase);
  $('barTitle').textContent={review:'确认发现',encoding:'制作短片',detailRead:'识别特写',tele:'拍摄特写'}[phase]||'远景观察';
  $('hintStep').hidden=true;
  $('stage').setAttribute('aria-label',phase==='choose'?'轻点画面，选一处远景':'实拍照片与当前观察目标');
  for(const id of ['go','leftAction','rightAction'])action(id);
  requestAnimationFrame(draw);
}
function draw(){
  if(scene!=='work')return;
  const canvas=$('stage'),ctx=canvas.getContext('2d');
  const bounds=$('photoArea').getBoundingClientRect(),frame=$('frame');
  if(!bounds.width||!bounds.height)return;
  const image=['review','encoding','detailRead'].includes(flow)&&near?near:wide;
  if(!image){
    frame.style.width=frame.style.height='100%';
    ctx.clearRect(0,0,canvas.width,canvas.height);frameRect=null;return;
  }
  // No cropping. Keep even an edge target visible, with the frame fitted to
  // the actual image instead of extending a blurred copy into the margins.
  const k=Math.min(bounds.width/image.width,bounds.height/image.height);
  frame.style.width=(image.width*k)+'px';frame.style.height=(image.height*k)+'px';
  // Match high-density phones while bounding the backing store on tablets.
  const scale=Math.min(devicePixelRatio||1,4,Math.sqrt(5000000/(image.width*image.height*k*k)));
  const w=canvas.width=Math.round(image.width*k*scale);
  const h=canvas.height=Math.round(image.height*k*scale);
  frameRect={w,h};ctx.drawImage(image,0,0,w,h);
  if(!target||!['quiz','tele'].includes(flow))return;
  const ring=Observe.ring(target,w/scale,h/scale,8);
  const {cx,cy}=ring;
  const marker=FocusRing.stamp(ring,scale);
  ctx.save();
  ctx.scale(scale,scale);
  ctx.drawImage(marker.bitmap,cx-marker.width/2,cy-marker.height/2,marker.width,marker.height);
  ctx.restore();
  marker.bitmap.width=marker.bitmap.height=0;
}
new ResizeObserver(draw).observe($('photoArea'));
$('stage').onclick=e=>{
  if(!['choose','quiz','tele'].includes(flow)||!frameRect||busy)return;
  const bounds=$('stage').getBoundingClientRect();
  const px=(e.clientX-bounds.left)/bounds.width,py=(e.clientY-bounds.top)/bounds.height;
  if(px<0||py<0||px>1||py>1)return;
  const point=Observe.atPoint(wide,px,py,candidates);
  if(!point){hint('这里没有清晰的主体，请点在远处小物体的中央。');return;}
  if(flow==='choose'){startSights([point]);return;}
  if(items.some((item,i)=>i!==selected&&Observe.sameTarget(item.box,point))){
    hint('这一处已经圈过了，请换一个目标。');return;
  }
  if(point===target)return;
  // Replacing a misplaced ring invalidates only its own questions and answers.
  const previous=items[1-selected]?.quiz.map(q=>q.kind)||[];
  items[selected]={box:point,quiz:Observe.questions(wide,point,previous),answers:[]};
  selectTarget(selected);
};
async function decode(blob){
  const img=new Image();img.src=URL.createObjectURL(blob);
  try{
    await img.decode();
    const ratio=Math.min(1,1920/Math.max(img.naturalWidth,img.naturalHeight));
    const c=document.createElement('canvas');
    c.width=Math.max(1,Math.round(img.naturalWidth*ratio));c.height=Math.max(1,Math.round(img.naturalHeight*ratio));
    c.getContext('2d').drawImage(img,0,0,c.width,c.height);
    return c;
  }finally{URL.revokeObjectURL(img.src);}
}
function file(e,key) {
  if(!bridge)return scratch.get(e.id+'/'+key);
  return LocalVision.readBlob(e.id,key,key.endsWith('mp4')?'video/mp4':'image/jpeg');
}
function edit(name,place){
  if(!entry)return;
  if(bridge){
    const saved=bridge.edit(entry.id,name,place);
    if(!saved)throw Error('写入失败');
    entry=JSON.parse(saved);
  }else Object.assign(entry,{title:name,address:place});
}
function saveReview(){
  if(flow!=='review'||!entry)return;
  const title=$('title').value.trim()||entry.title;
  edit(title,$('place').value.trim());
}
async function take(tele=false) {
  if(busy||loadingCamera)return;
  if(!agreed()){requestPrivacy(()=>take(tele));return;}
  if(scene==='moviePanel')$('player').pause();
  if(tele&&flow==='review')saveReview();
  if(bridge){bridge.shoot(tele?entry.id:'');return;}
  loadingCamera=true;
  try{
    const blob=await window.liveCamera(tele);
    if(!blob)return;
    const at=Date.now(),id=tele?entry.id:String(at);
    const key=tele?'near-'+at+'.jpg':'wide.jpg';
    if(!tele){
      entry={id,title:'远处的风景',at,address:'',media:[]};
      scratch.set(id+'/thumb.jpg',blob);demo.set(id,entry);
    }
    scratch.set(id+'/'+key,blob);
    entry.media.push({at,type:tele?'near':'wide',key,zoom:blob.zoom,target:tele?target:undefined});
    await photo(entry);
  }catch(e){failed(e.message||'拍照未完成，请重试。');}
  finally{loadingCamera=false;}
}
async function photo(e){
  const rev=++epoch;
  clearTimeout(timer);$('toast').hidden=true;
  const shot=e.media[e.media.length-1];
  entry=e;activeNear=shot.type==='near'?shot.key:null;
  if(shot.type==='wide'){
    wide=near=target=null;cvFailed=false;answers=[];items=[];candidates=[];
    status('远景已入册','正在找远处的细节','照片只在本机分析，初次识别需要几秒。');
    wide=await decode(file(e,shot.key));draw();await pausePaint();
    // One low-resolution context pass, then the overlapping cross and
    // corners in order. No intermediate result can displace a chosen target.
    const objects=[],regions=Observe.tiles(wide);
    try{
      for(let i=-1;i<regions.length;i++){
        if(rev!==epoch)return;
        if(i>=0){
          $('hintStep').hidden=false;
          $('hintStep').textContent='观察区域　'+(i+1)+' / '+regions.length;
          await new Promise(requestAnimationFrame);
        }
        const detections=await LocalVision.detect(wide,regions[i]||null);
        for(const box of detections)objects.push({...box,region:i});
      }
    }catch{cvFailed=true;}
    if(rev!==epoch)return;
    candidates=Observe.ranked(wide,objects);
    const boxes=Observe.targets(wide,objects,candidates);
    if(!boxes.length){choosePoint();return;}
    startSights(boxes);
  }else{
    if(!wide||!target){
      wide=await decode(file(e,'wide.jpg'));
      target=shot.target||e.target;
      if(!target||target.fallback){choosePoint();return;}
      answers=e.sights?.find(s=>Observe.sameTarget(s.box,target))?.answers||[];
    }
    near=await decode(file(e,shot.key));
    status('特写已入册','正在看清细节','识别结果仅供参考，请以眼前的实物为准。','detailRead');
    await pausePaint();
    let result;
    try{
      const detections=await LocalVision.detect(near);
      result=FieldPairing.match(wide,target,near,detections,shot.zoom);
    }catch{cvFailed=true;}
    if(rev!==epoch)return;
    const matchState=result?.state||'uncertain';
    // The entry can already have a hand-written title from a retake or
    // the journal. Only enrich our own previous suggestion.
    const conclusion=result?.title||'';
    if(conclusion&&automaticTitle()&&entry.title!==conclusion)
      edit(conclusion,entry.address);
    if(bridge){
      const saved=bridge.pair(entry.id,shot.key,matchState,conclusion,result?.focus?JSON.stringify(result.focus):'');
      if(saved)entry=JSON.parse(saved);
    }else Object.assign(shot,{match:matchState,conclusion,focus:result?.focus});
    review();
    if(conclusion&&matchState!=='match'&&(target.named||matchState==='conflict'))
      hint('可能拍偏了，已按特写识别',true);
  }
}
function choosePoint(){
  target=null;items=[];quiz=[];answers=[];
  status('手动选景','选一处远景',cvFailed?'本机识别暂不可用，请点在远处物体的中央。':'没找到清晰的小目标。请点在远处物体的中央，或换个角度重拍。','choose');
  action('go','重拍远景',()=>take());
}
// The wide shot owns the pair of targets. Switching or revisiting reuses the
// original two questions and choices, so it can never generate a third round.
function startSights(boxes){
  items=[];
  for(const box of boxes.slice(0,2)){
    const previous=items[0]?.quiz.map(q=>q.kind)||[];
    items.push({box,quiz:Observe.questions(wide,box,previous),answers:[]});
  }
  selectTarget(0);
}
function saveTarget(sights) {
  if(!bridge){
    entry.target=target;
    if(sights)entry.sights=sights;
    return;
  }
  const saved=bridge.target(entry.id,JSON.stringify({...target,sights}));
  if(saved)entry=JSON.parse(saved);
  else hint('未能保存观察进度。');
}
function selectTarget(i,resuming=false) {
  selected=i;
  ({box:target,quiz,answers}=items[i]);
  if(!resuming&&entry.media.length===1){
    const prior=entry.target?.suggestion||'远处的风景';
    target.suggestion=Observe.title(target);
    if(entry.title===prior)edit(target.suggestion,entry.address);
  }
  saveTarget(items);
  if(answers.length===quiz.length){round=quiz.length-1;tele();return;}
  ask(answers.length);
}
function sightName(){
  return items.length>1?(selected?'第二处':'第一处'):'远景观察';
}
function shapeIcon(i){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 32 24');svg.setAttribute('aria-hidden','true');
  const shapes=target.scenic||target.manual?
    ['M2 16 Q9 2 16 12 T30 8','M2 19 L11 5 17 13 22 8 30 19Z','M9 20 A6 6 0 1 1 10 8 A7.5 7.5 0 0 1 24 10 A5 5 0 1 1 24 20Z']:
    ['M3 6h26v12H3Z','M7 3h18v18H7Z','M10 2h12v20H10Z'];
  const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',shapes[i]);
  svg.append(path);return svg;
}
function ask(n){
  const q=quiz[n];round=n;
  status(sightName(),q.q,q.kind==='motion'?'看一眼远处的实物，按你看到的选。':'抬头看实景，凭印象选。圈偏了可点图重选。','quiz');
  $('hintStep').hidden=false;$('hintStep').textContent='第 '+(n+1)+' / '+quiz.length+' 题';
  if(cvFailed&&!target.manual)$('notice').textContent='部分区域未能识别，圈偏了可点图重选。';
  const box=$('picks');box.hidden=false;box.replaceChildren();
  box.style.gridTemplateColumns='repeat('+q.options.length+',minmax(0,1fr))';
  q.options.forEach((name,i)=>{
    const b=document.createElement('button');b.className='option';
    if(answers[n]===name)b.classList.add('chosen');
    if(q.kind==='color'){
      const icon=document.createElement('i');icon.style.background=Observe.palette[name];b.append(icon);
    }else if(q.kind==='shape')b.append(shapeIcon(i));
    else{
      const mark=document.createElement('span');mark.textContent=['A','B','C'][i];b.append(mark);
    }
    b.append(document.createTextNode(name));
    b.onclick=()=>{
      answers[n]=name;saveTarget(items);
      if(n+1<quiz.length)ask(n+1);else tele();
    };
    box.append(b);
  });
  action('leftAction','重拍远景',()=>take());
  if(selected===1)action('rightAction','回到第一处',()=>selectTarget(0));
}
function tele(){
  status(sightName()+' · 已答两题','拍清圈里的景物','站在原处，对准目标，等画面清晰再拍。','tele');
  $('guess').hidden=false;$('guess').textContent='你的选择　'+answers.join(' · ');
  action('go','拍一张特写',()=>take(true));
  if(items.length===2){
    const other=1-selected;
    const switchLabel=other===0?'回到第一处':items[other].answers.length===2?'回到第二处':'再看第二处';
    action('rightAction',switchLabel,()=>selectTarget(other));
  }
}
function automaticTitle(){
  return entry.title===target.suggestion||entry.media.some(m=>m.conclusion===entry.title);
}
function review(){
  const conclusion=entry.media.find(m=>m.key===nearKey())?.conclusion;
  const sub=conclusion?'特写识别为「'+conclusion+'」，可修改特写上的标题。':'标题会浮现在特写画面上。';
  status('已存入发现簿','给发现起个名字',sub,'review');
  $('fields').hidden=false;
  // When revisiting an earlier take, use that photo's own result unless
  // the user has already named this discovery.
  $('title').value=automaticTitle()&&conclusion?conclusion:entry.title;$('place').value=entry.address;
  $('guess').hidden=!answers.length;$('guess').textContent='你的选择　'+answers.join(' · ');
  action('go','生成 6 秒短片',make);
  action('leftAction','重拍特写',()=>take(true));
  action('rightAction','只存照片',book);
}
function nearKey(){return activeNear||[...entry.media].reverse().find(m=>m.type==='near')?.key;}
async function make(){
  if(busy)return;
  saveReview();
  const shot=entry.media.find(m=>m.key===nearKey());
  const config={wide,near,target,zoom:shot?.zoom,focus:shot?.focus,caption:'圈里藏着什么？',answer:entry.title};
  status('短片合成','从远景走进细节','请保持页面打开，完成后会自动收入发现簿。','encoding');
  $('progress').value=0;
  action('leftAction','取消制作',abort);
  cancelRender=new AbortController();
  const signal=cancelRender.signal;
  try{
    // Use the bundled home-page face for both the browser and Android.
    await document.fonts?.ready;
    if(signal.aborted)return;
    if(bridge){
      bridge.make(entry.id,shot.key,JSON.stringify(ValleyFilm.android(config)));
      return;
    }
    const blob=await ValleyFilm.render(config,v=>$('progress').value=v*100,signal);
    const key='film-'+Date.now()+(blob.type==='video/mp4'?'.mp4':'.webm');
    scratch.set(entry.id+'/'+key,blob);
    const landscape=ValleyFilm.dimensions(wide,near).width===1280;
    entry.media.push({type:'film',key,at:Date.now(),title:entry.title,near:shot.key,target,landscape});movie(entry);
  }catch(e){if(e.name!=='AbortError')failed(e.message);}
}
function abort(){cancelRender?.abort();bridge?.cancel();review();}
function movie(e) {
  entry=e;busy=false;flow='movie';currentMovie=e.media[e.media.length-1];
  show('moviePanel');$('movieTitle').textContent=entry.title;
  const player=$('player');
  player.classList.toggle('landscape',currentMovie.landscape===true);
  // Leave the first few seconds free of transport controls. A tap or
  // keyboard focus restores native controls, as does a blocked autoplay.
  player.controls=false;
  const controls=()=>{player.controls=true;};
  player.onclick=player.onfocus=player.onended=controls;
  source(player,URL.createObjectURL(file(entry,currentMovie.key)));
  player.play().catch(controls);
}
async function sendItem(item,share){
  $('player').pause();$('replay').pause();
  if(bridge){bridge.export(entry.id,item.key,share);return;}
  const blob=file(entry,item.key);
  const f=new File([blob],'望远-'+item.key,{type:blob.type});
  if(share&&navigator.canShare?.({files:[f]})){
    try{await navigator.share({files:[f]});return;}catch(e){if(e.name==='AbortError')return;}
  }
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=f.name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),20000);
}
function listing(){return bridge?JSON.parse(bridge.list()):[...demo.values()].reverse();}
function book(){
  if(flow==='review')saveReview();
  epoch++;flow='book';busy=false;show('book');
  const canRead=agreed();
  const list=canRead?listing():[],box=$('entries');box.replaceChildren();
  $('emptyTitle').textContent=canRead?'还没有留下足迹':'发现簿已暂停';
  $('emptyHint').textContent=canRead?'拍一张远景，记下今天的发现。':'同意隐私政策后，可在本机查看和记录发现。';
  $('startFirst').textContent=canRead?'拍一张远景':'查看隐私说明';
  $('startFirst').onclick=canRead?()=>take():()=>requestPrivacy(book);
  const videos=list.reduce((s,e)=>s+e.media.filter(m=>m.type==='film').length,0);
  $('bookCount').textContent=list.length+' 次发现　·　'+videos+' 段短片';
  $('empty').hidden=!!list.length;$('bookCount').hidden=!list.length;
  const observer=window.IntersectionObserver?new IntersectionObserver(rows=>{
    for(const row of rows)if(row.isIntersecting){
      observer.unobserve(row.target);
      if(row.target.isConnected)row.target.loadPhoto();
    }
  },{rootMargin:'200px'}):null;
  for(const e of list) {
    const button=document.createElement('button');button.className='entry';
    const img=new Image();img.alt='';
    if(e.target){
      const {x,y,w,h}=e.target;
      img.style.objectPosition=((x+w/2)*100)+'% '+((y+h/2)*100)+'%';
    }
    img.loadPhoto=()=>{try{source(img,URL.createObjectURL(file(e,'thumb.jpg')));}catch{}};
    const content=document.createElement('div');
    const count=e.media.filter(m=>m.type==='film').length;
    const name=document.createElement('strong');name.textContent=e.title;
    const date=document.createElement('small');date.textContent=stamp(e.at);
    const place=document.createElement('small');place.textContent=e.address||'地点待补记';
    const badge=document.createElement('em');
    badge.textContent=(e.media.length-count)+' 张照片'+(count?' · '+count+' 段短片':'');
    content.append(name,date,place,badge);
    button.append(img,content);button.onclick=()=>detail(e);box.append(button);
    if(observer)observer.observe(img);else img.loadPhoto();
  }
}
const replay=$('replay'),playFilm=$('playFilm'),filmPoster=$('filmPoster');
function showPoster(){
  replay.controls=false;
  playFilm.hidden=false;
  playFilm.disabled=false;
}
function clearAlbum(){
  replay.pause();
  showPoster();
  filmPoster.hidden=true;
  for(const el of [replay,filmPoster,$('picture')])source(el,null);
}
async function loadPoster(e,film){
  // A discovery may contain several retakes. Older films without a link
  // can only have used a photo already in the journal at that point.
  const near=film.near||e.media.slice(0,e.media.indexOf(film)).reverse().find(m=>m.type==='near')?.key;
  for(const key of [near,'wide.jpg','thumb.jpg']){
    if(!key)continue;
    let url;
    try{url=URL.createObjectURL(file(e,key));}catch{continue;}
    source(filmPoster,url);
    try{await filmPoster.decode();}
    catch{
      if(filmPoster.src!==url)return;
      source(filmPoster,null);
      continue;
    }
    if(filmPoster.src===url)filmPoster.hidden=false;
    return;
  }
}
function replayFailed(){
  showPoster();
  source(replay,null);
  hint('短片暂时无法播放，请重试。');
}
playFilm.onclick=async()=>{
  if(scene!=='detail'||mediaItem?.type!=='film'||playFilm.disabled)return;
  playFilm.disabled=true;
  let url=replay.getAttribute('src');
  try{
    // Reading an entire MP4 through the Android bridge is only needed on tap.
    if(!url){url=URL.createObjectURL(file(entry,mediaItem.key));source(replay,url);}
    await replay.play();
    if(replay.src!==url||replay.ended)return;
    replay.controls=true;
    playFilm.hidden=true;
  }catch{
    if(replay.getAttribute('src')===url)replayFailed();
  }
};
replay.onended=()=>{if(replay.ended)showPoster();};
replay.onerror=()=>{if(replay.error)replayFailed();};
function detail(e){
  flow='detail';busy=false;entry=e;activeNear=null;show('detail');
  $('when').textContent=stamp(e.at);$('entryTitle').textContent=$('rename').value=e.title;$('relocate').value=e.address;
  $('metadata').open=false;
  $('placeLine').textContent=e.address||'补记地点';
  const box=$('mediaList');box.replaceChildren();
  const counts={near:0,film:0};
  for(const m of e.media){
    const btn=document.createElement('button');
    btn.textContent=m.type==='wide'?'远景':(m.type==='near'?'特写 ':'短片 ')+(++counts[m.type]);
    btn.onclick=()=>{
      mediaItem=m;
      for(const item of box.children){
        item.classList.toggle('chosen',item===btn);
        item.setAttribute('aria-pressed',String(item===btn));
      }
      if(btn.offsetLeft<box.scrollLeft+box.offsetLeft||btn.offsetLeft+btn.offsetWidth>box.scrollLeft+box.offsetLeft+box.clientWidth)
        box.scrollLeft=btn.offsetLeft-box.offsetLeft-(box.clientWidth-btn.offsetWidth)/2;
      const video=m.type==='film';
      clearAlbum();
      $('picture').hidden=video;
      $('replayFrame').hidden=!video;
      $('sendAgain').hidden=$('saveAgain').hidden=!video;
      $('continue').className=video?'subtle':'btn';
      $('shotTime').textContent=(video?'生成于 ':'拍摄于 ')+stamp(m.at)+(m.title||m.conclusion?'　'+(m.title||m.conclusion):'')
        +(m.zoom?'　'+m.zoom+'×':'');
      if(video){
        // Files made before 0.2.8 are always portrait.
        $('replayFrame').classList.toggle('landscape',m.landscape===true);
        loadPoster(e,m);return;
      }
      try{source($('picture'),URL.createObjectURL(file(e,m.key)));}
      catch{hint('无法读取这份记录。');}
    };
    box.append(btn);
  }
  box.lastElementChild.click();
  const makeLabel=e.media.some(m=>m.type==='film')?'重新制作短片':'制作 6 秒短片';
  action('continue',nearKey()?makeLabel:'继续观察',async()=>{
    if(busy)return;
    edit($('rename').value,$('relocate').value);
    const session=++epoch;
    busy=true;$('history').disabled=true;answers=[];cvFailed=false;candidates=[];
    activeNear=mediaItem?.type==='near'?mediaItem.key:mediaItem?.near;
    try{
      wide=await decode(file(entry,'wide.jpg'));near=null;
      items=entry.sights?.slice(0,2)||[];
      const key=nearKey();
      target=mediaItem?.target||entry.media.find(m=>m.key===key)?.target||entry.target;
      if(key){
        if(!target||target.fallback){choosePoint();return;}
        near=await decode(file(entry,key));
        if(session!==epoch)return;
        saveTarget();
        answers=items.find(s=>Observe.sameTarget(s.box,target))?.answers||[];
        review();
      }else if(items.length){
        const index=target?items.findIndex(s=>Observe.sameTarget(s.box,target)):0;
        selectTarget(Math.max(0,index),true);
      }else if(target&&!target.fallback){
        items=[{box:target,quiz:Observe.questions(wide,target),answers:[]}];
        selectTarget(0,true);
      }else await photo(entry);
    }catch{busy=false;failed('未能重新打开照片。');}
  });
}
$('saveMeta').onclick=()=>{
  edit($('rename').value,$('relocate').value);
  $('entryTitle').textContent=entry.title;
  $('placeLine').textContent=entry.address||'补记地点';$('metadata').open=false;
  hint('已保存修改');
};
$('erase').onclick=()=>dialog('删除这次发现？','这条记录的远景、特写和短片将从本机删除，已导出的文件会保留。','删除',()=>{
  if(bridge&&!bridge.erase(entry.id)){hint('未能删除，请稍后重试。');return;}
  if(!bridge){demo.delete(entry.id);for(const k of scratch.keys())if(k.startsWith(entry.id+'/'))scratch.delete(k);}
  entry=null;book();
});
$('aboutBtn').onclick=()=>dialog('关于望远',
  '抬眼看远处，再用镜头看清细节。照片在本机识别，每张最多选两处，各问两题。'+
  (bridge?'首次拍摄会询问大致位置，拒绝也能拍。允许后，地点会记入发现簿，系统地址服务可能联网。卸载前请导出要保留的短片。':'网页预览只在当前页面保留记录。'),
  '知道了',()=>{},'图标为 AI 生成的梯田景观。首页六幅实景照片的署名和来源见摄影许可。字体采用 Noto Serif SC。本机识别使用 YOLOv8n-OIV7 与 ONNX Runtime Web。','关闭');
$('share').onclick=()=>sendItem(currentMovie,true);
$('save').onclick=()=>sendItem(currentMovie,false);
$('sendAgain').onclick=()=>sendItem(mediaItem,true);
$('saveAgain').onclick=()=>sendItem(mediaItem,false);
$('openCam').onclick=$('startFirst').onclick=()=>take();
$('history').onclick=book;
$('restart').onclick=()=>take();
function back(){
  for(const id of ['policyPage','rights','consent','dialog']){
    if(!$(id).open)continue;
    if(id==='consent')$('decline').click();else $(id).close();
    return;
  }
  if(flow==='encoding'){abort();return;}
  if(busy){hint('正在处理，请稍候。');return;}
  if(scene==='home'){bridge?.exit();return;}
  if(scene==='detail'||scene==='moviePanel'){book();return;}
  if(flow==='review'){saveReview();detail(entry);return;}
  if(flow==='quiz'&&round>0){ask(round-1);return;}
  if(flow==='quiz'&&selected===1){selectTarget(0);return;}
  if(flow==='tele'&&quiz.length){ask(round);return;}
  openHome();
}
$('back').onclick=back;
function failed(msg){
  const prior=flow;
  busy=false;$('history').disabled=false;
  if(prior==='encoding'&&entry)review();
  else if(prior==='busy'||prior==='detailRead'){
    if(entry)detail(entry);else openHome();
  }
  hint(msg);
}
window.fromDevice=async(kind,payload)=>{
  try{
    if(bridge&&!['insets','back','cancel','error'].includes(kind)&&!agreed())return;
    if(kind==='insets'){
      // The photo stays edge to edge. Position only controls and reading surfaces inside the bars.
      const values=JSON.parse(payload);
      ['top','right','bottom','left'].forEach((edge,i)=>{
        if(Number.isFinite(values[i]))document.documentElement.style.setProperty('--safe-'+edge,values[i]+'px');
      });
      return;
    }
    if(kind==='back')back();
    if(kind==='error')failed(payload);
    if(kind==='photo')await photo(JSON.parse(payload));
    if(kind==='film')movie(JSON.parse(payload));
    if(kind==='reading'){busy=true;$('history').disabled=true;clearTimeout(timer);timer=setTimeout(()=>hint('正在整理照片…'),550);}
    if(kind==='progress')$('progress').value=Number(payload);
    if(kind==='place'){
      const saved=JSON.parse(payload);
      if(scene==='book')book();
      if(entry?.id===saved.id){
        entry.address=saved.address;
        if(flow==='review'&&!$('place').value)$('place').value=saved.address;
        if(scene==='detail'){
          if(!$('relocate').value)$('relocate').value=saved.address;
          $('placeLine').textContent=saved.address||'补记地点';
        }
      }
    }
  }catch(e){failed('这一步没有完成，可在发现簿中查看已保存的照片。');}
};
$('splash').hidden=true;$('openCam').hidden=false;
syncCovers();
if(bridge&&bridge.privacyState()==='pending')requestPrivacy();
})();
