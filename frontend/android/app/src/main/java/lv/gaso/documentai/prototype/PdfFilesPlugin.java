package lv.gaso.documentai.prototype;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;
import org.json.JSONException;

@CapacitorPlugin(name = "PdfFiles")
public class PdfFilesPlugin extends Plugin {
    private static final String MIME = "application/pdf";
    private static final int CHUNK_BYTES = 512 * 1024;
    private static final int MAX_BYTES = 80 * 1024 * 1024;
    private static final long CACHE_LIFETIME = TimeUnit.HOURS.toMillis(24);
    private static final String SAVE_RESULTS = "pdf-save-results";
    private static final String DELIVERY_ID = "[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}";
    private boolean saving;

    @Override
    public void load() {
        execute(this::clearExpired);
    }

    private File cacheRoot() {
        return new File(getContext().getCacheDir(), "pdf-delivery");
    }

    private File fileFor(PluginCall call) throws IOException {
        String id = call.getString("id", "");
        String name = call.getString("name", "");
        if (!id.matches(DELIVERY_ID) ||
            !name.matches("[\\p{L}\\p{M}\\p{N}._-]+\\.pdf") ||
            name.getBytes(StandardCharsets.UTF_8).length > 220) {
            throw new IOException("Invalid PDF path");
        }
        File directory = new File(cacheRoot().getCanonicalFile(), id);
        File file = new File(directory, name);
        if (!file.getCanonicalFile().equals(file)) throw new IOException("Invalid PDF path");
        return file;
    }

    @PluginMethod
    public void stage(PluginCall call) {
        try {
            File file = fileFor(call);
            int offset = call.getInt("offset", -1);
            String encoded = call.getString("data", "");
            if (offset < 0 || encoded.length() > ((CHUNK_BYTES + 2) / 3) * 4) {
                throw new IOException("Invalid PDF chunk");
            }
            byte[] data = Base64.decode(encoded, Base64.NO_WRAP);
            if (data.length == 0 || data.length > CHUNK_BYTES || offset > MAX_BYTES - data.length ||
                offset != file.length()) {
                throw new IOException("Invalid PDF chunk");
            }
            File directory = file.getParentFile();
            if (offset == 0) {
                clearExpired();
                if (!directory.mkdirs()) throw new IOException("Cannot create PDF cache");
            }
            try (FileOutputStream stream = new FileOutputStream(file, offset != 0)) {
                stream.write(data);
            }
            call.resolve();
        } catch (IOException | IllegalArgumentException | SecurityException error) {
            call.reject("Cannot stage PDF", "file");
        }
    }

    private File stagedPdf(PluginCall call) throws IOException {
        File file = fileFor(call);
        if (!file.isFile() || file.length() != call.getInt("size", -1)) {
            throw new IOException("Incomplete PDF");
        }
        try (FileInputStream input = new FileInputStream(file)) {
            for (byte value : "%PDF-".getBytes(StandardCharsets.US_ASCII)) {
                if (input.read() != value) throw new IOException("Invalid PDF header");
            }
        }
        return file;
    }

    @PluginMethod
    public void save(PluginCall call) {
        if (saving) {
            call.reject("A PDF picker is already open", "busy");
            return;
        }
        try {
            File file = stagedPdf(call);
            Intent picker = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType(MIME)
                .putExtra(Intent.EXTRA_TITLE, file.getName());
            saving = true;
            startActivityForResult(call, picker, "documentCreated");
        } catch (IOException | ActivityNotFoundException | SecurityException error) {
            saving = false;
            call.reject("Cannot create PDF", "file");
        }
    }

    @ActivityCallback
    private void documentCreated(PluginCall call, ActivityResult result) {
        execute(() -> {
            try {
                if (call == null) return;
                if (result.getResultCode() == Activity.RESULT_CANCELED) {
                    call.resolve(saveResult(call, "cancelled", null));
                    return;
                }
                Uri uri = result.getData() == null ? null : result.getData().getData();
                if (result.getResultCode() != Activity.RESULT_OK || uri == null ||
                    !ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) {
                    throw new IOException("Missing document URI");
                }
                writeDocument(stagedPdf(call), uri);
                call.resolve(saveResult(call, "saved", displayName(uri)));
            } catch (IOException | RuntimeException error) {
                if (call != null) {
                    saveResult(call, "error", null);
                    call.reject("Cannot write PDF", "file");
                }
            } finally {
                saving = false;
            }
        });
    }

