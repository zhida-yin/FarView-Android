package cn.farview.discover;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.util.Base64;
import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaFormat;
import android.media.MediaMuxer;
import android.opengl.EGL14;
import android.opengl.EGLConfig;
import android.opengl.EGLContext;
import android.opengl.EGLDisplay;
import android.opengl.EGLExt;
import android.opengl.EGLSurface;
import android.opengl.GLUtils;
import android.os.SystemClock;
import android.view.Surface;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.function.IntConsumer;

import static android.opengl.GLES20.*;

/** One silent full-frame AVC track, rendered on the calling background thread. */
public final class FilmEncoder {
    private static final int FPS = 24, SECONDS = 6;
    private static final int FRAMES = SECONDS * FPS;
    private static final String AVC = MediaFormat.MIMETYPE_VIDEO_AVC;

    private FilmEncoder() {}

    public static boolean render(File wide, File near, File output, JSONObject config,
                              IntConsumer progress) throws Exception {
        checkCancelled();
        if (progress != null) progress.accept(0);
        int width = config.getInt("width"), height = config.getInt("height");
        if (!((width==720 && height==1280) || (width==1280 && height==720)))
            throw new IOException("不支持的短片尺寸");
        File parent = output.getAbsoluteFile().getParentFile();
        File work = File.createTempFile("farview-", ".mp4", parent);
        Bitmap scene = null, detail = null, frame = null;
        boolean published = false;
        try {
            scene = BitmapFactory.decodeFile(wide.getPath());
            detail = BitmapFactory.decodeFile(near.getPath());
            if (scene == null || detail == null) throw new IOException("无法读取照片");
            frame = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
            try (Story story = new Story(scene, detail, config, frame);
                 Writer writer = new Writer()) {
                writer.open(work, width, height);
                int last = 0;
                for (int i = 0; i < FRAMES; i++) {
                    checkCancelled();
                    writer.drain(false);
                    story.draw(i);
                    writer.gl.submit(frame, i * 1_000_000_000L / FPS);
                    int percent = (i + 1) * 99 / FRAMES;
                    if (progress != null && percent != last) progress.accept(percent);
                    last = percent;
                }
                writer.finish();
            }
            checkCancelled();
            Files.move(work.toPath(), output.toPath(), StandardCopyOption.REPLACE_EXISTING);
            published = true;
        } finally {
            if (!published) work.delete();
            if (frame != null) frame.recycle();
            if (detail != null) detail.recycle();
            if (scene != null) scene.recycle();
        }
        if (progress != null) progress.accept(100);
        return width > height;
    }

    private static void checkCancelled() throws InterruptedException {
        if (Thread.currentThread().isInterrupted()) throw new InterruptedException("已取消制作");
    }

    /**
     * Use the same four text strips and supersampled ellipse that the
     * WebView draws. Decode each overlay once, then move it with the photo.
     */
    private static final class Story implements AutoCloseable {
        private final Canvas canvas;
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        private final RectF rect = new RectF();
        private final Bitmap[] images = new Bitmap[7];
        private final JSONArray frames;

        Story(Bitmap wide, Bitmap near, JSONObject config, Bitmap output) throws Exception {
            canvas = new Canvas(output);
            canvas.scale(2, 2);
            images[0] = wide;
            images[1] = near;
            frames = config.getJSONArray("frames");
            JSONArray overlays = config.getJSONArray("overlays");
            if (frames.length() != FRAMES || overlays.length() != images.length-2)
                throw new IOException("短片画面不完整");
            try {
                for (int i=2; i<images.length; i++) images[i] = decodeOverlay(overlays.getString(i-2),i==6);
            } catch (Exception e) {
                close();
                throw e;
            }
        }

        private Bitmap decodeOverlay(String png, boolean marker) throws IOException {
            if (png.length() > 1048576) throw new IOException("图层过大");
            byte[] bytes = Base64.decode(png, Base64.DEFAULT);
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
            if (opts.outWidth <= 0 || opts.outHeight <= 0 || opts.outWidth > 1280 || opts.outHeight > (marker ? 1280 : 256))
                throw new IOException("图层尺寸无效");
            Bitmap bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
            if (bitmap == null) throw new IOException("无法读取图层");
            return bitmap;
        }

