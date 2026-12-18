package cn.farview.discover;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.InsetDrawable;
import android.graphics.drawable.RippleDrawable;
import android.graphics.drawable.StateListDrawable;
import android.hardware.SensorManager;
import android.hardware.camera2.*;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.media.Image;
import android.media.ImageReader;
import android.os.*;
import android.util.Range;
import android.util.Size;
import android.util.TypedValue;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.nio.ByteBuffer;
import java.util.Arrays;

/** One in-app photograph. MainActivity handles permissions and retry. */
public final class CameraActivity extends Activity implements SurfaceHolder.Callback {
    private static final int INK=0xff191d21, MOON=0xfffaf7f0, GOLD=0xffe0c597, MIST=0xffd0cec9;
    private static final int MATCH=ViewGroup.LayoutParams.MATCH_PARENT;
    private final Handler main=new Handler(Looper.getMainLooper());
    private final HandlerThread thread=new HandlerThread("FarViewCamera");
    private final Runnable timeout=()->finishResult(RESULT_FIRST_USER,null);
    private Handler io;
    private CameraManager manager;
    private Privacy privacy;
    private String id;
    private Size previewSize, jpegSize;
    private ShotOrientation orientation;
    private OrientationEventListener orientationListener;
    private Rect sensor;
    private float maxZoom=1f;
    private ShotZoom zoom;
    private boolean ratioZoom, autofocus, tele;