    private SharedPreferences saveResults() {
        return getContext().getSharedPreferences(SAVE_RESULTS, Context.MODE_PRIVATE);
    }

    private JSObject saveResult(PluginCall call, String status, String name) {
        String id = call.getString("id", "");
        JSObject result = new JSObject();
        result.put("id", id);
        result.put("status", status);
        result.put("downloadedAt", System.currentTimeMillis());
        if (name != null) result.put("name", name);
        // The WebView may be recreated or waiting for the account to be restored.
        if (id.matches(DELIVERY_ID)) saveResults().edit().putString(id, result.toString()).commit();
        return result;
    }

    @PluginMethod
    public void getSaveResult(PluginCall call) {
        String id = call.getString("id", "");
        try {
            String saved = id.matches(DELIVERY_ID) ? saveResults().getString(id, null) : null;
            call.resolve(saved == null ? new JSObject() : new JSObject(saved));
        } catch (JSONException error) {
            call.reject("Invalid PDF save result", "file");
        }
    }

    @PluginMethod
    public void ackSaveResult(PluginCall call) {
        String id = call.getString("id", "");
        if (id.matches(DELIVERY_ID)) saveResults().edit().remove(id).apply();
        call.resolve();
    }

    private String displayName(Uri uri) {
        try (Cursor cursor = getContext().getContentResolver()
            .query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            return cursor != null && cursor.moveToFirst() ? cursor.getString(0) : null;
        } catch (RuntimeException ignored) {
            return null;
        }
    }

    private void writeDocument(File file, Uri uri) throws IOException {
        ContentResolver resolver = getContext().getContentResolver();
        try {
            String type = resolver.getType(uri);
            if (type != null && !MIME.equalsIgnoreCase(type) &&
                !"application/octet-stream".equalsIgnoreCase(type)) {
                throw new IOException("Unexpected document MIME type");
            }
            try (FileInputStream input = new FileInputStream(file);
                 OutputStream output = resolver.openOutputStream(uri, "wt")) {
                if (output == null) throw new IOException("Document provider is unavailable");
                byte[] buffer = new byte[64 * 1024];
                int count;
                while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
                output.flush();
            }
        } catch (IOException | RuntimeException error) {
            try {
                DocumentsContract.deleteDocument(resolver, uri);
            } catch (IOException | RuntimeException ignored) {
                // Some document providers do not support deletion.
            }
            throw error;
        }
    }

    @PluginMethod
    public void open(PluginCall call) {
        handOff(call, false);
    }

    @PluginMethod
    public void share(PluginCall call) {
        handOff(call, true);
    }

    private void handOff(PluginCall call, boolean share) {
        try {
            File file = stagedPdf(call);
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".pdf-files", file);
            Intent intent = share
                ? new Intent(Intent.ACTION_SEND).setType(MIME).putExtra(Intent.EXTRA_STREAM, uri)
                : new Intent(Intent.ACTION_VIEW).setDataAndType(uri, MIME);
            intent.setClipData(ClipData.newRawUri(file.getName(), uri));
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(share ? Intent.createChooser(intent, "Kopīgot PDF") : intent);
            resolve(call, share ? "shared" : "opened");
        } catch (ActivityNotFoundException error) {
            call.reject("No compatible app", share ? "noShare" : "noViewer");
        } catch (IOException | IllegalArgumentException | SecurityException error) {
            call.reject("Cannot hand off PDF", "file");
        }
    }

    @PluginMethod
    public void discard(PluginCall call) {
        try {
            File file = fileFor(call);
            file.delete();
            file.getParentFile().delete();
            call.resolve();
        } catch (IOException | SecurityException error) {
            call.reject("Cannot clear PDF cache", "file");
        }
    }

    private void clearExpired() {
        File[] directories = cacheRoot().listFiles();
        if (directories == null) return;
        long cutoff = System.currentTimeMillis() - CACHE_LIFETIME;
        for (File directory : directories) {
            File[] files = directory.listFiles();
            if (files == null) continue;
            for (File file : files) {
                if (file.lastModified() < cutoff) file.delete();
            }
            directory.delete();
        }
    }

    private void resolve(PluginCall call, String status) {
        JSObject result = new JSObject();
        result.put("status", status);
        call.resolve(result);
    }
}