        void draw(int index) throws Exception {
            canvas.drawColor(0xff000000);
            JSONArray ops = frames.getJSONArray(index);
            if (ops.length()<1 || ops.length()>6) throw new IOException("短片画面无效");
            for (int i=0; i<ops.length(); i++) {
                JSONArray op = ops.getJSONArray(i);
                int id = op.getInt(0);
                float x = (float)op.getDouble(1), y = (float)op.getDouble(2);
                float w = (float)op.getDouble(3), h = (float)op.getDouble(4);
                float alpha = (float)op.getDouble(5);
                if (id<0 || id>=images.length) throw new IOException("短片图层无效");
                rect.set(x, y, x+w, y+h);
                paint.setAlpha(Math.round(255*alpha));
                canvas.drawBitmap(images[id], null, rect, paint);
            }
        }

        @Override public void close() {
            for (int i=2; i<images.length; i++) if (images[i]!=null) images[i].recycle();
        }
    }

    private static final class Writer implements AutoCloseable {
        private final MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
        private MediaCodec codec;
        private MediaMuxer mux;
        private Surface surface;
        private final Renderer gl = new Renderer();
        private int track = -1, samples;
        private boolean eos;

        void open(File work, int width, int height) throws Exception {
            MediaFormat f = MediaFormat.createVideoFormat(AVC, width, height);
            f.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
            f.setInteger(MediaFormat.KEY_BIT_RATE, 4_000_000);
            f.setInteger(MediaFormat.KEY_FRAME_RATE, FPS);
            f.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 2);
            codec = MediaCodec.createEncoderByType(AVC);
            codec.configure(f, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
            surface = codec.createInputSurface();
            gl.open(surface, width, height);
            mux = new MediaMuxer(work.getPath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
            codec.start();
        }

        void drain(boolean finishing) throws Exception {
            long timeout = SystemClock.elapsedRealtime() + 15000;
            while (!eos) {
                checkCancelled();
                if (SystemClock.elapsedRealtime() > timeout)
                    throw new IOException("视频编码超时");
                int index = codec.dequeueOutputBuffer(info, finishing ? 10000 : 0);
                if (index == MediaCodec.INFO_TRY_AGAIN_LATER) {
                    if (!finishing) return;
                } else if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    if (track != -1) throw new IOException("编码参数发生变化");
                    track = mux.addTrack(codec.getOutputFormat());
                    mux.start();
                } else if (index >= 0) {
                    try {
                        eos = (info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0;
                        if (info.size <= 0 || (info.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0) continue;
                        ByteBuffer buffer = codec.getOutputBuffer(index);
                        if (track < 0 || buffer == null) throw new IOException("视频编码失败");
                        buffer.position(info.offset);
                        buffer.limit(info.offset + info.size);
                        info.flags &= ~MediaCodec.BUFFER_FLAG_END_OF_STREAM;
                        mux.writeSampleData(track, buffer, info);
                        samples++;
                    } finally {
                        codec.releaseOutputBuffer(index, false);
                    }
                }
            }
        }

        void finish() throws Exception {
            codec.signalEndOfInputStream();
            drain(true);
            if (samples != FRAMES) throw new IOException("合成帧不完整");
            // Explicit endpoint keeps the last sample duration exact at 24 fps.
            info.set(0, 0, SECONDS * 1_000_000L, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
            mux.writeSampleData(track, ByteBuffer.allocateDirect(1), info);
            mux.stop();
        }

        @Override public void close() {
            gl.close();
            if (codec != null) codec.release();
            if (surface != null) surface.release();
            if (mux != null) mux.release();
        }
    }

    /** Upload the opaque bitmap to a recordable EGL window. The codec handles YUV layout. */
    private static final class Renderer {
        private EGLDisplay display = EGL14.EGL_NO_DISPLAY;
        private EGLContext context = EGL14.EGL_NO_CONTEXT;
        private EGLSurface window = EGL14.EGL_NO_SURFACE;
        private FloatBuffer quad;

        private void require(boolean ok) throws IOException {
            if (!ok) throw new IOException("该设备无法创建短片画面");
        }

        private int shader(int type, String source) throws IOException {
            int id = glCreateShader(type);
            glShaderSource(id, source);
            glCompileShader(id);
            int[] status = new int[1];
            glGetShaderiv(id, GL_COMPILE_STATUS, status, 0);
            require(status[0] == GL_TRUE);
            return id;
        }

        void open(Surface surface, int width, int height) throws IOException {
            display = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY);
            int[] scratch = new int[2];
            require(display != EGL14.EGL_NO_DISPLAY && EGL14.eglInitialize(display, scratch, 0, scratch, 1));
            int[] attrs = {
                EGL14.EGL_RED_SIZE, 8, EGL14.EGL_GREEN_SIZE, 8, EGL14.EGL_BLUE_SIZE, 8,
                EGL14.EGL_SURFACE_TYPE, EGL14.EGL_WINDOW_BIT,
                EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT,
                EGLExt.EGL_RECORDABLE_ANDROID, 1, EGL14.EGL_NONE
            };
            EGLConfig[] configs = new EGLConfig[1];
            require(EGL14.eglChooseConfig(display, attrs, 0, configs, 0, 1, scratch, 0) && scratch[0] > 0);
            context = EGL14.eglCreateContext(display, configs[0], EGL14.EGL_NO_CONTEXT,
                    new int[]{EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE}, 0);
            require(context != EGL14.EGL_NO_CONTEXT);
            window = EGL14.eglCreateWindowSurface(display, configs[0], surface, new int[]{EGL14.EGL_NONE}, 0);
            require(window != EGL14.EGL_NO_SURFACE && EGL14.eglMakeCurrent(display, window, window, context));
            int program = glCreateProgram();
            glAttachShader(program, shader(GL_VERTEX_SHADER, "attribute vec4 a; varying vec2 uv;"
                + "void main(){uv=a.zw;gl_Position=vec4(a.xy,0.,1.);}"));
            glAttachShader(program, shader(GL_FRAGMENT_SHADER, "precision mediump float; varying vec2 uv;"
                + "uniform sampler2D photo;void main(){gl_FragColor=texture2D(photo,uv);}"));
            glLinkProgram(program);
            glGetProgramiv(program, GL_LINK_STATUS, scratch, 0);
            require(scratch[0] == GL_TRUE);
            glUseProgram(program);
            glViewport(0, 0, width, height);
            int vertex = glGetAttribLocation(program, "a");
            // Bitmap row zero is the top of the frame; EGL starts at bottom left.
            quad = ByteBuffer.allocateDirect(16 * 4).order(ByteOrder.nativeOrder()).asFloatBuffer();
            quad.put(new float[]{-1,-1,0,1, 1,-1,1,1, -1,1,0,0, 1,1,1,0});
            quad.position(0);
            glEnableVertexAttribArray(vertex);
            glVertexAttribPointer(vertex, 4, GL_FLOAT, false, 0, quad);
            glGenTextures(1, scratch, 0);
            glBindTexture(GL_TEXTURE_2D, scratch[0]);
            glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
            glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
            glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
            glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
            glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA, width, height, 0, GL_RGBA, GL_UNSIGNED_BYTE, null);
            require(glGetError() == GL_NO_ERROR);
        }

        void submit(Bitmap frame, long timeNs) throws IOException {
            GLUtils.texSubImage2D(GL_TEXTURE_2D, 0, 0, 0, frame);
            glDrawArrays(GL_TRIANGLE_STRIP, 0, 4);
            require(glGetError() == GL_NO_ERROR
                && EGLExt.eglPresentationTimeANDROID(display, window, timeNs)
                && EGL14.eglSwapBuffers(display, window));
        }

        void close() {
            if (display == EGL14.EGL_NO_DISPLAY) return;
            EGL14.eglMakeCurrent(display, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT);
            if (window != EGL14.EGL_NO_SURFACE) EGL14.eglDestroySurface(display, window);
            if (context != EGL14.EGL_NO_CONTEXT) EGL14.eglDestroyContext(display, context);
            EGL14.eglReleaseThread();
            EGL14.eglTerminate(display);
        }
    }
}