    // The main thread owns the surface lifecycle. Each asynchronous operation
    // belongs to one generation, so a callback after a pause cannot finish a new shot.
    private volatile int generation;
    private boolean resumed, surfaceReady, opening, shooting, done;
    private SurfaceView preview;
    private View shutter;
    private LinearLayout lenses;
    private TextView hint;
    // Camera objects are accessed only on the serial camera thread.
    private CameraDevice camera;
    private CameraCaptureSession session;
    private ImageReader reader;
    private CaptureRequest currentPreview;
    private long capturedAt;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        setResult(RESULT_CANCELED);
        privacy=new Privacy(this);
        if(!privacy.agreed()){finish();return;}
        tele=getIntent().getBooleanExtra("tele",false);
        try {
            if(checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED)
                throw new SecurityException();
            manager=getSystemService(CameraManager.class);
            if(!selectCamera())throw new IllegalStateException();
            zoom=new ShotZoom(tele,saved==null?0:saved.getInt("ratio"),maxZoom);
            thread.start();
            io=new Handler(thread.getLooper());
            buildLayout();
        } catch(CameraAccessException | RuntimeException problem) {
            finishResult(RESULT_FIRST_USER,null);
        }
    }

    @Override protected void onSaveInstanceState(Bundle out) {
        if(zoom!=null)out.putInt("ratio",zoom.ratio);
        super.onSaveInstanceState(out);
    }

    private boolean selectCamera() throws CameraAccessException {
        for(String name:manager.getCameraIdList()) {
            CameraCharacteristics c=manager.getCameraCharacteristics(name);
            if(!Integer.valueOf(CameraCharacteristics.LENS_FACING_BACK).equals(c.get(CameraCharacteristics.LENS_FACING)))continue;
            StreamConfigurationMap map=c.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
            Integer angle=c.get(CameraCharacteristics.SENSOR_ORIENTATION);
            if(map==null || angle==null)continue;
            Size jpg=closest(map.getOutputSizes(ImageFormat.JPEG),4.0/3,2560);
            if(jpg==null)continue;
            Size view=closest(map.getOutputSizes(SurfaceHolder.class),aspect(jpg),1440);
            if(view==null)continue;
            id=name;
            jpegSize=jpg;
            previewSize=view;
            orientation=new ShotOrientation(angle,getWindowManager().getDefaultDisplay().getRotation()*90);
            sensor=c.get(CameraCharacteristics.SENSOR_INFO_ACTIVE_ARRAY_SIZE);
            Float limit=c.get(CameraCharacteristics.SCALER_AVAILABLE_MAX_DIGITAL_ZOOM);
            if(Build.VERSION.SDK_INT>=30) {
                Range<Float> supported=c.get(CameraCharacteristics.CONTROL_ZOOM_RATIO_RANGE);
                if(supported!=null && supported.contains(1f)) {
                    limit=supported.getUpper();
                    ratioZoom=true;
                }
            }
            if(limit!=null && (ratioZoom || sensor!=null))
                maxZoom=limit;
            int[] modes=c.get(CameraCharacteristics.CONTROL_AF_AVAILABLE_MODES);
            if(modes!=null) for(int mode:modes)
                if(mode==CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE) autofocus=true;
            return true;
        }
        return false;
    }

    private static double aspect(Size s){return (double)s.getWidth()/s.getHeight();}
    private static Size closest(Size[] sizes,double ratio,int width) {
        Size best=null;
        double cost=Double.POSITIVE_INFINITY;
        if(sizes!=null) for(Size s:sizes) {
            double next=8*Math.abs(aspect(s)-ratio)+Math.abs(Math.log((double)s.getWidth()/width));
            if(next<cost){cost=next;best=s;}
        }
        return best;
    }

    private int dp(int n){return Math.round(getResources().getDisplayMetrics().density*n);}
    private TextView text(String label,int sp,int color) {
        TextView t=new TextView(this);
        t.setGravity(Gravity.CENTER);
        t.setText(label);
        t.setTextColor(color);
        t.setIncludeFontPadding(false);
        t.setMaxLines(1);
        t.setAutoSizeTextTypeUniformWithConfiguration(11,sp,1,TypedValue.COMPLEX_UNIT_SP);
        return t;
    }
    private GradientDrawable pill(int color) {
        GradientDrawable d=new GradientDrawable();
        d.setColor(color);
        d.setCornerRadius(dp(40));
        return d;
    }
    private RippleDrawable touchFeedback() {
        return new RippleDrawable(ColorStateList.valueOf(0x33ffffff),null,
                new InsetDrawable(pill(Color.WHITE),dp(3)));
    }

    @SuppressWarnings("deprecation")
    private void buildLayout() {
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(INK));
        getWindow().setStatusBarColor(INK);
        getWindow().setNavigationBarColor(INK);
        getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        boolean compact=getResources().getConfiguration().screenHeightDp<690;
        LinearLayout root=new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER_HORIZONTAL);
        root.setBackgroundColor(INK);
        root.setOnApplyWindowInsetsListener((v,insets)->{
            // Avoid moving the preview when the user briefly reveals the bars.
            if(Build.VERSION.SDK_INT>=30){
                Insets safe=insets.getInsetsIgnoringVisibility(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
                v.setPadding(safe.left,safe.top,safe.right,Math.max(dp(8),safe.bottom));
            }else{
                DisplayCutout cut=insets.getDisplayCutout();
                int top=Math.max(insets.getStableInsetTop(),cut==null?0:cut.getSafeInsetTop());
                int bottom=Math.max(insets.getStableInsetBottom(),cut==null?0:cut.getSafeInsetBottom());
                v.setPadding(cut==null?0:cut.getSafeInsetLeft(),top,cut==null?0:cut.getSafeInsetRight(),Math.max(dp(8),bottom));
            }
            return insets;
        });

        LinearLayout header=new LinearLayout(this);
        header.setGravity(Gravity.CENTER_VERTICAL);
        header.setPadding(dp(6),0,dp(6),0);
        TextView cancel=text("取消",15,MIST);
        cancel.setBackground(touchFeedback());
        cancel.setOnClickListener(v->finishResult(RESULT_CANCELED,null));
        header.addView(cancel,dp(70),dp(48));
        TextView title=text(tele?"拍特写":"拍远景",19,MOON);
        title.setLetterSpacing(.09f);
        title.setTypeface(Typeface.SERIF);
        title.setAccessibilityHeading(true);
        header.addView(title,new LinearLayout.LayoutParams(0,MATCH,1f));
        TextView index=text(tele?"02 / 02":"01 / 02",12,GOLD);
        index.setLetterSpacing(.07f);
        index.setContentDescription(tele?"第二张，共两张":"第一张，共两张");
        header.addView(index,dp(70),MATCH);
        root.addView(header,MATCH,dp(compact?48:62));

        FrameLayout stage=new FrameLayout(this);
        final double ratio=orientation.preview%180==0 ? aspect(previewSize) : 1/aspect(previewSize);
        // Keep the viewfinder and its controls within the rotated image bounds.
        FrameLayout frame=new FrameLayout(this) {
            @Override protected void onMeasure(int w,int h) {
                int height=Math.min(MeasureSpec.getSize(h),(int)(MeasureSpec.getSize(w)/ratio));
                int width=(int)Math.round(height*ratio);
                super.onMeasure(MeasureSpec.makeMeasureSpec(width,MeasureSpec.EXACTLY),
                        MeasureSpec.makeMeasureSpec(height,MeasureSpec.EXACTLY));
            }
        };
        stage.addView(frame,new FrameLayout.LayoutParams(MATCH,MATCH,Gravity.CENTER));
        preview=new SurfaceView(this);
        preview.getHolder().setFixedSize(previewSize.getWidth(),previewSize.getHeight());
        preview.getHolder().addCallback(this);
        frame.addView(preview,MATCH,MATCH);
        View finder=new View(this) {
            private final Paint stroke=new Paint(Paint.ANTI_ALIAS_FLAG);
            private final Path corners=new Path();
            @Override protected void onSizeChanged(int w,int h,int oldWidth,int oldHeight) {
                corners.rewind();
                int r=Math.min(dp(tele?42:35),Math.min(w,h)/5);
                if(h<dp(210) || r<dp(20))return;
                float edge=dp(13), bend=dp(4);
                for(int x=-1;x<=1;x+=2) for(int y=-1;y<=1;y+=2){
                    float a=w/2f+x*r,b=h/2f+y*r;
                    corners.moveTo(a-x*edge,b);
                    corners.lineTo(a-x*bend,b);
                    corners.quadTo(a,b,a,b-y*bend);
                    corners.lineTo(a,b-y*edge);
                }
                stroke.setStyle(Paint.Style.STROKE);
                stroke.setStrokeCap(Paint.Cap.ROUND);
                stroke.setStrokeWidth(dp(3)/2f);
                stroke.setColor(0xeefaf7f0);
                stroke.setShadowLayer(dp(2),0,0,0x99000000);
            }
            @Override protected void onDraw(Canvas canvas) {canvas.drawPath(corners,stroke);}
        };
        frame.addView(finder,MATCH,MATCH);
        root.addView(stage,new LinearLayout.LayoutParams(MATCH,0,1f));

        lenses=new LinearLayout(this);
        lenses.setGravity(Gravity.CENTER);
        if(zoom.options.length>0){
            GradientDrawable glass=pill(0xd0191d21);
            glass.setStroke(Math.max(1,dp(1)/2),0x3affffff);
            lenses.setBackground(glass);
            lenses.setPadding(dp(2),0,dp(2),0);
            for(int factor:zoom.options)addLens(factor);
            FrameLayout.LayoutParams row=new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,dp(48),Gravity.CENTER_HORIZONTAL|Gravity.BOTTOM);
            row.bottomMargin=dp(compact?10:16);
            frame.addView(lenses,row);
        }
        hint=text("正在打开相机…",14,MIST);
        hint.setMaxLines(2);
        hint.setPadding(dp(16),0,dp(16),0);
        hint.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        root.addView(hint,MATCH,dp(compact?40:54));
        shutter=new View(this) {
            private final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
            @Override protected void onDraw(Canvas canvas) {
                float c=getWidth()/2f;
                paint.setColor(isFocused()||isPressed()?GOLD:MOON);
                paint.setStrokeWidth(dp(2));
                paint.setStyle(Paint.Style.STROKE);
                canvas.drawCircle(c,c,c-dp(2),paint);
                paint.setStyle(Paint.Style.FILL);
                canvas.drawCircle(c,c,c-dp(isPressed()?11:7),paint);
            }
            @Override protected void drawableStateChanged() {super.drawableStateChanged();invalidate();}
        };
        shutter.setFocusable(true);
        shutter.setContentDescription(tele?"拍摄特写":"拍摄远景");
        shutter.setOnClickListener(v->takePhoto());
        int diameter=dp(compact?68:80);
        LinearLayout.LayoutParams pad=new LinearLayout.LayoutParams(diameter,diameter);
        pad.setMargins(0,0,0,dp(compact?10:24));
        root.addView(shutter,pad);
        ready(false);
        setContentView(root);
    }

    private void addLens(int factor) {
        String label=factor+"×";
        TextView item=text(label,14,MOON);
        item.setTag(factor);
        item.setContentDescription(label.replace("×"," 倍"));
        item.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));
        StateListDrawable lens=new StateListDrawable();
        lens.addState(new int[]{android.R.attr.state_selected},new InsetDrawable(pill(GOLD),dp(3),dp(5),dp(3),dp(5)));
        lens.addState(new int[]{},touchFeedback());
        item.setBackground(lens);
        item.setOnClickListener(v->{
            if(!tele || !v.isEnabled() || zoom.ratio==factor || shooting)return;
            zoom=new ShotZoom(true,factor,maxZoom);
            ready(false);
            hint.setText("正在调整镜头…");
            armTimeout();
            startPreview(generation,zoom.ratio);
        });
        lenses.addView(item,new LinearLayout.LayoutParams(dp(54),MATCH,1f));
    }
    private void ready(boolean yes) {
        shutter.setEnabled(yes);
        shutter.setAlpha(yes?1f:.35f);
        for(int i=0;i<lenses.getChildCount();i++){
            TextView item=(TextView)lenses.getChildAt(i);
            boolean selected=zoom.ratio==(Integer)item.getTag();
            item.setEnabled(yes);
            item.setSelected(selected);
            item.setTextColor(selected?INK:MOON);
        }
        if(yes)hint.setText(tele?"对准圈出的地方，等画面清晰再拍":"1×  ·  让远处的景物落在画面里");
    }

    @Override protected void onResume() {
        super.onResume();
        if(!privacy.agreed()){finishResult(RESULT_CANCELED,null);return;}
        resumed=true;
        openIfReady();
    }
    @Override protected void onPause() {resumed=false; stopCamera(); super.onPause();}
    @Override protected void onDestroy() {
        if(io!=null)thread.quitSafely();
        super.onDestroy();
    }
    @Override public void surfaceCreated(SurfaceHolder holder) {surfaceReady=true;openIfReady();}
    @Override public void surfaceChanged(SurfaceHolder holder,int format,int width,int height){}
    @Override public void surfaceDestroyed(SurfaceHolder holder){surfaceReady=false;stopCamera();}

    private void watchOrientation() {
        orientation.reset();
        try {
            OrientationEventListener listener=new OrientationEventListener(this,SensorManager.SENSOR_DELAY_UI){
                @Override public void onOrientationChanged(int degrees) {
                    if(orientationListener==this)orientation.update(degrees);
                }
            };
            if(listener.canDetectOrientation()){
                orientationListener=listener;
                listener.enable();
            }
        } catch(RuntimeException unavailable) {
            // A missing or restricted accelerometer must not block the camera.
            orientationListener=null;
        }
    }

    private void stopCamera() {
        main.removeCallbacks(timeout);
        if(!opening)return;
        opening=false;
        generation++;
        if(orientationListener!=null){
            orientationListener.disable();
            orientationListener=null;
        }
        shooting=false;
        ready(false);
        io.post(()->{
            currentPreview=null;
            if(session!=null){session.close();session=null;}
            if(camera!=null){camera.close();camera=null;}
            if(reader!=null){reader.close();reader=null;}
        });
    }
    private void finishResult(int result,Intent data) {
        if(done || isFinishing())return;
        done=true;
        setResult(result,data);
        stopCamera();
        finish();
    }
    private void armTimeout() {
        main.removeCallbacks(timeout);
        main.postDelayed(timeout,9000);
    }
    private void failed(int run){
        main.post(()->{if(generation==run)finishResult(RESULT_FIRST_USER,null);});
    }

    private void openIfReady() {
        if(opening || done || !resumed || !surfaceReady)return;
        opening=true;
        watchOrientation();
        final int run=++generation;
        final Surface surface=preview.getHolder().getSurface();
        final float initialZoom=zoom.ratio;
        armTimeout();
        io.post(()->{
            if(run!=generation)return;
            try {
                manager.openCamera(id,new CameraDevice.StateCallback(){
                    @Override public void onOpened(CameraDevice device) {
                        if(run!=generation){device.close();return;}
                        io.post(()->configure(run,device,surface,initialZoom));
                    }
                    @Override public void onDisconnected(CameraDevice device){device.close();failed(run);}
                    @Override public void onError(CameraDevice device,int error){device.close();failed(run);}
                // The main looper outlives this activity, so a late onOpened()
                // still receives and closes the device after the worker has quit.
                },main);
            } catch(CameraAccessException | RuntimeException e){failed(run);}
        });
    }

    private void configure(int run,CameraDevice device,Surface surface,float initialZoom) {
        if(run!=generation){device.close();return;}
        camera=device;
        try {
            reader=ImageReader.newInstance(jpegSize.getWidth(),jpegSize.getHeight(),ImageFormat.JPEG,2);
            reader.setOnImageAvailableListener(r->saveImage(r,run),io);
            device.createCaptureSession(Arrays.asList(surface,reader.getSurface()),
                new CameraCaptureSession.StateCallback(){
                    @Override public void onConfigured(CameraCaptureSession s) {
                        if(run!=generation){s.close();return;}
                        session=s;
                        queuePreview(run,initialZoom,surface);
                    }
                    @Override public void onConfigureFailed(CameraCaptureSession s){failed(run);}
                },io);
        } catch(CameraAccessException | RuntimeException e){failed(run);}
    }

    private CaptureRequest.Builder request(int template,Surface output,float factor) throws CameraAccessException {
        CaptureRequest.Builder b=camera.createCaptureRequest(template);
        b.addTarget(output);
        if(autofocus) b.set(CaptureRequest.CONTROL_AF_MODE,CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE);
        if(Build.VERSION.SDK_INT>=30 && ratioZoom) b.set(CaptureRequest.CONTROL_ZOOM_RATIO,factor);
        else if(factor>1f && sensor!=null) {
            int halfWidth=(int)Math.ceil(sensor.width()/(2f*factor));
            int halfHeight=(int)Math.ceil(sensor.height()/(2f*factor));
            int x=sensor.centerX(),y=sensor.centerY();
            b.set(CaptureRequest.SCALER_CROP_REGION,new Rect(x-halfWidth,y-halfHeight,x+halfWidth,y+halfHeight));
        }
        return b;
    }

    private void startPreview(int run,float factor){
        Surface surface=preview.getHolder().getSurface();
        io.post(()->queuePreview(run,factor,surface));
    }
    private void queuePreview(int run,float factor,Surface surface){
        if(run!=generation)return;
        try {
            final CaptureRequest active=request(CameraDevice.TEMPLATE_PREVIEW,surface,factor).build();
            currentPreview=active;
            session.setRepeatingRequest(active,new CameraCaptureSession.CaptureCallback() {
                private boolean settled;
                private final long started=SystemClock.elapsedRealtime();
                @Override public void onCaptureCompleted(CameraCaptureSession s,CaptureRequest req,TotalCaptureResult r){
                    if(settled || run!=generation || currentPreview!=active)return;
                    Integer focus=r.get(CaptureResult.CONTROL_AF_STATE);
                    Integer exposure=r.get(CaptureResult.CONTROL_AE_STATE);
                    if(SystemClock.elapsedRealtime()-started<900 &&
                        (Integer.valueOf(CaptureResult.CONTROL_AF_STATE_PASSIVE_SCAN).equals(focus)
                         || Integer.valueOf(CaptureResult.CONTROL_AE_STATE_SEARCHING).equals(exposure)))return;
                    settled=true;
                    main.post(()->{
                        if(run==generation && !shooting){
                            main.removeCallbacks(timeout);
                            ready(true);
                        }
                    });
                }
            },io);
        } catch(CameraAccessException | RuntimeException e){failed(run);}
    }

    private void takePhoto() {
        if(!privacy.agreed()){finishResult(RESULT_CANCELED,null);return;}
        if(shooting || done || !opening || !shutter.isEnabled())return;
        shooting=true;
        final int jpegDegrees=orientation.jpegDegrees();
        ready(false);
        hint.setText("正在保存照片…");
        armTimeout();
        int run=generation;
        float factor=zoom.ratio;
        io.post(()->{
            if(run!=generation)return;
            try {
                CaptureRequest.Builder still=request(CameraDevice.TEMPLATE_STILL_CAPTURE,reader.getSurface(),factor);
                still.set(CaptureRequest.JPEG_ORIENTATION,jpegDegrees);
                still.set(CaptureRequest.JPEG_QUALITY,(byte)95);
                capturedAt=System.currentTimeMillis();
                session.capture(still.build(),new CameraCaptureSession.CaptureCallback(){
                    @Override public void onCaptureFailed(CameraCaptureSession s,CaptureRequest req,CaptureFailure failure){
                        failed(run);
                    }
                },io);
            } catch(CameraAccessException | RuntimeException e){failed(run);}
        });
    }

    private void saveImage(ImageReader source,int run) {
        if(run!=generation)return;
        File temp=null;
        try(Image image=source.acquireNextImage()){
            if(image==null)return;
            temp=File.createTempFile("camera-", ".jpg",getCacheDir());
            ByteBuffer jpeg=image.getPlanes()[0].getBuffer();
            if(!jpeg.hasRemaining())throw new IOException();
            try(FileOutputStream out=new FileOutputStream(temp)){
                while(jpeg.hasRemaining())out.getChannel().write(jpeg);
            }
        } catch(IOException | RuntimeException e) {
            if(temp!=null)temp.delete();
            failed(run);
            return;
        }
        final File saved=temp;
        final long time=capturedAt;
        main.post(()->{
            if(run!=generation){saved.delete();return;}
            if(!saved.renameTo(new File(getCacheDir(),"capture.jpg"))){
                saved.delete();
                failed(run);
                return;
            }
            Intent data=new Intent().putExtra("capturedAt",time).putExtra("zoom",zoom.ratio);
            finishResult(RESULT_OK,data);
        });
    }
}
