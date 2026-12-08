package lv.gaso.documentai.prototype;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.util.Log;
import com.getcapacitor.PluginCall;
import java.util.Arrays;
import org.json.JSONObject;

final class PdfDiagnostics {
    private static final String TAG = "GasoPdfDiag";
    private static final String[] EVENTS = {
        "web.visibility", "web.account.locked", "web.restoredResult",
        "delivery.dispatch", "delivery.result", "delivery.failed",
        "scan.prepared", "scan.delivery.return", "scan.disposed", "scan.verify.live",
        "scan.verify.disk", "scan.verify.changed", "scan.record.failed",
        "saved.prepared", "saved.verify.disk", "saved.recordSave", "saved.disposed",
        "actions.delivery.return", "actions.record.failed",
        "record.start", "record.finish", "record.failed",
        "idb.revision", "idb.committed", "idb.readback", "idb.readback.failed",
        "workflow.signature", "list.ready", "list.failed", "list.pdfFilter",
        "sync.publish", "sync.ack", "sync.failed", "sync.restore.conflict", "sync.restore.applied"
    };
    private static final String[] FIELDS = {
        "expected", "actual", "count", "before", "after", "matched", "total",
        "active", "present", "ready", "saved", "cancelled", "disposed", "collection",
        "sameSession", "dirty", "sameSignature", "samePages", "sameValues", "sameFields",
        "sameConfirmation", "conflict", "quota", "aborted", "online", "search", "deleted"
    };

    private PdfDiagnostics() {}

    static boolean enabled(Context context) {
        return context.getPackageName().endsWith(".pdfdiag")
            && (context.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
    }

    static void nativeEvent(Context context, String message) {
        if (enabled(context)) Log.i(TAG, message);
    }

    static void webEvent(Context context, PluginCall call) {
        if (!enabled(context)) return;
        String event = call.getString("event", "");
        if (!Arrays.asList(EVENTS).contains(event)) return;
        JSONObject fields = call.getObject("fields");
        StringBuilder message = new StringBuilder(event);
        if (fields != null) {
            for (String key : FIELDS) {
                Object value = fields.opt(key);
                if (value instanceof Boolean || value instanceof Integer) {
                    message.append(' ').append(key).append('=').append(value);
                }
            }
        }
        Log.i(TAG, message.toString());
    }
}
