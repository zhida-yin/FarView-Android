import com.android.apksig.ApkSigner;
import com.android.apksig.ApkVerifier;
import java.io.File;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.cert.X509Certificate;
import java.util.Arrays;
import java.util.Collections;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/** Build-time only. Does not ship in the Android app. */
public final class BuildSigner {
    public static void main(String[] args) throws Exception {
        Path keys = Path.of(args[0]);
        char[] password = Files.readString(keys.resolve("password")).trim().toCharArray();
        KeyStore store = KeyStore.getInstance("PKCS12");
        PrivateKey key;
        try (InputStream file = Files.newInputStream(keys.resolve("farview.p12"))) {
            store.load(file, password);
            key = (PrivateKey) store.getKey("farview", password);
        } finally {
            Arrays.fill(password, '\0');
        }
        X509Certificate cert = (X509Certificate) store.getCertificate("farview");
        ApkSigner.SignerConfig signer = new ApkSigner.SignerConfig.Builder(
            "FARVIEW", new com.android.apksig.KeyConfig.Jca(key), Collections.singletonList(cert)).build();
        File apk = new File(args[2]);
        new ApkSigner.Builder(Collections.singletonList(signer))
            .setInputApk(new File(args[1])).setOutputApk(apk)
            .setMinSdkVersion(28).setV1SigningEnabled(false)
            .setV2SigningEnabled(true).setV3SigningEnabled(true)
            .setV4SigningEnabled(false).setAlignmentPreserved(false)
            .build().sign();

        ApkVerifier.Result result = new ApkVerifier.Builder(apk).build().verify();
        if (!result.isVerified() || !result.isVerifiedUsingV3Scheme()
                || !result.getSignerCertificates().equals(Collections.singletonList(cert))) {
            throw new IllegalStateException("APK verification failed: " + result.getAllErrors());
        }
        try (ZipFile contents = new ZipFile(apk)) {
            for (String path : new String[]{"classes.dex", "AndroidManifest.xml", "resources.arsc", "assets/index.html"}) {
                ZipEntry entry = contents.getEntry(path);
                if (entry == null || entry.getSize() == 0) throw new IllegalStateException(path);
                if (path.equals("resources.arsc") && entry.getMethod() != ZipEntry.STORED)
                    throw new IllegalStateException("Resource table must be stored uncompressed");
                if (path.equals("assets/index.html")) {
                    if (entry.getSize() > 65536 && entry.getMethod() != ZipEntry.DEFLATED)
                        throw new IllegalStateException("Expected deflated HTML asset");
                    System.out.printf("HTML asset: %,d → %,d bytes%n", entry.getSize(), entry.getCompressedSize());
                }
            }
        }
        System.out.print("Verified APK v3 signature. Certificate SHA-256: ");
        for (byte b : MessageDigest.getInstance("SHA-256").digest(cert.getEncoded())) {
            System.out.printf("%02x", b & 255);
        }
        System.out.println();
    }
}
