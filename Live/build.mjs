import {createHash} from 'node:crypto';
import {privacy} from './privacy.mjs';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {join} from 'node:path';
import {Script} from 'node:vm';
import assert from 'node:assert/strict';

process.chdir(join(import.meta.dirname,'..'));
const publishing=process.argv.includes('--store');
const publisherPath='.work/publisher.json';
if(publishing&&!existsSync(publisherPath))throw Error('请在 .work/publisher.json 中填写可公开的开发者名称 name 和联系邮箱 email。');
const publisher=publishing?JSON.parse(readFileSync(publisherPath,'utf8')):null;
if(publishing)assert(publisher,'Missing publisher');
const policy=privacy(publisher);
const dir='.work/live';
const kit=dir+'/package/dist/';
mkdirSync(dir,{recursive:true});
mkdirSync('dist',{recursive:true});

// Pin both the exported model and the WebAssembly build used to run it.
function verified(path,checksum){
  const data=readFileSync(path);
  assert.equal(createHash('sha256').update(data).digest('hex'),checksum,'Unexpected file content: '+path);
  return data;
}
const archive=dir+'/onnxruntime-web-1.22.0.tgz';
if(!existsSync(archive)){
  execFileSync('curl',['--fail','--silent','--show-error','--location','--max-time','180',
    '--proto','=https','--proto-redir','=https','--remove-on-error','--output',archive,
    'https://registry.npmjs.org/onnxruntime-web/-/onnxruntime-web-1.22.0.tgz'],{stdio:'inherit'});
}
verified(archive,'e293551f9d36d003e293d0f2937fee7b3dfdcef76d71d1449b55e2d4157c7aea');
execFileSync('tar',['xzf',archive,'-C',dir,'package/dist/ort.wasm.min.js',
  'package/dist/ort-wasm-simd-threaded.mjs','package/dist/ort-wasm-simd-threaded.wasm']);
const model=verified('Live/assets/yolov8n-oiv7.onnx',
  '87296fa08c723900dbc7ade6c4efb6306507bed414c305d0065f20eef71e27e7');
