package lv.gaso.documentai.prototype;

import android.content.Intent;
import android.os.Bundle;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private boolean restoringUpdate;
    private final ActivityResultLauncher<Intent> updatePermission = registerForActivityResult(
        new ActivityResultContracts.StartActivityForResult(), result -> updater().updatePermissionReturned());
    private final ActivityResultLauncher<Intent> updateInstaller = registerForActivityResult(
        new ActivityResultContracts.StartActivityForResult(), result -> updater().updateInstallerReturned(result.getResultCode()));

    @Override
    public void onCreate(Bundle savedInstanceState) {
        restoringUpdate = savedInstanceState != null;
        PdfDiagnostics.nativeEvent(this, "activity.create restored=" + restoringUpdate);
        registerPlugin(PdfFilesPlugin.class);
        registerPlugin(SecureSessionPlugin.class);
        registerPlugin(AndroidUpdaterPlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    public void onResume() {
        super.onResume();
        PdfDiagnostics.nativeEvent(this, "activity.resume");
    }

    @Override
    public void onStop() {
        PdfDiagnostics.nativeEvent(this, "activity.stop");
        super.onStop();
    }

    @Override
    public void onDestroy() {
        PdfDiagnostics.nativeEvent(this, "activity.destroy finishing=" + isFinishing());
        super.onDestroy();
    }

    boolean isRestoringUpdate() {
        return restoringUpdate;
    }

    void requestUpdatePermission(Intent intent) {
        updatePermission.launch(intent);
    }

    void openUpdateInstaller(Intent intent) {
        updateInstaller.launch(intent);
    }

    private AndroidUpdaterPlugin updater() {
        return (AndroidUpdaterPlugin) bridge.getPlugin("AndroidUpdater").getInstance();
    }
}
