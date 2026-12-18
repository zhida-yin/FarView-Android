package cn.farview.discover;

/** Only offer camera-supported presets. An empty selector means fixed 1x. */
final class ShotZoom {
    final int ratio;
    final int[] options;

    ShotZoom(boolean closeUp, int requested, float limit) {
        if(!closeUp || !Float.isFinite(limit) || limit<2f) {
            options=new int[0];
            ratio=1;
            return;
        }
        if(limit<4f) options=new int[]{2};
        else if(limit<6f) options=new int[]{2,4};
        else options=new int[]{2,4,6};

        int selected=limit>=4f ? 4 : 2;
        for(int value:options)if(value==requested)selected=value;
        ratio=selected;
    }
}
