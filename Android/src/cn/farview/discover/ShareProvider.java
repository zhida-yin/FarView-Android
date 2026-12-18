package cn.farview.discover;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;

/** Only explicit temporary grants can reach these URIs. No path comes from the caller. */
public final class ShareProvider extends ContentProvider {
    static final String BASE = "content://cn.farview.discover.media/";
    static Uri clip(File file) { return Uri.parse(BASE + file.getName()); }
    private File resolve(Uri uri) {
        if(!new Privacy(getContext()).agreed())throw new SecurityException("Sharing is disabled");
        String name = uri.getLastPathSegment();
        if (name != null && name.matches("discovery-[a-f0-9]{32}\\.mp4") && (BASE+name).equals(uri.toString()))
            return new File(getContext().getCacheDir(), name);
        throw new IllegalArgumentException("Unknown item");
    }
    @Override public boolean onCreate(){return true;}
    @Override public String getType(Uri uri) {
        resolve(uri);
        return "video/mp4";
    }
    @Override public ParcelFileDescriptor openFile(Uri uri,String mode) throws FileNotFoundException {
        File f=resolve(uri);
        if (!"r".equals(mode)) throw new FileNotFoundException("Read only");
        return ParcelFileDescriptor.open(f,ParcelFileDescriptor.MODE_READ_ONLY);
    }
    @Override public Cursor query(Uri uri,String[] projection,String selection,String[] args,String order) {
        File f=resolve(uri);
        if(projection==null)projection=new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE};
        MatrixCursor c=new MatrixCursor(projection);
        MatrixCursor.RowBuilder row=c.newRow();
        for(String key:projection) {
            if(OpenableColumns.DISPLAY_NAME.equals(key))row.add(f.getName());
            else if(OpenableColumns.SIZE.equals(key))row.add(f.length());
            else row.add(null);
        }
        return c;
    }
    @Override public Uri insert(Uri u, ContentValues v){throw new UnsupportedOperationException();}
    @Override public int delete(Uri u,String s,String[] a){throw new UnsupportedOperationException();}
    @Override public int update(Uri u,ContentValues v,String s,String[] a){throw new UnsupportedOperationException();}
}
