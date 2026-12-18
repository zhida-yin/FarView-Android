package cn.farview.discover;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.DataInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;

/** Consent belongs to the exact policy bundled with this installation. */
final class Privacy {
    private static final String DECISION="privacyDecision", LOCATION="locationConsent";
    private static final String DENIED="cameraDeniedAt";
    private final SharedPreferences prefs;
    private final String version;

    Privacy(Context context) {
        this(context.getSharedPreferences("settings",Context.MODE_PRIVATE),readVersion(context));
    }
    Privacy(SharedPreferences prefs,String version) {
        this.prefs=prefs;
        this.version=version.matches("[0-9a-f]{64}")?version:"";
    }
    private static String readVersion(Context context) {
        try(DataInputStream stream=new DataInputStream(context.getAssets().open("privacy-version"))){
            byte[] data=new byte[64];
            stream.readFully(data);
            return stream.read()==-1?new String(data,StandardCharsets.US_ASCII):"";
        }catch(IOException e){return "";}
    }
    String state(){
        if(version.isEmpty())return "pending";
        String decision=prefs.getString(DECISION,"");
        if(decision.equals("agreed:"+version))return "agreed";
        if(decision.equals("declined:"+version))return "declined";
        return "pending";
    }
    boolean agreed(){return state().equals("agreed");}
    boolean decide(boolean agree){
        if(version.isEmpty())return false;
        SharedPreferences.Editor edit=prefs.edit();
        if(!agree)edit.remove(LOCATION);
        edit.putString(DECISION,(agree?"agreed:":"declined:")+version).apply();
        return true;
    }
    boolean locationAccepted(){
        return agreed()&&prefs.getBoolean("places",true)&&version.equals(prefs.getString(LOCATION,""));
    }
    void chooseLocation(boolean accept,boolean granted){
        if(!agreed())return;
        SharedPreferences.Editor edit=prefs.edit().putBoolean("locationAsked",true);
        if(accept)edit.putString(LOCATION,version);
        else {
            edit.remove(LOCATION);
            // Remember a refusal even when an older installation already has a system grant.
            if(granted)edit.putBoolean("places",false);
        }
        edit.apply();
    }
    void denyCamera(long now){prefs.edit().putLong(DENIED,now).apply();}
    boolean cameraCooldown(long now){
        long denied=prefs.getLong(DENIED,0);
        return denied>0&&now-denied<TimeUnit.HOURS.toMillis(48);
    }
}
