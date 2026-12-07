package lv.gaso.documentai.prototype;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;
import androidx.lifecycle.Lifecycle;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

@CapacitorPlugin(name = "AndroidUpdater")
public class AndroidUpdaterPlugin extends Plugin {
    public static class UpdateFileProvider extends FileProvider {}

    private static final String APK_TYPE = "application/vnd.android.package-archive";
    private static final String PENDING = "pending";
    private static final String IDLE = "idle";
    private static final String DOWNLOADING = "downloading";
    private static final String READY = "ready";
    private static final String VERIFYING = "verifying";
    private static final String PERMISSION = "permission";
    private static final String INSTALLING = "installing";

    private final ExecutorService checks = Executors.newSingleThreadExecutor();
    private final ExecutorService files = Executors.newSingleThreadExecutor();
    private final AtomicBoolean checking = new AtomicBoolean();
    private final AtomicBoolean cancelled = new AtomicBoolean();
    private File directory;
    private SharedPreferences preferences;
    // Install state is owned by the activity thread.
    private GitHubUpdates.Manifest manifest;
    private File apk;
    private String phase = IDLE;
    private String outcome;
    private boolean destroyed;

    @Override
    public void load() {
        directory = new File(getContext().getCacheDir(), "updates");
        preferences = getContext().getSharedPreferences("android-updates", 0);
        restorePendingInstall();
        File[] leftovers = directory.listFiles();
        if (leftovers != null) {
            for (File file : leftovers) {
                if (!file.equals(apk)) file.delete();
            }
        }
    }

    @PluginMethod
    public void getVersion(PluginCall call) {
        try {
            PackageInfo installed = installed(0);
            call.resolve(new JSObject().put("versionName", installed.versionName)
                .put("versionCode", PackageInfoCompat.getLongVersionCode(installed)));
        } catch (PackageManager.NameNotFoundException ex) {
            call.reject("Installed version unavailable", "version_unavailable");
        }
    }

    @PluginMethod
    public void checkLatest(PluginCall call) {
        if (!checking.compareAndSet(false, true)) {
            call.reject("A check is already running", "check_busy");
            return;
        }
        checks.execute(() -> {
            try {
                GitHubUpdates.Manifest latest = GitHubUpdates.latest();
                call.resolve(latest == null ? new JSObject() : new JSObject().put("manifest", latest.json()));
            } catch (Exception ex) {
                call.reject("Release check failed", "check_failed");
            } finally {
                checking.set(false);
            }
        });
    }

    @PluginMethod
    public void getInstallState(PluginCall call) {
        getActivity().runOnUiThread(() -> call.resolve(state()));
    }

