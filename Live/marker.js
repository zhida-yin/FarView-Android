// All lengths used by the drawing code are in display units. Convert a
// normalised detection to actual picture dimensions before computing axes.
window.FocusRing=(()=>{
  'use strict';
  function bounds(t,w,h,minRadius=0){
    const a=t.w*w,b=t.h*h,cx=(t.x+t.w/2)*w,cy=(t.y+t.h/2)*h;
    const padding=t.scenic||t.manual ? .54 : .67;
    // Give a tiny subject some air by expanding BOTH axes together.
    // Don't let the extra padding on the small axis engulf a tall subject.
    let factor=padding;
    if(minRadius>0&&a>0&&b>0){
      const room=Math.min(cx/a,(w-cx)/a,cy/b,(h-cy)/b);
      factor=Math.max(padding,Math.min(1.28,room*.94,minRadius/Math.min(a,b)));
    }
    return {cx,cy,rx:a*factor,ry:b*factor};
  }

  // Supersample just the marker, never the entire photograph. Keep the
  // stroke in screen units instead of stretching a circular bitmap.
  function stamp({rx,ry},density){
    const margin=6;
    density=Math.min(density,640/(Math.max(rx,ry)+margin));
    const extent=r=>Math.min(1280,2*Math.ceil((r+margin)*density));
    const width=extent(rx),height=extent(ry);
    const samples=Math.max(1,Math.min(3,Math.floor(Math.sqrt(3000000/(width*height)))));
    const hi=document.createElement('canvas');
    hi.width=width*samples;hi.height=height*samples;
    const c=hi.getContext('2d'),k=density*samples;
    c.setTransform(k,0,0,k,hi.width/2,hi.height/2);
    c.beginPath();
    c.ellipse(0,0,rx,ry,0,0,2*Math.PI);
    c.closePath();

    // A single white hairline. Offset the subtle shadow below it so
    // the light stroke never sits inside a second, dark contour.
    c.lineWidth=1.15;
    c.strokeStyle='#fff';
    c.shadowColor='rgba(28,36,44,.22)';
    c.shadowOffsetY=1.25*k;
    c.shadowBlur=1.8*k;
    c.stroke();

    let bitmap=hi;
    if(samples>1){
      bitmap=document.createElement('canvas');
      bitmap.width=width;bitmap.height=height;
      const dest=bitmap.getContext('2d');
      dest.imageSmoothingEnabled=true;
      dest.imageSmoothingQuality='high';
      dest.drawImage(hi,0,0,width,height);
      hi.width=hi.height=0;
    }
    return {bitmap,width:width/density,height:height/density};
  }
  return {bounds,stamp};
})();
