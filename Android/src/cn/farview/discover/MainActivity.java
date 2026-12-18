package cn.farview.discover;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.util.Base64;
import android.view.*;
import android.webkit.*;
import android.widget.FrameLayout;
import android.widget.Toast;
import org.json.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;

public final class MainActivity extends Activity {
    private static final int SHOT=11, SAVE=14, LENS=15, LOCATION=16;
    private static final int GRANT=Intent.FLAG_GRANT_READ_URI_PERMISSION;
    private static final String CAMERA=Manifest.permission.CAMERA;
    private final ExecutorService io=Executors.newSingleThreadExecutor();
    private final ExecutorService geo=Executors.newSingleThreadExecutor();
    private final ExecutorService encoder=Executors.newSingleThreadExecutor();
    private WebView web;
    private boolean lightBarIcons=true;
    private String lastInsets;
    private Places places;
    private Journal book;
    private String parent="";
    private boolean capturing;
    private volatile boolean visible;
    private volatile int session;
    private File capture,export;
    private volatile Future<?> job;
    private SharedPreferences prefs;
    private Privacy privacy;
    private AlertDialog prompt;
    private Bridge bridge;

    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        capture=new File(getCacheDir(),"capture.jpg");
        prefs=getSharedPreferences("settings",MODE_PRIVATE);
        privacy=new Privacy(this);
        book=new Journal(getFilesDir());
        places=new Places(getApplicationContext(),geo,privacy);
        if(privacy.agreed()&&state!=null){
            parent=state.getString("parent","");
            String output=state.getString("save","");
            if(output.matches("discovery-[a-f0-9]{32}\\.mp4"))export=new File(getCacheDir(),output);
        }
        if(privacy.agreed())pruneExports();
        edgeToEdge();
        // API 36 no longer invokes Activity.onBackPressed. Keep the callback
        // scoped to this window so camera and permission dialogs own their Back.
        if(Build.VERSION.SDK_INT>=33){
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,()->send("back",""));
        }
        web=new WebView(this);
        web.setBackgroundColor(0xff191d21);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings s=web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setBlockNetworkLoads(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest req){return true;}
            @Override public void onPageFinished(WebView view,String url){
                loaded=true;
                while(!queue.isEmpty())web.evaluateJavascript(queue.remove(),null);
                view.requestApplyInsets();
            }
        });
        bridge=new Bridge();
        web.addJavascriptInterface(bridge,"Garden");
        FrameLayout host=new FrameLayout(this);
        host.addView(web);
        host.setOnApplyWindowInsetsListener(this::applyInsets);
        setContentView(host);
        updateBarIcons();
        try(InputStream src=getAssets().open("index.html");ByteArrayOutputStream out=new ByteArrayOutputStream()){
            Photos.copy(src,out,4*1024*1024);
            web.loadDataWithBaseURL("https://appassets.androidplatform.net/",out.toString("UTF-8"),"text/html","UTF-8",null);
        }catch(IOException e){toast("无法打开本地界面，请重新安装。");finish();}
    }
    private void pruneExports(){
        File[] files=getCacheDir().listFiles();
        if(files!=null)for(File f:files){
            if(f.getName().startsWith("discovery-")&&System.currentTimeMillis()-f.lastModified()>86400000L)f.delete();
        }
    }
    @SuppressWarnings("deprecation")
    private void edgeToEdge(){
        Window window=getWindow();
        View decor=window.getDecorView();
        if(Build.VERSION.SDK_INT>=30){
            if(Build.VERSION.SDK_INT<35)
                decor.setSystemUiVisibility(decor.getSystemUiVisibility()|View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
            window.setDecorFitsSystemWindows(false);
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
        window.setNavigationBarDividerColor(Color.TRANSPARENT);
        if(Build.VERSION.SDK_INT>=29){
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }
        WindowManager.LayoutParams params=window.getAttributes();
        params.layoutInDisplayCutoutMode=Build.VERSION.SDK_INT>=30
                ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        window.setAttributes(params);
    }
    @SuppressWarnings("deprecation")
    private void updateBarIcons(){
        Window window=getWindow();
        if(Build.VERSION.SDK_INT>=30){
            WindowInsetsController controller=window.getInsetsController();
            int mask=WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    |WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            // LIGHT describes the bar background, so it requests dark icons.
            if(controller!=null)controller.setSystemBarsAppearance(lightBarIcons?0:mask,mask);
        }else{
            int flags=View.SYSTEM_UI_FLAG_LAYOUT_STABLE|View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    |View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
            if(!lightBarIcons)flags|=View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            window.getDecorView().setSystemUiVisibility(flags);
        }
    }
    @Override public void onWindowFocusChanged(boolean focused){
        super.onWindowFocusChanged(focused);
        if(focused)updateBarIcons();
    }
    @SuppressWarnings("deprecation")
    private WindowInsets applyInsets(View host,WindowInsets insets){
        int top,right,bottom,left,keyboard;
        if(Build.VERSION.SDK_INT>=30){
            android.graphics.Insets bars=insets.getInsetsIgnoringVisibility(
                    WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
            top=bars.top;right=bars.right;bottom=bars.bottom;left=bars.left;
            keyboard=insets.getInsets(WindowInsets.Type.ime()).bottom;
            if(keyboard>0)insets=new WindowInsets.Builder(insets)
                    .setInsets(WindowInsets.Type.ime(),android.graphics.Insets.NONE).build();
        }else{
            // On Android 9–10 the system window bottom also includes a docked IME.
            WindowInsets root=host.getRootWindowInsets();
            if(root==null)root=insets;
            DisplayCutout cut=root.getDisplayCutout();
            top=Math.max(root.getStableInsetTop(),cut==null?0:cut.getSafeInsetTop());
            right=Math.max(root.getStableInsetRight(),cut==null?0:cut.getSafeInsetRight());
            bottom=Math.max(root.getStableInsetBottom(),cut==null?0:cut.getSafeInsetBottom());
            left=Math.max(root.getStableInsetLeft(),cut==null?0:cut.getSafeInsetLeft());
            int visibleBottom=insets.getSystemWindowInsetBottom();
            keyboard=visibleBottom>bottom?visibleBottom:0;
            if(keyboard>0)insets=insets.replaceSystemWindowInsets(
                    insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetTop(),insets.getSystemWindowInsetRight(),0);
        }
        // Only resize the WebView for the keyboard. CSS places the controls inside
        // the safe area while the photograph continues under the system bars.
        host.setPadding(0,0,0,keyboard);
        float density=getResources().getDisplayMetrics().density;
        JSONArray safe=new JSONArray();
        for(int pixels:new int[]{top,right,Math.max(0,bottom-keyboard),left})
            safe.put((int)Math.ceil(pixels/density));
        String next=safe.toString();
        if(!next.equals(lastInsets)){
            lastInsets=next;
            send("insets",safe);
        }
        return insets;
    }
    @Override protected void onSaveInstanceState(Bundle b){
        b.putString("parent",parent);
        if(export!=null)b.putString("save",export.getName());
        super.onSaveInstanceState(b);
    }
    @Override public void onBackPressed(){send("back","");}
    @Override protected void onStart(){
        super.onStart();
        visible=true;
        // Keep an old opt-out while its original system grant is active. Once
        // revoked, let any future grant via Android settings take effect.
        if(privacy.agreed()&&prefs.contains("places")&&!places.granted())
            prefs.edit().remove("places").putBoolean("locationAsked",true).apply();
    }
    @Override protected void onStop(){visible=false;places.stop();super.onStop();}
    @Override public void onDestroy(){
        if(prompt!=null)prompt.dismiss();
        places.stop();
        if(job!=null)job.cancel(true);
        io.shutdown();geo.shutdownNow();encoder.shutdownNow();
        bridge.closeStream();
        web.removeJavascriptInterface("Garden");
        web.destroy();
        super.onDestroy();
    }
    private final Queue<String> queue=new ArrayDeque<>();
    private boolean loaded;
    private void send(String kind,Object value){
        int token=session;
        String script="window.fromDevice("+JSONObject.quote(kind)+","+JSONObject.quote(String.valueOf(value))+")";
        runOnUiThread(()->{
            if(isFinishing()||isDestroyed())return;
            if(!kind.equals("back")&&!kind.equals("insets")&&!current(token))return;
            if(!loaded)queue.add(script);
            else web.evaluateJavascript(script,null);
        });
    }
    private void toast(String message){runOnUiThread(()->Toast.makeText(this,message,Toast.LENGTH_SHORT).show());}
    private void error(String message){send("error",message);}
    private boolean current(int token){return token==session&&privacy.agreed();}
    private boolean allowed(){return checkSelfPermission(CAMERA)==PackageManager.PERMISSION_GRANTED;}
    private boolean active(){return visible&&!isFinishing()&&!isDestroyed()&&privacy.agreed();}
    private void cancelShot(){
        capturing=false;
        send("cancel","");
    }
    private void denyCamera(){
        privacy.denyCamera(System.currentTimeMillis());
        cancelShot();
        toast("拍照需要相机权限。你仍可浏览封面和发现簿。");
    }
    private void askPermission(String title,String message,String yes,String no,Runnable accept,Runnable reject){
        prompt=new AlertDialog.Builder(this)
                .setTitle(title).setMessage(message)
                .setPositiveButton(yes,(d,w)->accept.run())
                .setNegativeButton(no,(d,w)->reject.run())
                .setOnCancelListener(d->reject.run())
                .show();
        prompt.setOnDismissListener(d->{if(prompt==d)prompt=null;});
    }
    private void shoot(String id){
        if(capturing||!active())return;
        capturing=true;
        parent=id;
        if(allowed()){prepareCamera();return;}
        if(privacy.cameraCooldown(System.currentTimeMillis())){
            cancelShot();
            toast("拍照需要相机权限。可在系统设置中管理望远的权限。");
            return;
        }
        askPermission("使用相机拍摄","望远需要使用后置相机拍摄远景和特写。照片在本机识别，保存在发现簿中。","继续","拒绝",
                ()->{
                    if(!active()){cancelShot();return;}
                    requestPermissions(new String[]{CAMERA},LENS);
                },this::denyCamera);
    }
    private void prepareCamera(){
        if(!active()){cancelShot();return;}
        // Keep prior refusals. A system grant alone cannot restore location use
        // following a withdrawal or a change to the privacy policy.
        boolean asked=prefs.contains("places")||prefs.getBoolean("locationAsked",false);
        if(parent.isEmpty()&&prefs.getBoolean("places",true)&&!privacy.locationAccepted()&&(!asked||places.granted())){
            askPermission("记录拍摄地点","每次拍完远景，望远可在前台获取一次大致位置，记入发现簿。系统可能联网查询地名。拒绝后仍能拍照，也可手填地点。",
                    "同意记录","不记录",()->locationChoice(true),()->locationChoice(false));
            return;
        }
        openCamera();
    }
    private void locationChoice(boolean accept){
        if(!active()){cancelShot();return;}
        boolean granted=places.granted();
        privacy.chooseLocation(accept,granted);
        if(accept&&!granted)requestPermissions(new String[]{Manifest.permission.ACCESS_COARSE_LOCATION},LOCATION);
        else openCamera();
    }
    private void openCamera(){
        if(!active()){cancelShot();return;}
        if(!allowed()){
            capturing=false;
            error("请在系统设置中允许望远使用相机，再试一次。");
            return;
        }
        capture.delete();
        try{
            startActivityForResult(new Intent(this,CameraActivity.class).putExtra("tele",!parent.isEmpty()),SHOT);
        }catch(RuntimeException e){
            capturing=false;
            error("相机暂不可用，请稍后重试。");
        }
    }
    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] results) {
        super.onRequestPermissionsResult(code,permissions,results);
        if(!privacy.agreed()){capturing=false;return;}
        if(code==LENS){
            if(allowed())prepareCamera();
            else denyCamera();
        }else if(code==LOCATION){
            // Location is optional. A denial or a dismissed prompt still leads to the camera.
            openCamera();
        }
    }
    private void locate(String id){
        if(!active()||!privacy.locationAccepted())return;
        int token=session;
        places.resolve(value->{
            try{
                if(visible&&current(token)&&places.canLocate())
                    send("place",book.annotate(id,null,value,true));
            }catch(Exception ignored){}
        });
    }
    @Override protected void onActivityResult(int code,int result,Intent intent){
        super.onActivityResult(code,result,intent);
        int token=session;
        if(!current(token)){capturing=false;return;}
        if(code==SAVE){
            if(result!=RESULT_OK||intent==null||intent.getData()==null||export==null)return;
            final Uri uri=intent.getData();
            File file=export;
            io.execute(()->{
                if(!current(token))return;
                try(InputStream input=new FileInputStream(file);OutputStream out=getContentResolver().openOutputStream(uri)){
                    Photos.copy(input,out,64000000,()->current(token));toast("视频已保存");
                }catch(Exception e){if(current(token))toast("保存失败，请检查可用空间。");}
            });
            return;
        }
        if(code!=SHOT)return;
        if(result!=RESULT_OK){
            capturing=false;
            if(result==RESULT_CANCELED)send("cancel","");
            else error("相机暂不可用，请稍后重试。");
            return;
        }
        final String id=parent;
        final long at=intent!=null?intent.getLongExtra("capturedAt",System.currentTimeMillis()):System.currentTimeMillis();
        final int zoom=!id.isEmpty()&&intent!=null?intent.getIntExtra("zoom",1):1;
        send("reading","");
        io.execute(()->{
            try{
                if(!current(token))return;
                JSONObject item=book.photo(capture,id,at,zoom);
                if(!current(token))return;
                send("photo",item);
                if(id.isEmpty())runOnUiThread(()->{if(current(token))locate(item.optString("id"));});
            }catch(Exception e){error("照片未能保存，请检查可用空间后重新拍摄。");}
            finally{
                capture.delete();
                runOnUiThread(()->capturing=false);
            }
        });
    }

    private void export(String id,String key,boolean share){
        int token=session;
        if(!current(token)||!key.endsWith(".mp4"))return;
        io.execute(()->{
            try{
                if(!current(token))return;
                File original=book.media(id,key);
                File target=new File(getCacheDir(),"discovery-"+Journal.token()+".mp4");
                try(InputStream in=new FileInputStream(original);OutputStream out=new FileOutputStream(target)){
                    Photos.copy(in,out,64000000,()->current(token));
                }catch(IOException e){
                    target.delete();
                    throw e;
                }
                runOnUiThread(()->{
                    if(!current(token)||isFinishing()||isDestroyed()){target.delete();return;}
                    try {
                        export=target;
                        if(share){
                            Uri uri=ShareProvider.clip(target);
                            Intent i=new Intent(Intent.ACTION_SEND).setType("video/mp4")
                                    .putExtra(Intent.EXTRA_STREAM,uri).addFlags(GRANT);
                            i.setClipData(ClipData.newRawUri("film",uri));
                            startActivity(Intent.createChooser(i,"分享发现"));
                        }else{
                            Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("video/mp4")
                                .addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE,"望远-"+System.currentTimeMillis()+".mp4");
                            startActivityForResult(i,SAVE);
                        }
                    }catch(Exception e){toast("未找到可用的应用。");}
                });
            }catch(Exception e){if(current(token))toast("视频暂时无法导出。");}
        });
    }

    public final class Bridge {
        @JavascriptInterface public String privacyState(){return privacy.state();}
        @JavascriptInterface public void setPrivacy(boolean agree){
            if(!privacy.decide(agree)){toast("无法验证隐私政策版本，请重新安装。");return;}
            if(agree){
                io.execute(()->{if(privacy.agreed())pruneExports();});
                return;
            }
            session++;
            closeStream();
            cancel();
            runOnUiThread(()->{
                places.stop();
                if(prompt!=null)prompt.dismiss();
                capturing=false;
                parent="";
                export=null;
                queue.clear();
            });
        }
        @JavascriptInterface public void permissionSettings(){
            runOnUiThread(()->{
                if(!visible||isFinishing()||isDestroyed())return;
                Uri app=Uri.fromParts("package",getPackageName(),null);
                try{startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,app));}
                catch(RuntimeException ignored){toast("请在系统设置中查找望远的应用权限。");}
            });
        }
        @JavascriptInterface public void lightIcons(boolean enabled){
            runOnUiThread(()->{
                if(isFinishing()||isDestroyed()||lightBarIcons==enabled)return;
                lightBarIcons=enabled;
                updateBarIcons();
            });
        }
        @JavascriptInterface public void exit(){runOnUiThread(()->finish());}
        @JavascriptInterface public String list(){return privacy.agreed()?book.list().toString():"[]";}
        @JavascriptInterface public String edit(String id,String title,String address){
            if(!privacy.agreed())return "";
            try{return book.annotate(id,title,address,false).toString();}catch(Exception e){return "";}
        }
        @JavascriptInterface public String target(String id,String rect){
            if(!privacy.agreed())return "";
            try{return book.target(id,rect).toString();}catch(Exception e){return "";}
        }
        @JavascriptInterface public String pair(String id,String key,String state,String conclusion,String focus){
            if(!privacy.agreed())return "";
            try{return book.pair(id,key,state,conclusion,focus).toString();}catch(Exception e){return "";}
        }
        @JavascriptInterface public boolean erase(String id){return privacy.agreed()&&book.erase(id);}
        @JavascriptInterface public void shoot(String id){runOnUiThread(()->MainActivity.this.shoot(id));}
        @JavascriptInterface public void export(String id,String key,boolean share){MainActivity.this.export(id,key,share);}
        @JavascriptInterface public void make(String id,String near,String json){
            int token=session;
            if(!current(token))return;
            if(job!=null&&!job.isDone()){error("请等待上一段视频处理结束。");return;}
            job=encoder.submit(()->{
                if(!current(token))return;
                String key=Journal.token()+".mp4";
                File dest=book.media(id,key);
                try{
                    JSONObject data=new JSONObject(json);
                    boolean landscape=FilmEncoder.render(book.media(id,"wide.jpg"),book.media(id,near),dest,data,pct->send("progress",pct));
                    if(Thread.currentThread().isInterrupted()||!current(token))throw new InterruptedException();
                    send("film",book.addFilm(id,key,data.optString("answer"),near,landscape));
                }catch(Exception e){
                    dest.delete();
                    if(!(e instanceof InterruptedException))error("这次没能完成合成，照片已保存。可回到发现簿重试。");
                }
            });
        }
        @JavascriptInterface public void cancel(){if(job!=null)job.cancel(true);}
        // A bounded bridge keeps large binaries out of the navigation URL and JS source.
        private InputStream stream;
        private String file;
        private int offset;
        synchronized void closeStream(){
            if(stream!=null)try{stream.close();}catch(IOException ignored){}
            stream=null;
        }
        @JavascriptInterface public synchronized String read(String id,String key,int index){
            try{
                if(!id.equals("asset")&&!privacy.agreed()){closeStream();return "";}
                if(index==0){
                    closeStream();
                    if(id.equals("asset")){
                        if(!key.matches("ort-mjs|ort-wasm|yolo-640|notices|cover-[0-5]"))return "";
                        stream=getAssets().open(key);
                    }else stream=new FileInputStream(book.media(id,key));
                    file=id+"/"+key;offset=0;
                }
                if(stream==null||index!=offset||!file.equals(id+"/"+key))return "";
                byte[] data=new byte[196608];
                int n=0;
                while(n<data.length){
                    int count=stream.read(data,n,data.length-n);
                    if(count<0)break;
                    n+=count;
                }
                offset++;
                if(n<data.length)closeStream();
                return Base64.encodeToString(data,0,n,Base64.NO_WRAP);
            }catch(Exception e){closeStream();return "";}
        }
    }
}