    @PluginMethod
    public void download(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (!IDLE.equals(phase)) {
                call.reject("An update is already running", "update_busy");
                return;
            }
            try {
                manifest = GitHubUpdates.Manifest.parse(call.getObject("manifest", new JSObject()));
                if (manifest.versionCode() <= installedVersion()) throw new IOException("Obsolete update");
            } catch (Exception ex) {
                manifest = null;
                call.reject("Invalid update", "invalid_apk");
                return;
            }
            cancelled.set(false);
            outcome = null;
            phase = DOWNLOADING;
            GitHubUpdates.Manifest release = manifest;
            files.execute(() -> downloadFile(call, release));
        });
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (DOWNLOADING.equals(phase)) cancelled.set(true);
            if (READY.equals(phase)) finish("cancelled");
            call.resolve();
        });
    }

    private void downloadFile(PluginCall call, GitHubUpdates.Manifest release) {
        File partial = null;
        try {
            if (!directory.isDirectory() && !directory.mkdirs()) throw new IOException("Update cache unavailable");
            partial = File.createTempFile("update-", ".apk", directory);
            transfer(release, partial);
            verify(release, partial);
            File verified = partial;
            getActivity().runOnUiThread(() -> {
                if (cancelled.get() || destroyed) {
                    verified.delete();
                    if (!destroyed) finish("cancelled");
                } else {
                    apk = verified;
                    phase = READY;
                    publishState();
                }
                call.resolve(state());
            });
        } catch (Exception ex) {
            if (partial != null) partial.delete();
            getActivity().runOnUiThread(() -> {
                String code = cancelled.get() ? "cancelled" : ex instanceof InvalidApk ? "invalid_apk" : "download_failed";
                if (!destroyed) finish(code);
                call.resolve(state());
            });
        }
    }

    private void transfer(GitHubUpdates.Manifest release, File destination) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + TimeUnit.MINUTES.toMillis(15);
        HttpsURLConnection connection = GitHubUpdates.download(release, deadline);
        try {
            if (connection.getResponseCode() != 200) throw new IOException("APK download failed");
            long length = connection.getContentLengthLong();
            if (length >= 0 && length != release.size()) throw new InvalidApk();
            try (InputStream input = connection.getInputStream(); FileOutputStream output = new FileOutputStream(destination)) {
                byte[] buffer = new byte[64 * 1024];
                long received = 0;
                long lastProgress = 0;
                for (int count; (count = input.read(buffer)) != -1;) {
                    long now = SystemClock.elapsedRealtime();
                    if (cancelled.get() || now >= deadline) throw new IOException("Download interrupted");
                    received += count;
                    if (received > release.size()) throw new InvalidApk();
                    output.write(buffer, 0, count);
                    if (now - lastProgress >= 150 || received == release.size()) {
                        notifyListeners("downloadProgress", new JSObject().put("received", received).put("total", release.size()));
                        lastProgress = now;
                    }
                }
                if (received != release.size()) throw new InvalidApk();
            }
        } finally {
            connection.disconnect();
        }
    }

    private void verify(GitHubUpdates.Manifest release, File file) throws Exception {
        if (file.length() != release.size()) throw new InvalidApk();
        MessageDigest sha256 = MessageDigest.getInstance("SHA-256");
        try (InputStream input = new FileInputStream(file)) {
            byte[] buffer = new byte[64 * 1024];
            for (int count; (count = input.read(buffer)) != -1;) {
                if (cancelled.get()) throw new IOException("Verification cancelled");
                sha256.update(buffer, 0, count);
            }
        }
        byte[] expected = new byte[32];
        for (int index = 0; index < expected.length; index++) {
            expected[index] = (byte) Integer.parseInt(release.sha256().substring(2 * index, 2 * index + 2), 16);
        }
        if (!MessageDigest.isEqual(sha256.digest(), expected)) throw new InvalidApk();
        int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo current = installed(flags);
        PackageInfo incoming = getContext().getPackageManager().getPackageArchiveInfo(file.getAbsolutePath(), flags);
        if (incoming == null || !current.packageName.equals(incoming.packageName)
                || PackageInfoCompat.getLongVersionCode(incoming) != release.versionCode()
                || release.versionCode() <= PackageInfoCompat.getLongVersionCode(current)
                || !release.versionName().equals(incoming.versionName)) {
            throw new InvalidApk();
        }
        Signature[] currentSigners = signers(current);
        Signature[] incomingSigners = signers(incoming);
        if (currentSigners == null || currentSigners.length == 0 || incomingSigners == null
                || !new HashSet<>(Arrays.asList(currentSigners)).equals(new HashSet<>(Arrays.asList(incomingSigners)))) {
            throw new InvalidApk();
        }
    }

    private Signature[] signers(PackageInfo info) {
        if (Build.VERSION.SDK_INT < 28) return info.signatures;
        return info.signingInfo == null ? null : info.signingInfo.getApkContentsSigners();
    }

    @PluginMethod
    public void install(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (READY.equals(phase) && getActivity().getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED)) {
                continueInstall();
            }
            call.resolve(state());
        });
    }

    private void continueInstall() {
        if (Build.VERSION.SDK_INT >= 26 && !getContext().getPackageManager().canRequestPackageInstalls()) {
            phase = PERMISSION;
            try {
                savePendingInstall();
                activity().requestUpdatePermission(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getContext().getPackageName())));
                publishState();
            } catch (Exception ex) {
                finish("install_failed");
            }
            return;
        }
        phase = VERIFYING;
        publishState();
        GitHubUpdates.Manifest release = manifest;
        File verified = apk;
        files.execute(() -> {
            try {
                verify(release, verified);
                getActivity().runOnUiThread(this::launchInstaller);
            } catch (Exception ex) {
                getActivity().runOnUiThread(() -> {
                    if (!destroyed) finish("invalid_apk");
                });
            }
        });
    }

    private void launchInstaller() {
        if (destroyed || !VERIFYING.equals(phase)) return;
        if (!getActivity().getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED)) {
            phase = READY;
            publishState();
            return;
        }
        try {
            String authority = getContext().getPackageName() + ".update-files";
            Uri uri = FileProvider.getUriForFile(getContext(), authority, apk);
            Intent intent = new Intent(Intent.ACTION_INSTALL_PACKAGE)
                .setDataAndType(uri, APK_TYPE)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                .putExtra(Intent.EXTRA_RETURN_RESULT, true);
            ResolveInfo systemInstaller = getContext().getPackageManager().resolveActivity(intent,
                PackageManager.MATCH_DEFAULT_ONLY | PackageManager.MATCH_SYSTEM_ONLY);
            if (systemInstaller == null) throw new IOException("System installer unavailable");
            intent.setComponent(new ComponentName(systemInstaller.activityInfo.packageName, systemInstaller.activityInfo.name));
            phase = INSTALLING;
            savePendingInstall();
            activity().openUpdateInstaller(intent);
            publishState();
        } catch (Exception ex) {
            finish("install_failed");
        }
    }

    void updatePermissionReturned() {
        if (!PERMISSION.equals(phase)) return;
        if (Build.VERSION.SDK_INT >= 26 && !getContext().getPackageManager().canRequestPackageInstalls()) {
            finish("permission_denied");
        } else {
            phase = READY;
            try {
                savePendingInstall();
                publishState();
            } catch (IOException ex) {
                finish("install_failed");
            }
        }
    }

    void updateInstallerReturned(int resultCode) {
        if (!INSTALLING.equals(phase)) return;
        finish(resultCode == Activity.RESULT_OK ? "installed"
            : resultCode == Activity.RESULT_CANCELED ? "install_cancelled" : "install_failed");
    }

    private void restorePendingInstall() {
        if (activity().isRestoringUpdate()) {
            try {
                JSONObject saved = new JSONObject(preferences.getString(PENDING, ""));
                String filename = saved.getString("file");
                String savedPhase = saved.getString("phase");
                GitHubUpdates.Manifest release = GitHubUpdates.Manifest.parse(saved.getJSONObject("manifest"));
                if (filename.matches("update--?[0-9]+\\.apk") && release.versionCode() > installedVersion()
                        && System.currentTimeMillis() - saved.getLong("created") < TimeUnit.DAYS.toMillis(1)
                        && (PERMISSION.equals(savedPhase) || INSTALLING.equals(savedPhase) || READY.equals(savedPhase))) {
                    File file = new File(directory, filename);
                    if (file.isFile()) {
                        phase = savedPhase;
                        manifest = release;
                        apk = file;
                        return;
                    }
                }
            } catch (Exception ignored) {
                // A missing or unreadable cache entry can be downloaded again.
            }
        }
        preferences.edit().remove(PENDING).apply();
    }

    private void savePendingInstall() throws IOException {
        JSObject pending = new JSObject().put("file", apk.getName()).put("phase", phase)
            .put("manifest", manifest.json()).put("created", System.currentTimeMillis());
        if (!preferences.edit().putString(PENDING, pending.toString()).commit()) {
            throw new IOException("Could not save pending install");
        }
    }

    private void finish(String result) {
        if (apk != null) {
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".update-files", apk);
            getContext().revokeUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            apk.delete();
        }
        preferences.edit().remove(PENDING).apply();
        apk = null;
        manifest = null;
        phase = IDLE;
        outcome = result;
        publishState();
    }

    private JSObject state() {
        JSObject state = new JSObject().put("phase", phase);
        if (manifest != null) state.put("manifest", manifest.json());
        if (outcome != null) state.put("outcome", outcome);
        return state;
    }

    private void publishState() {
        if (!destroyed) notifyListeners("installState", state());
    }

    private MainActivity activity() {
        return (MainActivity) getActivity();
    }

    private PackageInfo installed(int flags) throws PackageManager.NameNotFoundException {
        return getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), flags);
    }

    private long installedVersion() throws PackageManager.NameNotFoundException {
        return PackageInfoCompat.getLongVersionCode(installed(0));
    }

    @Override
    protected void handleOnDestroy() {
        destroyed = true;
        cancelled.set(true);
        checks.shutdown();
        files.shutdown();
    }

    private static class InvalidApk extends IOException {}
}
