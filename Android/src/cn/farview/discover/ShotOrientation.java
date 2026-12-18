package cn.farview.discover;

/** Back camera. The viewfinder follows the display, the JPEG follows gravity. */
final class ShotOrientation {
    private final int sensor;
    final int preview;
    private int jpeg;

    ShotOrientation(int sensorDegrees,int displayDegrees) {
        sensor=sensorDegrees;
        preview=(sensor-displayDegrees+360)%360;
        reset();
    }

    void reset(){jpeg=preview;}

    void update(int degrees) {
        // Keep the last stable direction when flat or within 5° of a diagonal.
        if(degrees<0 || degrees>=360 || Math.abs(degrees%90-45)<5)return;
        // OrientationEventListener and Display.getRotation use opposite signs.
        int device=(degrees+45)/90*90;
        jpeg=(sensor+device)%360;
    }

    int jpegDegrees(){return jpeg;}
}