const packed=data=>gzipSync(data,{level:6}).toString('base64');
const embed=(key,data)=>'<script type="application/octet-stream" id="'+key+'">'+packed(data)+'</script>\n';
const script=path=>{
  const raw=readFileSync(path,'utf8').replace(/^\/\/# sourceMappingURL=.*$/gm,'');
  new Script(raw,{filename:path});
  assert(!/<\/script/i.test(raw));
  return '<script>'+raw+'</script>\n';
};
const places=JSON.parse(readFileSync('Live/assets/places.json','utf8'));
assert.equal(places.length,6);
const credits=places.map(p=>[p.location+' · '+p.title+'　摄影 '+p.author,p.original,p.source,p.license+'  '+p.terms].join('\n')).join('\n\n');
const notices=[
  '望远 · 封面摄影\n\n以下照片按竖屏比例取景并缩放、压缩。各图沿用标明的原许可。',credits,
  '离线检测模型 · Ultralytics YOLOv8n-OIV7（AGPL-3.0）',
  'https://github.com/ultralytics/assets/releases/download/v8.3.0/yolov8n-oiv7.pt\n'+
  'SHA-256  3851dfbf39ed2a076b1f39215cc22dba64eb5646f282bf964703785b0bed6a41\n'+
  '2026-12-18 由 Ultralytics 8.3.200 导出为 ONNX FP32，输入 640 × 640，opset 17，未重新训练。\n'+
  'https://github.com/ultralytics/ultralytics/tree/v8.3.200\nhttps://www.ultralytics.com/license',
  '推理运行库 · ONNX Runtime Web 1.22.0（MIT）\nhttps://github.com/microsoft/onnxruntime/tree/v1.22.0',
  readFileSync('Live/assets/ORT-MIT.txt','utf8'),
  'Noto Serif SC (Google Fonts, subset)',readFileSync('Live/assets/OFL.txt','utf8'),
  'Ultralytics YOLOv8n-OIV7',readFileSync('Live/assets/Ultralytics-AGPL-3.0.txt','utf8'),
  'ONNX Runtime Web',readFileSync('Live/assets/ORT-ThirdPartyNotices.txt','utf8')
].join('\n\n');
const resources={
  'ort-mjs':readFileSync(kit+'ort-wasm-simd-threaded.mjs'),
  'ort-wasm':readFileSync(kit+'ort-wasm-simd-threaded.wasm'),
  'yolo-640':model,notices
};
const runtime=script(kit+'ort.wasm.min.js');
const embedded=Object.entries(resources).map(([key,data])=>embed(key,data)).join('');
const csp='<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; base-uri \'none\'; form-action \'none\'; script-src \'unsafe-inline\' \'wasm-unsafe-eval\' blob:; worker-src blob:; connect-src blob:; img-src blob: data:; media-src blob:; font-src data:; style-src \'unsafe-inline\';">';
const smoke=process.argv.includes('--smoke');
if(smoke) {
  mkdirSync('.work/testsite',{recursive:true});
  const photo=readFileSync('Live/assets/places/shanghai.jpg').toString('base64');
  async function testDetector(){
    const result=document.getElementById('result');
    try{
      const img=document.getElementById('photo');
      await img.decode();
      const c=document.createElement('canvas');
      c.width=img.naturalWidth;c.height=img.naturalHeight;
      c.getContext('2d').drawImage(img,0,0);
      const boxes=await LocalVision.detect(c);
      if(!boxes.some(box=>box.label==='摩天大楼'))throw Error('未检出摩天大楼');
      result.textContent+='\n'+JSON.stringify(boxes)+'\n完成';
    }catch(e){result.textContent+='\n'+e.message+'\n'+e.stack;}
  }
  writeFileSync('.work/testsite/models.html','<!doctype html><meta charset="utf-8">'+csp+
    '<body><pre id="result">正在运行检测</pre><img width=420 id="photo" src="data:image/jpeg;base64,'+
    photo+'">'+runtime+embedded+script('Live/labels.js')+script('Live/vision.js')+
    '<script>('+testDetector+')()</script>');
} else {
  const covers=places.map(p=>readFileSync('Live/assets/places/'+p.id+'.jpg'));
  const serif=readFileSync('Live/assets/serif.woff2').toString('base64');
  const app=['labels','vision','marker','observe','scenery','pairing','questions','film','app'].map(f=>script('Live/'+f+'.js')).join('');
  const html=readFileSync('Live/index.html','utf8')
    .replace('@@CSP@@',()=>csp)
    .replace('@@POLICY@@',()=>policy.article)
    .replace('@@POLICY_CSS@@',()=>policy.css)
    .replace('@@PLACES@@',()=>JSON.stringify(places))
    .replace('@@SERIF@@',()=>serif)
    .replace('@@JS@@',()=>runtime+app);
  const ids=[...html.matchAll(/\sid="([\w-]+)"/g)].map(r=>r[1]);
  assert.equal(ids.length,new Set(ids).size,'Duplicate id');
  for(const [,id] of readFileSync('Live/app.js','utf8').matchAll(/\$\('([\w-]+)'\)/g))
    assert(ids.includes(id),'missing id '+id);
  assert(!html.includes('@@CSP@@')&&!html.includes('@@PLACES@@')&&!html.includes('@@JS@@'));
  mkdirSync('Android/assets',{recursive:true});
  const apk={
    ...resources,
    'privacy-version':policy.version,
    ...Object.fromEntries(covers.map((data,i)=>['cover-'+i,data]))
  };
  // aapt2 packs every file in this directory, including old generated models.
  for(const key of ['loader-js','engine','detector','classifier'])rmSync('Android/assets/'+key,{force:true});
  for(const [key,val] of Object.entries(apk))writeFileSync('Android/assets/'+key,val);
  writeFileSync('Android/assets/index.html',html);
  const webCovers=covers.map((data,i)=>'<script type="application/octet-stream" id="cover-'+i+'">'+data.toString('base64')+'</script>').join('');
  const web=html.replace(app,()=>embedded+webCovers+script('Live/camera.js')+app);
  writeFileSync('dist/live.html',web);
  writeFileSync('dist/privacy.html',policy.html);
  console.log(publishing?'已采用公开开发者资料':'本地试用版，未配置开发者资料。请勿提交到商店。');
  console.log('dist/live.html',Buffer.byteLength(web),'bytes');
}
