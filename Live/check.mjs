// Run after the signed APK has been built. Does not open or modify a user's album.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {privacy} from './privacy.mjs';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import vm from 'node:vm';
process.chdir(join(import.meta.dirname,'..'));
const read=path=>readFileSync(path,'utf8');
function asset(key){
  return execFileSync('/usr/bin/unzip',['-p','dist/FarView.apk','assets/'+key],{maxBuffer:32*1024*1024});
}
for(const key of ['index.html','ort-mjs','ort-wasm','yolo-640','notices','privacy-version']){
  assert(asset(key).equals(readFileSync('Android/assets/'+key)),key+' mismatched');
}
const packaged=execFileSync('/usr/bin/unzip',['-Z','-1','dist/FarView.apk'],{encoding:'utf8'}).split('\n');
for(const old of ['classifier','detector','engine','loader-js'])assert(!packaged.includes('assets/'+old));
assert(asset('yolo-640').equals(readFileSync('Live/assets/yolov8n-oiv7.onnx')));
const manifest=read('Android/AndroidManifest.xml');
assert(!manifest.includes('permission.INTERNET'));
assert(!manifest.includes('permission.READ_EXTERNAL_STORAGE'));
const main=read('Android/src/cn/farview/discover/MainActivity.java');
const page=asset('index.html').toString();
assert(!page.includes('@@PLACES@@'));
const sources=JSON.parse(read('Live/assets/places.json'));
const credits=asset('notices').toString();
assert.equal(sources.length,6);
assert(credits.includes('Ultralytics YOLOv8n-OIV7')&&credits.includes('ONNX Runtime Web'));
assert(!/Efficient(Net|Det)|MediaPipe|LocalVision\.(classify|distant)/.test(page));
assert(main.includes('cover-[0-5]'));
for(const [i,photo] of sources.entries()){
  assert(asset('cover-'+i).equals(readFileSync('Live/assets/places/'+photo.id+'.jpg')));
  assert(page.includes(photo.title));
  for(const field of ['author','source','terms'])assert(credits.includes(photo[field]));
}
assert(!page.includes('window.Garden='));
assert(!page.includes('@@SERIF@@'));
assert(page.includes('生成 6 秒短片')&&!page.includes('5 秒短片'));
await import('./check-film.mjs');
assert(!/nextView|pictureIndex|totalViews|\.land:after\{/.test(page));
assert(manifest.includes('android:targetSdkVersion="36"'));
const policy=page.match(/<article class="policy">[\s\S]+?<\/article>/)?.[0];
assert(policy&&read('dist/privacy.html').includes(policy),'APK and public privacy policy differ');
assert.equal(createHash('sha256').update(policy).digest('hex'),asset('privacy-version').toString());
assert(!page.includes('@@POLICY'));
assert.throws(()=>privacy({name:'',email:''}));
const publicExample=privacy({name:'A & B',email:'privacy@example.org'});
assert(publicExample.article.includes('A &amp; B'));
assert.notEqual(publicExample.version,privacy().version);
if(process.argv.includes('--store'))assert(!policy.includes('本地试用版'),'missing publisher details');
if(process.argv.includes('--bundle')){
  const bundle=key=>execFileSync('/usr/bin/unzip',['-p','dist/FarView.aab','base/'+key],{maxBuffer:32*1024*1024});
  const entries=packaged;
  for(const name of entries.filter(s=>s.startsWith('assets/')||s==='classes.dex')){
    const apkFile=execFileSync('/usr/bin/unzip',['-p','dist/FarView.apk',name],{maxBuffer:32*1024*1024});
    assert(bundle(name==='classes.dex'?'dex/classes.dex':name).equals(apkFile),name+' differs in bundle');
  }
  console.log('PASS: Android 16, offline privacy policy, APK and bundle assets and DEX agree');
}

// Exercise the real home page timer, including reshuffling across deck
// boundaries. Replace only the DOM, image decoder and wall clock.
async function checkCovers(){
  const nodes={},timers=new Map(),events={};
  class Image {
    style={};
    getAttribute(k){return this[k];}
    hasAttribute(k){return k in this;}
    setAttribute(k,v){this[k]=v;}
    removeAttribute(k){delete this[k];}
    after(img){nodes[img.id]=img;}
    remove(){}
    async decode(){}
  }
  const document={
    getElementById:id=>nodes[id]??=new Image(),
    addEventListener:(name,listener)=>events[name]=listener
  };
  document.getElementById('coverInfo').textContent=JSON.stringify(sources);
  sources.forEach((s,i)=>document.getElementById('cover-'+i).textContent=s.id);
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  vm.runInNewContext(read('Live/app.js'),{
    window:{},document,Image,HTMLMediaElement:class{},ResizeObserver:class{observe(){}},
    matchMedia:()=>({matches:true}),
    setTimeout:(fn,delay)=>{timers.set(fn,delay);return fn;},
    clearTimeout:fn=>timers.delete(fn)
  });
  await tick();
  const seen=new Set();
  for(let i=0;i<3*sources.length;i++){
    if(i%sources.length===0)seen.clear();
    const current=nodes.placeName.textContent;
    const photo=sources.find(s=>s.title===current);
    assert(photo&&!seen.has(current));
    seen.add(current);
    assert(nodes.cover.src.endsWith(','+photo.id));
    assert.equal(nodes.region.textContent,photo.location);
    assert.equal(timers.size,1);
    const [[next,delay]]=timers;
    assert.equal(delay,10000);
    timers.delete(next);
    next();await tick();
    assert.notEqual(nodes.placeName.textContent,current);
  }
  document.hidden=true;events.visibilitychange();
  assert.equal(timers.size,0);
  document.hidden=false;events.visibilitychange();
  assert.equal(timers.size,1);
}
await checkCovers();
// Open a real detail view with a tiny in-memory journal. The most recent
// film deliberately uses the first take, not the most recent photo.
async function checkReplay(){
  const nodes={},reads=[],released=[];
  class Element {
    children=[];style={};classList={toggle(k,enabled){this[k]=enabled;}};
    append(...items){this.children.push(...items);}
    replaceChildren(){this.children=[];}
    get lastElementChild(){return this.children.at(-1);}
    click(){return this.onclick();}
    getAttribute(k){return this[k]??null;}
    setAttribute(k,v){this[k]=v;}
    removeAttribute(k){delete this[k];}
    querySelectorAll(){return [];}
    async decode(){}
  }
  class Video extends Element {
    async play(){this.ended=false;}
    pause(){}
    load(){}
  }
  const media=[
    {type:'wide',key:'wide.jpg'},{type:'near',key:'1.jpg'},{type:'near',key:'2.jpg'},
    {type:'film',key:'old.mp4'},{type:'film',key:'new.mp4',near:'1.jpg',landscape:true}
  ];
  const Garden={privacyState:()=>'agreed',lightIcons(){},list:()=>JSON.stringify([{id:'a',media}])};
  const document={
    hidden:true,body:{dataset:{}},addEventListener(){},querySelector:()=>new Element(),
    getElementById:id=>nodes[id]??=(['replay','player'].includes(id)?new Video():new Element()),
    createElement:()=>new Element()
  };
  document.getElementById('coverInfo').textContent=JSON.stringify(sources);
  vm.runInNewContext(read('Live/app.js'),{
    window:{Garden,scrollTo(){}},document,Image:Element,HTMLMediaElement:Video,clearTimeout,
    ResizeObserver:class{observe(){}},matchMedia:()=>({matches:true}),
    URL:{createObjectURL:key=>'blob:'+key,revokeObjectURL:url=>released.push(url)},
    LocalVision:{readBlob(id,key){reads.push(key);return key;}}
  });
  nodes.history.click();
  nodes.entries.lastElementChild.click();
  await new Promise(resolve=>setImmediate(resolve));
  const {filmPoster,playFilm,replay,mediaList}=nodes;
  assert.deepEqual(reads,['thumb.jpg','1.jpg']);
  assert.equal(nodes.replayFrame.classList.landscape,true);
  assert.equal(filmPoster.src,'blob:1.jpg');
  assert(!filmPoster.hidden&&!playFilm.hidden&&!replay.controls);
  await playFilm.click();
  assert.equal(replay.src,'blob:new.mp4');
  assert(playFilm.hidden&&replay.controls);
  replay.ended=true;replay.onended();
  assert(!playFilm.hidden&&!playFilm.disabled&&!replay.controls);
  mediaList.children[3].click();
  assert.equal(nodes.replayFrame.classList.landscape,false);
  assert.equal(filmPoster.src,'blob:2.jpg');
  assert(released.includes('blob:new.mp4')&&released.includes('blob:1.jpg'));
  nodes.back.click();
  assert(released.includes('blob:2.jpg')&&!filmPoster.src);
  console.log('PASS: per-film and legacy posters, lazy playback, end screen and URL cleanup');
}
await checkReplay();
assert(asset('notices').toString().includes('SIL OPEN FONT LICENSE'));
assert(!/fromGallery|albumBtn|cameraInput|useLocation|locationOn|从相册选|用系统相机|type=["']file/.test(page));
assert(!/ACTION_(OPEN_DOCUMENT|IMAGE_CAPTURE|GET_CONTENT|PICK)|useLocation|locationOn/.test(main));
assert(main.includes('public void shoot(String id)'));
assert(main.includes('new Intent(this,CameraActivity.class)'));
assert(main.includes('getBoolean("locationAsked",false)'));
for(const [,method] of read('Live/app.js').matchAll(/\bbridge\??\.(\w+)\(/g)){
  assert(new RegExp('@JavascriptInterface public (?:synchronized )?\\w+ '+method+'\\(').test(main),method);
}
const window={};
// Simulate source-rectangle sampling, not just a resized copy of the full
// image. A question that accidentally samples a neighbour must fail here.
const sky=[158,184,224],land=[53,105,44],ink=[30,30,30],white=[240,240,240];
let scene=()=>white;
const document={createElement(){
  let crop;
  return {getContext:()=>({
    drawImage(image,sx,sy,sw,sh,...dest){
      crop=dest.length?[sx/image.width,sy/image.height,sw/image.width,sh/image.height]:[0,0,1,1];
    },
    getImageData(x,y,w,h){
      const data=new Uint8ClampedArray(w*h*4);
      for(let j=0;j<h;j++)for(let i=0;i<w;i++){
        const u=crop[0]+(i+.5)*crop[2]/w,v=crop[1]+(j+.5)*crop[3]/h;
        if(u>=0&&v>=0&&u<1&&v<1)data.set([...scene(u,v),255],4*(j*w+i));
      }
      return {data};
    }
  })};
}};
await import('./check-questions.mjs');
for(const file of ['marker','observe','scenery','labels','vision','questions','pairing']){
  vm.runInNewContext(read('Live/'+file+'.js'),{window,document,atob,Blob,Uint8Array});
}
for(const name of ['yolo-640','ort-wasm','ort-mjs']){
  const data=asset(name);
  window.Garden={read:(id,k,i)=>data.subarray(i*196608,(i+1)*196608).toString('base64')};
  const blob=window.LocalVision.readBlob('asset',name,'application/octet-stream');
  assert(data.equals(Buffer.from(await blob.arrayBuffer())));
}
const O=window.Observe;
const image={width:1600,height:1200};
const far={x:.30,y:.21,w:.054,h:.07,score:.83,label:'小鸟'};
const duplicate={...far,x:.304,score:.64,region:0},other={...far,x:.74,w:.09,h:.105,label:'船',score:.95};
const near={x:.1,y:.45,w:.58,h:.51,label:'汽车',score:.99};
const inside=(b,u,v)=>u>b.x&&v>b.y&&u<b.x+b.w&&v<b.y+b.h;
function checkQuestions(canvas,box){
  const questions=O.questions(canvas,box);
  assert.equal(questions.length,2);
  assert.notEqual(questions[0].kind,questions[1].kind);
  for(const q of questions){
    assert.equal(new Set(q.options).size,3);
    assert(q.answer===null||q.options.includes(q.answer));
  }
  return questions;
}
for(const [width,height] of [[1800,1200],[1080,1920],[1920,1080],[500,500]]){
  const canvas={width,height};
  for(const negative of [
    ()=>white,(u,v)=>u>.45?ink:white,(u,v)=>v<.30+.3*u?sky:land,
    (u,v)=>u>.25&&u<.75&&v>.18&&v<.77?ink:sky,
    (u,v)=>Math.abs(u-.4)<.015||Math.abs(v-.25)<.016?ink:sky,
    (u,v)=>Math.abs(v-.83*u-.05)<.02?ink:sky,
    (u,v)=>Math.floor(u*37)%2?ink:sky,
    (u,v)=>Math.hypot(u-.55,v-.81)<.04?ink:sky
  ]){
    scene=negative;
    assert.equal(O.targets(canvas,[]).length,0,'empty, edges, frames or foreground');
  }
  scene=(u,v)=>v<.3+.9*Math.min(Math.abs(u-.22),Math.abs(u-.78))?sky:land;
  const peaks=O.targets(canvas);
  assert.equal(peaks.length,2);
  for(const t of peaks){
    assert(t.x>=0&&t.y>=0&&t.x+t.w<=1&&t.y+t.h<=1&&t.w*t.h<=.015);
    assert(checkQuestions(canvas,t).every(q=>q.kind!=='category'));
  }
  assert.equal(O.targets(canvas,[{...far,label:'窗帘',score:.8}]).length,0);
}
const cx=far.x+far.w/2,cy=far.y+far.h/2;
for(const edge of [()=>white,(u,v)=>u<cx?white:ink,(u,v)=>v<cy?white:ink,
  (u,v)=>Math.abs(u-cx)<.008?ink:white,(u,v)=>u<cx&&v<cy?ink:white]){
  scene=edge;
  assert.equal(O.targets(image,[far]).length,0,'empty or off-centre detector result');
  assert.equal(O.atPoint(image,cx,cy),null,'empty or edge tap');
}
const red=[222,55,46],blue=[45,102,222];
scene=(u,v)=>inside(far,u,v)?red:inside(other,u,v)?blue:white;
const boxes=O.targets(image,[near,duplicate,other,far]);
assert.equal(boxes.length,2);
assert.equal(boxes[0].label,far.label);
assert.equal(boxes[0].support,2);
assert.equal(boxes[1].label,other.label);
assert(O.sameTarget(duplicate,far));
assert(!O.sameTarget(far,other));
assert.equal(O.title(boxes[0]),'红色的小鸟');
assert.equal(O.title(boxes[1]),'蓝色的船');
assert.equal(O.title({...far,named:true,color:'白色',label:'建筑物'}),'白色的楼房');
for(const t of boxes)checkQuestions(image,t);
assert.equal(O.ring(far,1600,1200).cx,cx*1600);
assert.equal(O.ring(far,1600,1200).cy,cy*1200);
// Pin the aspect ratio even if a small target needs extra breathing room.
for(const [w,h] of [[390,520],[1920,1080],[720,1280]]){
  for(const [bw,bh] of [[.02,.2],[.24,.03],[.016,.031],[.07,.07]]){
    for(const min of [0,8]){
      const r=O.ring({x:.36,y:.24,w:bw,h:bh},w,h,min);
      assert(Math.abs(r.rx/r.ry-(bw*w)/(bh*h))<1e-6);
      assert(r.rx>=bw*w*.66 && r.ry>=bh*h*.66);
    }
  }
}
const tap=O.atPoint(image,cx,cy);
assert(tap&&tap.manual);
assert(checkQuestions(image,tap).every(q=>q.kind!=='category'));
assert.equal(O.atPoint(image,cx,cy,boxes),boxes[0]);
const weak={...far,score:.27,region:0};
assert.equal(O.targets(image,[weak]).length,0);
assert.equal(O.targets(image,[weak,{...weak}]).length,0,'same tile is only one vote');
assert.equal(O.targets(image,[weak,{...weak,region:1}]).length,1);
assert.equal(O.targets(image,[far,{...near,x:.22,y:.19}]).length,0,'part of foreground');
for(const t of [{...far,y:.8},{...far,x:0},{...far,w:.2,h:.17},{...far,w:.005,h:.005}]){
  scene=(u,v)=>inside(t,u,v)?red:white;
  assert.equal(O.targets(image,[t]).length,0);
}
scene=(u,v)=>inside(far,u,v)?(u>cx?red:blue):white;
assert(!checkQuestions(image,far).some(q=>q.kind==='color'),'mixed subject');
// The first five local passes are the cross. Include lower corners and
// prove that small subjects on third lines fit inside an intact window.
for(const [width,height] of [[1920,1080],[1440,1920],[999,999],[1080,1920],[1920,540],[501,403]]){
  const tiles=O.tiles({width,height});
  assert(tiles.length<=9);
  assert.equal(new Set(tiles.map(t=>[t.x,t.y].join(','))).size,tiles.length);
  if(tiles.length===9)for(const [i,t] of tiles.entries()){
    const axis=v=>Math.abs(v-.5)<.002;
    assert.equal(axis(t.x+t.w/2)||axis(t.y+t.h/2),i<5);
  }
  for(const x of [0,1/3,.5,2/3,1])for(const y of [0,1/3,.5,2/3,1]){
    const fits=(v,a,n)=>a<=Math.max(0,v-.06)+1e-6&&a+n>=Math.min(1,v+.06)-1e-6;
    assert(tiles.some(t=>fits(x,t.x,t.w)&&fits(y,t.y,t.h)),[width,height,x,y]);
  }
  for(const axis of ['x','y']){
    const starts=[...new Set(tiles.map(t=>t[axis]))].sort((a,b)=>a-b);
    const size=axis==='x'?tiles[0].w:tiles[0].h;
    for(let i=1;i<starts.length;i++)assert(starts[i]-starts[i-1]<=.75*size+.003);
  }
}
const building={...other,label:'建筑物',score:.58};
const ordinary={...far,x:.51,y:.43,label:'汽车',score:.99};
scene=(u,v)=>inside(far,u,v)?red:inside(building,u,v)?blue:inside(ordinary,u,v)?ink:white;
for(const label of ['小鸟','马','牛','绵羊','松鼠']){
  const priority=O.targets(image,[ordinary,building,{...far,label,score:.42}]);
  assert.deepEqual(Array.from(priority,t=>t.label),[label,'建筑物']);
}
assert.equal(O.targets(image,[ordinary,building])[0].label,'建筑物');
assert.equal(O.targets(image,[{...far,label:'窗户'}]).length,0);

// A different close-up still determines the final title. A stronger edge
// detection, prior label or remembered answer must not change that decision.
const zoom={x:.38,y:.36,w:.24,h:.28,label:'汽车',score:.8};
const original=boxes[0];
const compare=window.FieldPairing.match;
scene=(u,v)=>inside(zoom,u,v)?blue:inside(far,u,v)?red:white;
const miss=compare(image,original,image,[{...zoom,x:0,score:.98,label:'小鸟'},zoom],4);
assert.equal(miss.state,'conflict');
assert.equal(miss.title,'蓝色的汽车');
assert.equal(compare(image,original,image,[],4).title,'');
assert.equal(compare(image,original,image,[{...zoom,score:.11}],4).title,'');
scene=(u,v)=>inside(zoom,u,v)?red:inside(far,u,v)?red:white;
const aligned=compare(image,original,image,[{...zoom,label:'麻雀'}],4);
assert.equal(aligned.state,'match');
assert.equal(aligned.title,'红色的麻雀');
assert.equal(compare(image,original,image,[{...zoom,label:'摩天大楼'}],4).title,'红色的摩天大楼');
console.log('PASS: covers, credits, single YOLO model, Android bridge, overlap, priorities, two targets, mixed colours, indoor edges and close-up titles');
