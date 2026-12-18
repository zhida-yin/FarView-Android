package cn.farview.discover;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Context;
import android.content.pm.PackageManager;
import android.location.*;
import android.os.*;
import java.util.*;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Future;
import java.util.function.Consumer;

/** One foreground, approximate fix per observation. The app keeps the label only. */
final class Places {
    private final Context context;
    private LocationManager manager;
    private final Handler handler=new Handler(Looper.getMainLooper());
    private final ExecutorService work;
    private final Privacy privacy;
    private LocationListener listener;
    private volatile int generation;
    private Future<?> lookup;
    Places(Context context,ExecutorService work,Privacy privacy) {
        this.context=context;
        this.work=work;
        this.privacy=privacy;
    }
    boolean granted(){
        return context.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)==PackageManager.PERMISSION_GRANTED;
    }
    boolean canLocate(){return privacy.locationAccepted()&&granted();}
    void stop() {
        generation++;
        if(lookup!=null){lookup.cancel(true);lookup=null;}
        handler.removeCallbacksAndMessages(null);
        if(listener!=null){
            try{manager.removeUpdates(listener);}catch(Exception ignored){}
            listener=null;
        }
    }
    @SuppressLint("MissingPermission")
    void resolve(Consumer<String> callback) {
        stop();
        if(!canLocate())return;
        try{
            if(manager==null)manager=(LocationManager)context.getSystemService(Context.LOCATION_SERVICE);
            String provider=LocationManager.NETWORK_PROVIDER;
            if(!manager.isProviderEnabled(provider))return;
            Location previous=manager.getLastKnownLocation(provider);
            if(previous!=null&&SystemClock.elapsedRealtimeNanos()-previous.getElapsedRealtimeNanos()<90000000000L){
                label(previous,callback);return;
            }
            listener=new LocationListener(){
                public void onLocationChanged(Location l){
                    if(listener!=this)return;
                    stop();label(l,callback);
                }
                public void onProviderEnabled(String p){}
                public void onProviderDisabled(String p){}
                public void onStatusChanged(String p,int s,Bundle b){}
            };
            manager.requestLocationUpdates(provider,0,0,listener,Looper.getMainLooper());
            handler.postDelayed(this::stop,15000);
        }catch(Exception ignored){stop();}
    }
    private void label(Location fix,Consumer<String> callback) {
        final int token=generation;
        lookup=work.submit(()->{
            if(token!=generation||!canLocate())return;
            double lat=fix.getLatitude(),lng=fix.getLongitude();
            String fallback=String.format(Locale.US,"约 %.2f°, %.2f°",lat,lng);
            StringBuilder name=new StringBuilder();
            try{
                if(Geocoder.isPresent()&&token==generation&&canLocate()) {
                    List<Address> list=new Geocoder(context,Locale.SIMPLIFIED_CHINESE).getFromLocation(lat,lng,1);
                    if(list!=null&&!list.isEmpty()){
                        Address a=list.get(0);
                        for(String part:new String[]{a.getAdminArea(),a.getLocality(),a.getSubLocality(),a.getThoroughfare()}){
                            if(part!=null&&!part.isEmpty()&&name.indexOf(part)<0)name.append(part);
                        }
                    }
                }
            }catch(Exception ignored){}
            if(token==generation&&canLocate())callback.accept(name.length()==0?fallback:name.toString());
        });
    }
}
