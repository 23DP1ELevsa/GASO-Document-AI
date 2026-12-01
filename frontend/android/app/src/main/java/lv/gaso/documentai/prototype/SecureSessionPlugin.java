package lv.gaso.documentai.prototype;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

@CapacitorPlugin(name = "SecureSession")
public class SecureSessionPlugin extends Plugin {
    private static final String KEY_ALIAS = "gaso_mobile_session";
    private static final String TOKEN = "token";
    private static final String CIPHER = "AES/GCM/NoPadding";

    @PluginMethod
    public void write(PluginCall call) {
        if (!isBundledApp(call)) return;
        String origin = call.getString("origin");
        String token = call.getString(TOKEN);
        if (origin == null || token == null || !token.matches("[a-f0-9]{24}\\|[A-Za-z0-9_-]{20,128}")) {
            call.reject("Invalid session");
            return;
        }
        try {
            Cipher cipher = Cipher.getInstance(CIPHER);
            cipher.init(Cipher.ENCRYPT_MODE, key(true));
            cipher.updateAAD(origin.getBytes(StandardCharsets.UTF_8));
            byte[] encrypted = cipher.doFinal(token.getBytes(StandardCharsets.UTF_8));
            String value = encode(cipher.getIV()) + ":" + encode(encrypted);
            if (!preferences().edit().putString(TOKEN, value).commit()) throw new IOException();
            call.resolve();
        } catch (GeneralSecurityException | IOException error) {
            call.reject("Could not save secure session");
        }
    }

    @PluginMethod
    public void read(PluginCall call) {
        if (!isBundledApp(call)) return;
        String origin = call.getString("origin");
        if (origin == null) {
            call.reject("Invalid session origin");
            return;
        }
        JSObject result = new JSObject();
        try {
            String value = preferences().getString(TOKEN, null);
            if (value != null) {
                String[] parts = value.split(":", 2);
                if (parts.length != 2) throw new GeneralSecurityException();
                Cipher cipher = Cipher.getInstance(CIPHER);
                cipher.init(Cipher.DECRYPT_MODE, key(false), new GCMParameterSpec(128, decode(parts[0])));
                cipher.updateAAD(origin.getBytes(StandardCharsets.UTF_8));
                result.put(TOKEN, new String(cipher.doFinal(decode(parts[1])), StandardCharsets.UTF_8));
            }
            call.resolve(result);
        } catch (GeneralSecurityException | IllegalArgumentException error) {
            // A new API origin or invalidated Keystore entry requires a new sign-in.
            clear(call);
        } catch (IOException error) {
            call.reject("Could not read secure session");
        }
    }

    @PluginMethod
    public void clear(PluginCall call) {
        if (!isBundledApp(call)) return;
        if (preferences().edit().remove(TOKEN).commit()) call.resolve(new JSObject());
        else call.reject("Could not clear secure session");
    }

    private boolean isBundledApp(PluginCall call) {
        if (getBridge().getServerUrl() == null && "https://app.gaso.invalid".equals(getBridge().getLocalUrl())) {
            return true;
        }
        call.reject("Secure sessions require bundled app assets");
        return false;
    }

    private SharedPreferences preferences() {
        return getContext().getSharedPreferences(KEY_ALIAS, Context.MODE_PRIVATE);
    }

    private SecretKey key(boolean create) throws GeneralSecurityException, IOException {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        SecretKey existing = (SecretKey) store.getKey(KEY_ALIAS, null);
        if (existing != null) return existing;
        if (!create) throw new GeneralSecurityException();
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setKeySize(256)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .build());
        return generator.generateKey();
    }

    private static String encode(byte[] bytes) {
        return Base64.encodeToString(bytes, Base64.NO_WRAP);
    }

    private static byte[] decode(String value) {
        return Base64.decode(value, Base64.NO_WRAP);
    }
}
