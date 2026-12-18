package cn.farview.discover;

import android.content.SharedPreferences;
import java.lang.reflect.Proxy;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/** Host-side tests. Emulate only the preference methods that the app uses. */
public final class PrivacyTest {
    private static SharedPreferences preferences(){
        Map<String,Object> data=new HashMap<>();
        ClassLoader loader=PrivacyTest.class.getClassLoader();
        return (SharedPreferences)Proxy.newProxyInstance(loader,new Class[]{SharedPreferences.class},
            (prefs,method,args)->{
                switch(method.getName()){
                    case "edit":
                        return Proxy.newProxyInstance(loader,new Class[]{SharedPreferences.Editor.class},
                            (editor,call,params)->{
                                switch(call.getName()){
                                    case "putString":case "putLong":case "putBoolean":
                                        data.put((String)params[0],params[1]);return editor;
                                    case "remove":data.remove(params[0]);return editor;
                                    case "apply":return null;
                                    default:throw new AssertionError(call);
                                }
                            });
                    case "getBoolean":case "getLong":case "getString":
                        return data.getOrDefault(args[0],args[1]);
                    default:throw new AssertionError(method);
                }
            });
    }
    public static void main(String[] args){
        SharedPreferences prefs=preferences();
        String version=String.format("%064x",1);
        Privacy p=new Privacy(prefs,version);
        assert p.state().equals("pending")&&!p.agreed();
        p.chooseLocation(true,true);
        p.decide(true);
        assert p.agreed()&&!p.locationAccepted();
        p.chooseLocation(true,false);
        assert p.locationAccepted()&&prefs.getBoolean("locationAsked",false);
        Privacy restored=new Privacy(prefs,version);
        assert restored.agreed()&&restored.locationAccepted();
        Privacy updated=new Privacy(prefs,String.format("%064x",2));
        assert updated.state().equals("pending")&&!updated.locationAccepted();
        assert !new Privacy(prefs,"").decide(true);
        assert !new Privacy(prefs,version+"0").agreed();
        p.decide(false);
        assert restored.state().equals("declined")&&!restored.locationAccepted();
        p.decide(true);
        assert !restored.locationAccepted();
        p.chooseLocation(false,true);
        assert !prefs.getBoolean("places",true)&&!restored.locationAccepted();
        long now=System.currentTimeMillis(),end=now+TimeUnit.HOURS.toMillis(48);
        assert !p.cameraCooldown(now);
        p.denyCamera(now);
        assert restored.cameraCooldown(now)&&restored.cameraCooldown(end-1);
        assert !restored.cameraCooldown(end);
        System.out.println("PASS: policy version change, withdrawal, location opt-out, camera denial interval");
    }
}
