package cn.farview.discover;

import java.util.Arrays;

/** JVM checks for camera capability boundaries, defaults and restored selections. */
public final class ShotZoomTest {
    private static void check(float limit, int initial, int... expected) {
        for(int request:new int[]{0,1,2,3,4,5,6,8}) {
            ShotZoom wide=new ShotZoom(false,request,limit);
            assert wide.options.length==0 && wide.ratio==1;
            ShotZoom detail=new ShotZoom(true,request,limit);
            assert Arrays.equals(detail.options,expected) : "unexpected choices at "+limit;
            int selection=Arrays.binarySearch(expected,request)>=0 ? request : initial;
            assert detail.ratio==selection : "limit "+limit+", requested "+request;
        }
    }
    public static void main(String[] args) {
        for(float limit:new float[]{Float.NaN,Float.POSITIVE_INFINITY,0,1,1.99f})check(limit,1);
        for(float limit:new float[]{2,2.8f,3,3.99f})check(limit,2,2);
        for(float limit:new float[]{4,5,5.99f})check(limit,4,2,4);
        for(float limit:new float[]{6,8,12,30})check(limit,4,2,4,6);
        System.out.println("PASS: fixed 1x, default 4x with 2x/1x fallback and restored selections at 16 camera limits");
    }
}
