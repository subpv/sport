package app.sport.training;

import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;

/**
 * Shares an image or video (share card, flyover) to WhatsApp, Element, Signal ... via Android's share sheet.
 * The page sends the file in base64 chunks (a flyover video can be tens of MB), then calls share().
 */
@CapacitorPlugin(name = "Share")
public class SharePlugin extends Plugin {

    private File fileFor(String name) {
        File dir = new File(getContext().getCacheDir(), "share");
        dir.mkdirs();
        return new File(dir, name.replaceAll("[^A-Za-z0-9._-]", "_"));
    }

    /** Starts a new file (first=true) or appends a base64 chunk to it. */
    @PluginMethod
    public void write(PluginCall call) {
        String name = call.getString("name"), data = call.getString("data");
        if (name == null || data == null) { call.reject("name and data needed"); return; }
        boolean first = Boolean.TRUE.equals(call.getBoolean("first", false));
        try (FileOutputStream out = new FileOutputStream(fileFor(name), !first)) {
            out.write(Base64.decode(data, Base64.DEFAULT));
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not write file: " + e.getMessage());
        }
    }

    @PluginMethod
    public void share(PluginCall call) {
        String name = call.getString("name"), mime = call.getString("mime", "image/png"), text = call.getString("text");
        File f = fileFor(name == null ? "" : name);
        if (!f.exists()) { call.reject("nothing to share"); return; }
        Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType(mime);
        send.putExtra(Intent.EXTRA_STREAM, uri);
        if (text != null) send.putExtra(Intent.EXTRA_TEXT, text);
        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        Intent chooser = Intent.createChooser(send, call.getString("title", "Share"));
        chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        getContext().startActivity(chooser);
        call.resolve(new JSObject());
    }
}
