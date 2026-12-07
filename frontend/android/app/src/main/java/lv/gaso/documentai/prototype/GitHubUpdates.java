package lv.gaso.documentai.prototype;

import android.os.SystemClock;
import com.getcapacitor.JSObject;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

final class GitHubUpdates {
    private static final String REPOSITORY = "23DP1ELevsa/GASO-Document-AI";
    private static final String LATEST = "https://api.github.com/repos/" + REPOSITORY + "/releases/latest";
    private static final String DOWNLOAD = "https://github.com/" + REPOSITORY + "/releases/download/";
    private static final Pattern VERSION = Pattern.compile("(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)");
    private static final long MAX_APK = 512L * 1024 * 1024;
    private static final int TIMEOUT = 8_000;

    record Manifest(int versionCode, String versionName, String apkUrl, String sha256, long size, String changelog) {
        static Manifest parse(JSONObject json) throws JSONException {
            long code = integer(json, "versionCode");
            long size = integer(json, "size");
            String name = string(json, "versionName");
            String url = string(json, "apkUrl");
            String sha = string(json, "sha256");
            String changes = string(json, "changelog");
            if (code < 1 || code > 2_100_000_000L || size < 1 || size > MAX_APK
                    || name.length() > 40 || !VERSION.matcher(name).matches()
                    || !url.equals(assetUrl("v" + name, "gaso-document-ai.apk"))
                    || !sha.matches("[a-fA-F0-9]{64}") || changes.trim().isEmpty() || changes.length() > 12_000) {
                throw new JSONException("Invalid update manifest");
            }
            return new Manifest((int) code, name, url, sha, size, changes);
        }

        JSObject json() {
            return new JSObject().put("versionCode", versionCode).put("versionName", versionName)
                .put("apkUrl", apkUrl).put("sha256", sha256).put("size", size).put("changelog", changelog);
        }
    }

    static Manifest latest() throws IOException, JSONException {
        long deadline = SystemClock.elapsedRealtime() + 25_000;
        JSONObject release = readJson(URI.create(LATEST), false, 1024 * 1024, deadline);
        if (release == null) return null;
        if (!(release.get("draft") instanceof Boolean draft) || !(release.get("prerelease") instanceof Boolean prerelease)) {
            throw new JSONException("Invalid release metadata");
        }
        if (draft || prerelease) return null;
        String tag = string(release, "tag_name");
        if (tag.length() < 2 || tag.length() > 41 || !tag.startsWith("v") || !VERSION.matcher(tag.substring(1)).matches()) {
            throw new JSONException("Invalid release tag");
        }
        JSONArray assets = release.getJSONArray("assets");
        JSONObject manifestAsset = asset(assets, tag, "update.json");
        JSONObject apkAsset = asset(assets, tag, "gaso-document-ai.apk");
        JSONObject data = readJson(URI.create(string(manifestAsset, "browser_download_url")), true, 80_000, deadline);
        Manifest manifest = Manifest.parse(data);
        String digest = apkAsset.optString("digest");
        if (!tag.equals("v" + manifest.versionName()) || integer(apkAsset, "size") != manifest.size()
                || (!digest.isEmpty() && !"null".equals(digest) && !digest.equalsIgnoreCase("sha256:" + manifest.sha256()))) {
            throw new JSONException("Release assets do not match the manifest");
        }
        return manifest;
    }

    private static JSONObject asset(JSONArray assets, String tag, String filename) throws JSONException {
        for (int index = 0; index < assets.length(); index++) {
            JSONObject item = assets.getJSONObject(index);
            if (filename.equals(item.optString("name")) && "uploaded".equals(item.optString("state"))
                    && assetUrl(tag, filename).equals(item.optString("browser_download_url"))) {
                return item;
            }
        }
        throw new JSONException("Missing release asset");
    }

    private static String assetUrl(String tag, String filename) {
        return DOWNLOAD + tag + "/" + filename;
    }

    private static long integer(JSONObject json, String name) throws JSONException {
        Object value = json.get(name);
        if (value instanceof Integer || value instanceof Long) return ((Number) value).longValue();
        throw new JSONException("Expected an integer");
    }

    private static String string(JSONObject json, String name) throws JSONException {
        Object value = json.get(name);
        if (value instanceof String text) return text;
        throw new JSONException("Expected a string");
    }

    private static JSONObject readJson(URI url, boolean asset, int maxBytes, long deadline) throws IOException, JSONException {
        HttpsURLConnection connection = connect(url, asset, deadline);
        try {
            int status = connection.getResponseCode();
            if (!asset && status == 404) return null;
            if (status != 200) throw new IOException("GitHub request failed");
            try (InputStream input = connection.getInputStream(); ByteArrayOutputStream buffer = new ByteArrayOutputStream()) {
                byte[] bytes = new byte[8192];
                for (int count; (count = input.read(bytes)) != -1;) {
                    if (buffer.size() + count > maxBytes || SystemClock.elapsedRealtime() >= deadline) {
                        throw new IOException("GitHub response limit exceeded");
                    }
                    buffer.write(bytes, 0, count);
                }
                JSONTokener json = new JSONTokener(new String(buffer.toByteArray(), StandardCharsets.UTF_8));
                if (!(json.nextValue() instanceof JSONObject object) || json.nextClean() != 0) {
                    throw new JSONException("Invalid GitHub JSON response");
                }
                return object;
            }
        } finally {
            connection.disconnect();
        }
    }

    static HttpsURLConnection download(Manifest manifest, long deadline) throws IOException {
        return connect(URI.create(manifest.apkUrl()), true, deadline);
    }

    private static HttpsURLConnection connect(URI initial, boolean asset, long deadline) throws IOException {
        URI url = initial;
        for (int redirects = 0; redirects <= 4; redirects++) {
            int timeout = (int) Math.min(TIMEOUT, deadline - SystemClock.elapsedRealtime());
            if (timeout <= 0) throw new IOException("GitHub request timed out");
            HttpsURLConnection connection = (HttpsURLConnection) url.toURL().openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(timeout);
            connection.setReadTimeout(timeout);
            connection.setRequestProperty("Accept-Encoding", "identity");
            connection.setRequestProperty("User-Agent", "GASO-Document-AI-Android");
            if (!asset) connection.setRequestProperty("Accept", "application/vnd.github+json");
            boolean handoff = false;
            try {
                int status = connection.getResponseCode();
                if (!asset || !isRedirect(status)) {
                    handoff = true;
                    return connection;
                }
                String location = connection.getHeaderField("Location");
                if (location == null) throw new IOException("Missing redirect location");
                url = url.resolve(location);
                if (!isTrustedRedirect(initial, url)) throw new IOException("Untrusted release redirect");
            } finally {
                if (!handoff) connection.disconnect();
            }
        }
        throw new IOException("Too many release redirects");
    }

    static boolean isTrustedRedirect(URI initial, URI target) {
        return "https".equals(target.getScheme()) && target.getHost() != null
            && target.getPort() == -1 && target.getRawUserInfo() == null && target.getRawFragment() == null
            && (initial.equals(target) || switch (target.getHost()) {
                case "release-assets.githubusercontent.com", "objects.githubusercontent.com",
                     "github-releases.githubusercontent.com" -> true;
                default -> false;
            });
    }

    private static boolean isRedirect(int status) {
        return status == 301 || status == 302 || status == 303 || status == 307 || status == 308;
    }

    private GitHubUpdates() {}
}
