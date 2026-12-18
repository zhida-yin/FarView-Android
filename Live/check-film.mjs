// Exercise the exact frame list sent over the native bridge without a camera.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const window={},ellipses=[];
const document={createElement(){
  const words=[];
  return {
    getContext:()=>({
      scale(){},letterSpacing:'',
      beginPath(){},closePath(){},drawImage(){},setTransform(){},
      stroke(){
        assert.equal(this.strokeStyle,'#fff');
        assert(this.shadowOffsetY>0,'single downward shadow');
        assert(!this.filter,'keep the white outline sharp');
      },
      ellipse(x,y,rx,ry){ellipses.push({x,y,rx,ry});},
      measureText(text){return {width:parseFloat(this.font.split(' ')[1])*Array.from(text).length};},
      fillText(text){words.push(text);}
    }),
    toDataURL(){return 'data:image/png;base64,'+words.join('|');}
  };
}};
const sources=await Promise.all(['marker','film'].map(file=>readFile(new URL(file+'.js',import.meta.url),'utf8')));
for(const source of sources)vm.runInNewContext(source,{window,document});
const film=window.ValleyFilm;
const hero={x:.46,y:.34,w:.08,h:.12};
let scenarios=0;
for(const [w,h,otherW,otherH,horizontal] of [
  [1080,1920,800,1280,false],[1920,1080,1440,1080,true],
  [1200,1600,1600,1200,false],[1600,1200,1200,1600,true],
  [1080,1080,1080,1920,false],[1080,1080,1920,1080,true],
  [1001,1000,1024,1024,true],[1000,1001,1024,1024,false],
  [1920,440,1200,1920,true],[440,1920,1920,1200,false]
]){
  const wide={width:w,height:h},near={width:otherW,height:otherH};
  for(const target of [hero,{...hero,x:.015,y:.012},{...hero,x:.907,y:.864}]){
    const config={wide,near,target,focus:target,zoom:[1,2,4,6][scenarios++%4],
      caption:'圈里藏着什么？',answer:'黄浦江上被清晨第一缕阳光照亮的高楼'};
    const {width,height,overlays,frames}=film.android(config);
    assert.equal(width,horizontal?1280:720);
    assert.equal(height,horizontal?720:1280);
    assert.equal(overlays.length,5);
    assert.equal(ellipses.length,1,'reuse a single ring texture');
    const {rx,ry}=ellipses.pop();
    assert(Math.abs(rx/ry-target.w*w/(target.h*h))<1e-6,'film ellipse aspect ratio');
    assert.equal(overlays[0],'望远');
    assert.equal(overlays[3],'精彩大自然，等你来发现');
    assert.equal(frames.length,144);
    const W=width/2,H=height/2;
    for(const [i,ops] of frames.entries()){
      assert(ops.flat().every(Number.isFinite));
      if(i>=120){
        assert.equal(ops.length,1);
        const [id,x,y,bw,bh,alpha]=ops[0];
        assert(id===5&&alpha===1&&2*x+bw===W&&2*y+bh===H);
        continue;
      }
      assert(!ops.some(o=>o[0]===5));
      assert(ops[0][0]===0||ops[0][0]===1);
      assert.equal(ops[0][5],1);
      for(const [id,x,y,bw,bh,alpha] of ops){
        assert(alpha>0&&alpha<=1);
        assert(id>=0&&id<=6);
        if(id===6)continue;
        if(id>1){
          assert(x>=0&&y>=0&&x+bw<=W&&y+bh<=H,'caption must fit');
          continue;
        }
        const src=id===0?wide:near;
        assert(Math.abs(bw/bh-src.width/src.height)<1e-6,'image stretched');
        assert(x<=1e-6&&y<=1e-6&&x+bw>=W-1e-6&&y+bh>=H-1e-6,'exposed margin');
        const cx=x+(target.x+target.w/2)*bw,cy=y+(target.y+target.h/2)*bh;
        assert(cx>0&&cx<W&&cy>0&&cy<H,'subject lost');
        const ring=ops.find(op=>op[0]===6);
        if(ring){
          assert(Math.abs(ring[1]+ring[3]/2-cx)<.001&&Math.abs(ring[2]+ring[4]/2-cy)<.001);
          assert(Math.abs(ring[3]/ring[4]-Math.ceil((rx+6)*2)/Math.ceil((ry+6)*2))<1e-6);
        }
      }
    }
    assert(frames[24].some(o=>o[0]===3)&&frames[24].some(o=>o[0]===6));
    assert(frames[60].some(o=>o[0]===0)&&frames[60].some(o=>o[0]===1));
    assert(frames[96].some(o=>o[0]===4)&&frames[96].every(o=>o[0]!==0));
  }
}
console.log('PASS: '+scenarios+' crops, full bleed, aligned rings, mixed orientations and 24-frame single-line end card');
