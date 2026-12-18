package cn.farview.discover;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.AtomicFile;
import org.json.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

final class Journal {
    private final File root;
    Journal(File home){root=new File(home,"observations");root.mkdirs();}
    static String token(){return UUID.randomUUID().toString().replace("-","");}
    File dir(String id){
        if(!id.matches("[a-f0-9]{32}"))throw new IllegalArgumentException();
        return new File(root,id);
    }
    File media(String id,String key){
        if(!key.matches("(wide|thumb)\\.jpg|[a-f0-9]{32}\\.(jpg|mp4)"))throw new IllegalArgumentException();
        return new File(dir(id),key);
    }
    private AtomicFile data(String id){return new AtomicFile(new File(dir(id),"entry.json"));}
    synchronized JSONObject get(String id) throws Exception {
        return new JSONObject(new String(data(id).readFully(),StandardCharsets.UTF_8));
    }
    private synchronized void put(JSONObject entry) throws Exception {
        AtomicFile dest=data(entry.getString("id"));
        FileOutputStream stream=dest.startWrite();
        try {
            stream.write(entry.toString().getBytes(StandardCharsets.UTF_8));
            dest.finishWrite(stream);
        }catch(Exception ex){dest.failWrite(stream);throw ex;}
    }
    synchronized JSONArray list(){
        List<JSONObject> items=new ArrayList<>();
        File[] files=root.listFiles();
        if(files!=null)for(File dir:files){
            try {items.add(get(dir.getName()));}catch(Exception ignored){}
        }
        items.sort((a,b)->Long.compare(b.optLong("at"),a.optLong("at")));
        return new JSONArray(items);
    }
    JSONObject photo(File source,String parent,long at,int zoom) throws Exception {
        String id=parent.isEmpty()?token():parent;
        if(parent.isEmpty()&&!dir(id).mkdir())throw new IOException();
        String key=parent.isEmpty()?"wide.jpg":token()+".jpg";
        File dest=media(id,key);
        Photos.normalize(source,dest);
        if(parent.isEmpty()){
            BitmapFactory.Options o=new BitmapFactory.Options();
            o.inSampleSize=4;
            Bitmap image=BitmapFactory.decodeFile(dest.getPath(),o);
            try(FileOutputStream out=new FileOutputStream(media(id,"thumb.jpg"))){
                if(image!=null)image.compress(Bitmap.CompressFormat.JPEG,78,out);
            }finally{if(image!=null)image.recycle();}
        }
        synchronized(this){
            JSONObject entry=parent.isEmpty()?new JSONObject().put("id",id).put("at",at)
                .put("title","远处的风景").put("address","").put("media",new JSONArray()):get(id);
            JSONObject shot=new JSONObject().put("key",key).put("at",at)
                .put("type",parent.isEmpty()?"wide":"near").put("zoom",zoom);
            if(!parent.isEmpty())shot.put("target",entry.optJSONObject("target"));
            entry.getJSONArray("media").put(shot);
            put(entry);
            return entry;
        }
    }
    synchronized JSONObject target(String id,String rect) throws Exception {
        JSONObject entry=get(id);
        JSONObject box=new JSONObject(rect);
        for(String k:new String[]{"x","y","w","h"}){
            double v=box.getDouble(k);
            if(!Double.isFinite(v)||v<0||v>1)throw new IllegalArgumentException();
        }
        // Store the session once on the entry. Each photo/film only needs its own target.
        JSONArray sights=box.optJSONArray("sights");
        if(sights!=null){
            if(sights.length()<1||sights.length()>2)throw new IllegalArgumentException();
            entry.put("sights",sights);
            box.remove("sights");
        }
        entry.put("target",box);
        put(entry);
        return entry;
    }
    // Link the comparison to this particular exposure. A new retake must
    // not clear a warning on a different photograph in the same journal entry.
    synchronized JSONObject pair(String id,String key,String state,String conclusion,String focus) throws Exception {
        if(!"match".equals(state)&&!"uncertain".equals(state)&&!"conflict".equals(state))
            throw new IllegalArgumentException();
        JSONObject entry=get(id);
        JSONArray media=entry.getJSONArray("media");
        for(int i=media.length()-1;i>=0;i--){
            JSONObject shot=media.getJSONObject(i);
            if("near".equals(shot.optString("type"))&&shot.getString("key").equals(key)){
                shot.put("match",state);
                if(focus!=null&&!focus.isEmpty()){
                    JSONObject box=new JSONObject(focus);
                    for(String k:new String[]{"x","y","w","h"}){
                        double v=box.getDouble(k);
                        if(!Double.isFinite(v)||v<0||v>1)throw new IllegalArgumentException();
                    }
                    shot.put("focus",box);
                }
                if(conclusion!=null&&!conclusion.isEmpty()&&conclusion.length()<=60)
                    shot.put("conclusion",conclusion);
                else shot.remove("conclusion");
                put(entry);
                return entry;
            }
        }
        throw new IllegalArgumentException();
    }
    synchronized JSONObject addFilm(String id,String key,String title,String near,boolean landscape) throws Exception {
        JSONObject e=get(id);
        e.getJSONArray("media").put(new JSONObject().put("type","film").put("key",key)
            .put("landscape",landscape).put("title",title).put("near",near).put("target",e.optJSONObject("target")).put("at",System.currentTimeMillis()));
        put(e);
        return e;
    }
    synchronized JSONObject annotate(String id,String title,String address,boolean auto) throws Exception {
        JSONObject e=get(id);
        if(title!=null&&!title.trim().isEmpty()&&title.length()<=60)e.put("title",title.trim());
        if(address!=null&&address.length()<=160&&(!auto||e.optString("address").isEmpty()))
            e.put("address",address.trim());
        put(e);return e;
    }
    synchronized boolean erase(String id) {
        File dir=dir(id);
        File[] items=dir.listFiles();
        if(items!=null)for(File f:items)if(!f.delete())return false;
        return dir.delete();
    }
}
