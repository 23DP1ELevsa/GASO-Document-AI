package lv.gaso.documentai.prototype;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.net.URI;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class GitHubUpdatesTest {
    private static final String APK_URL =
        "https://github.com/23DP1ELevsa/GASO-Document-AI/releases/download/v0.1.2/gaso-document-ai.apk";

    private JSONObject manifest() throws JSONException {
        return new JSONObject().put("versionCode", 3).put("versionName", "0.1.2")
            .put("apkUrl", APK_URL).put("sha256", "aeaeaeaeaeaeaeaeaeaeaeaeaeaeaeaeaeaeaeaeaeaeaeaeaeaeaeaeaeaeaeae")
            .put("size", 19_000_000).put("changelog", "Uzlabota dokumentu apstrāde.");
    }

    @Test
    public void manifestRejectsMissingFieldsAndWrongTypesOrBounds() throws JSONException {
        assertEquals(3, GitHubUpdates.Manifest.parse(manifest()).versionCode());
        assertThrows(JSONException.class, () -> GitHubUpdates.Manifest.parse(new JSONObject()));
        assertThrows(JSONException.class, () -> GitHubUpdates.Manifest.parse(manifest().put("versionCode", "3")));
        assertThrows(JSONException.class, () -> GitHubUpdates.Manifest.parse(manifest().put("size", 0)));
        assertThrows(JSONException.class, () -> GitHubUpdates.Manifest.parse(manifest().put("size", 1_000_000_000)));
        assertThrows(JSONException.class, () -> GitHubUpdates.Manifest.parse(manifest().put("sha256", "invalid")));
        assertThrows(JSONException.class, () -> GitHubUpdates.Manifest.parse(manifest().put("changelog", " ")));
    }

    @Test
    public void onlyCanonicalTagAndRepositoryCanSupplyAnApk() {
        assertThrows(JSONException.class, () -> GitHubUpdates.Manifest.parse(manifest().put("versionName", "0.1.3")));
        assertThrows(JSONException.class, () -> GitHubUpdates.Manifest.parse(manifest().put("apkUrl",
            APK_URL.replace("23DP1ELevsa", "someone-else"))));
        assertThrows(JSONException.class, () -> GitHubUpdates.Manifest.parse(manifest().put("apkUrl",
            APK_URL.replace("v0.1.2", "latest"))));
    }

    @Test
    public void redirectsAllowOnlyExactHttpsCdnHosts() {
        URI initial = URI.create(APK_URL);
        assertTrue(GitHubUpdates.isTrustedRedirect(initial, URI.create("https://release-assets.githubusercontent.com/file?sig=example")));
        assertTrue(GitHubUpdates.isTrustedRedirect(initial, URI.create("https://objects.githubusercontent.com/file")));
        for (String target : new String[] {
            "http://release-assets.githubusercontent.com/file",
            "https://release-assets.githubusercontent.com.evil.example/file",
            "https://release-assets.githubusercontent.com@evil.example/file",
            "https://user@release-assets.githubusercontent.com/file",
            "https://release-assets.githubusercontent.com:8443/file",
            "https://github.com/another-repo/file",
        }) {
            assertFalse(target, GitHubUpdates.isTrustedRedirect(initial, URI.create(target)));
        }
    }
}
