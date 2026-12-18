package cn.farview.discover;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.media.ExifInterface;
import java.io.*;
import java.util.function.BooleanSupplier;

final class Photos {
    static void copy(InputStream in, OutputStream out, int limit) throws IOException {
        copy(in,out,limit,()->true);
    }
    static void copy(InputStream in, OutputStream out, int limit, BooleanSupplier allowed) throws IOException {
        if (in==null || out==null) throw new IOException();
        byte[] buf=new byte[65536];
        int n;
        while((n=in.read(buf))!=-1) {
            if(!allowed.getAsBoolean())throw new InterruptedIOException();
            limit-=n;
            if(limit<0)throw new IOException("File too large");
            out.write(buf,0,n);
        }
    }
    // Decode with a bounded working set, normalize EXIF, and re-encode without GPS.
    static void normalize(File source, File dest) throws IOException {
        BitmapFactory.Options opts=new BitmapFactory.Options();
        opts.inJustDecodeBounds=true;
        BitmapFactory.decodeFile(source.getPath(),opts);
        int longest=Math.max(opts.outWidth,opts.outHeight);
        if(opts.outWidth<=0 || opts.outHeight<=0 || longest>65536)throw new IOException();
        opts.inJustDecodeBounds=false;
        opts.inSampleSize=1;
        while(longest/opts.inSampleSize>3000)opts.inSampleSize*=2;
        Bitmap bitmap=BitmapFactory.decodeFile(source.getPath(),opts);
        if(bitmap==null)throw new IOException();
        int orientation=1;
        try {orientation=new ExifInterface(source.getPath()).getAttributeInt(ExifInterface.TAG_ORIENTATION,1);}
        catch(IOException ignored){}
        Matrix matrix=new Matrix();
        switch(orientation) {
            case 2: matrix.setScale(-1,1);break;
            case 3: matrix.setRotate(180);break;
            case 4: matrix.setScale(1,-1);break;
            case 5: matrix.setRotate(90);matrix.postScale(-1,1);break;
            case 6: matrix.setRotate(90);break;
            case 7: matrix.setRotate(-90);matrix.postScale(-1,1);break;
            case 8: matrix.setRotate(-90);break;
        }
        float scale=Math.min(1f,1920f/Math.max(bitmap.getWidth(),bitmap.getHeight()));
        matrix.postScale(scale,scale);
        Bitmap corrected=Bitmap.createBitmap(bitmap,0,0,bitmap.getWidth(),bitmap.getHeight(),matrix,true);
        if(corrected!=bitmap)bitmap.recycle();
        File tmp=new File(dest.getParentFile(),dest.getName()+".tmp");
        try(FileOutputStream out=new FileOutputStream(tmp)){
            if(!corrected.compress(Bitmap.CompressFormat.JPEG,94,out))throw new IOException();
        } finally {corrected.recycle();}
        if(!tmp.renameTo(dest))throw new IOException();
    }
}
