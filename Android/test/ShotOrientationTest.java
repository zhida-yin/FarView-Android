package cn.farview.discover;

/** JVM checks for a portrait-locked camera, including landscape-native devices. */
public final class ShotOrientationTest {
    private static void check(int sensor,int... expected) {
        for(int display=0;display<360;display+=90) {
            ShotOrientation shot=new ShotOrientation(sensor,display);
            int fallback=expected[(4-display/90)%4];
            shot.update(-1);
            assert shot.preview==fallback && shot.jpegDegrees()==fallback;
            for(int i=0;i<4;i++) {
                int direction=i*90;
                shot.update(direction);
                assert shot.jpegDegrees()==expected[i];
                for(int delta:new int[]{1,-1,40,46,44,49,-45,-49}) {
                    shot.update((direction+delta+360)%360);
                    assert shot.jpegDegrees()==expected[i] : "jitter at "+direction+" + "+delta;
                }
                shot.update(-1);
                assert shot.jpegDegrees()==expected[i];
                shot.update((direction+50)%360);
                assert shot.jpegDegrees()==expected[(i+1)%4];
                shot.update((direction+44)%360);
                assert shot.jpegDegrees()==expected[(i+1)%4];
                shot.update((direction+40)%360);
                assert shot.jpegDegrees()==expected[i];
                assert shot.preview==fallback;
            }
            shot.reset();
            shot.update(-1);
            assert shot.jpegDegrees()==fallback;
        }
    }

    public static void main(String[] args) {
        // Expected JPEG rotations for natural, left edge up, inverted, right edge up.
        check(90,90,180,270,0);
        check(270,270,0,90,180);
        check(0,0,90,180,270);
        check(180,180,270,0,90);
        System.out.println("PASS: rear JPEG rotation, fixed preview, flat fallback and diagonal jitter");
    }
}
