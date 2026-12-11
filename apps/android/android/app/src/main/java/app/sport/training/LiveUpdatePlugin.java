package app.sport.training;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Live updates of the interface. The server lists the files of its web UI with SHA-256 hashes (/app/web.json);
 * we build the new version in files/live/<version>/ (copying unchanged files from the running copy or the APK,
 * downloading the rest), and Capacitor serves it from there on the next start, or right away on "Reload".
 * The first start of a new version is a trial: the page calls confirm() once it has drawn itself. If it never
 * does (two starts) or it calls rollback(), the version is marked bad and the last working copy comes back.
 * A new APK always starts from its own bundled copy again.
 */
@CapacitorPlugin(name = "LiveUpdate")
public class LiveUpdatePlugin extends Plugin {

    /** Native features the web UI may rely on. Bump with NATIVE_API in server/lib/webmanifest.js. */
    public static final int NATIVE_API = 1;

    private static final String PREFS = "sport_live";
    private static final String CAP_PREFS = "CapWebViewSettings"; // Capacitor's own: which folder to serve
    private static final String CAP_PATH = "serverBasePath";
    private static final AtomicBoolean busy = new AtomicBoolean(false);

    // ---- start-up: runs in MainActivity before Capacitor reads which folder to serve ----

    static void beforeStart(Context ctx) {
        SharedPreferences p = prefs(ctx);
        SharedPreferences.Editor e = p.edit();
        String binary = bundledVersion(ctx) + "/" + versionCode(ctx);
        if (!binary.equals(p.getString("binary", null))) {
            // a new APK: its own copy is the newest we know; forget older downloads
            e.clear().putString("binary", binary).putString("loaded", "").commit();
            deleteTree(root(ctx));
            serve(ctx, null);
            return;
        }
        String target;
        String trying = p.getString("trying", null);
        if (trying != null) {
            int tries = p.getInt("tries", 0);
            if (tries >= 2 || !dir(ctx, trying).isDirectory()) {
                markBad(p, e, trying);
                e.remove("trying").remove("tries");
                target = p.getString("current", null);
            } else {
                e.putInt("tries", tries + 1);
                target = trying;
            }
        } else {
            String pending = p.getString("pending", null);
            if (pending != null && !isBad(p, pending) && dir(ctx, pending).isDirectory()) {
                e.putString("trying", pending).putInt("tries", 1).remove("pending");
                target = pending;
            } else {
                target = p.getString("current", null);
            }
        }
        if (target != null && !dir(ctx, target).isDirectory()) target = null;
        e.putString("loaded", target == null ? "" : target).commit();
        serve(ctx, target);
    }

    // ---- called from the page ----

    @PluginMethod
    public void status(PluginCall call) {
        SharedPreferences p = prefs(getContext());
        JSObject r = new JSObject();
        r.put("native", NATIVE_API);
        r.put("bundled", bundledVersion(getContext()));
        r.put("version", running(getContext()));
        r.put("live", !p.getString("loaded", "").isEmpty());
        r.put("pending", p.getString("pending", null));
        r.put("trying", p.getString("trying", null));
        call.resolve(r);
    }

    /** Look for a newer interface on the server and download it. Resolves { state, version }. */
    @PluginMethod
    public void check(PluginCall call) {
        String server = call.getString("server", "");
        if (server == null || !server.matches("https?://.+")) {
            call.reject("No server");
            return;
        }
        if (!busy.compareAndSet(false, true)) {
            call.resolve(result("busy", null));
            return;
        }
        new Thread(() -> {
            try {
                call.resolve(doCheck(server.replaceAll("/+$", "")));
            } catch (Exception ex) {
                call.reject(ex.getMessage() == null ? ex.toString() : ex.getMessage());
            } finally {
                busy.set(false);
            }
        }).start();
    }

    /** Switch to the downloaded version now (the page reloads). */
    @PluginMethod
    public void apply(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences p = prefs(ctx);
        String pending = p.getString("pending", null);
        if (pending == null || isBad(p, pending) || !dir(ctx, pending).isDirectory()) {
            call.resolve(result("none", null));
            return;
        }
        p.edit().putString("trying", pending).putInt("tries", 1).remove("pending").putString("loaded", pending).commit();
        serve(ctx, pending);
        call.resolve(result("applying", pending));
        getBridge().setServerBasePath(dir(ctx, pending).getAbsolutePath());
    }

    /** The page started fine: keep this version. Resolves { updated: version } after an update. */
    @PluginMethod
    public void confirm(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences p = prefs(ctx);
        String trying = p.getString("trying", null);
        JSObject r = new JSObject();
        if (trying != null && trying.equals(p.getString("loaded", ""))) {
            p.edit().putString("current", trying).remove("trying").remove("tries").commit();
            r.put("updated", trying);
        }
        cleanup(ctx);
        call.resolve(r);
    }

    /** The page could not start: drop a version on trial and go back to the last working one. */
    @PluginMethod
    public void rollback(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences p = prefs(ctx);
        String trying = p.getString("trying", null);
        JSObject r = new JSObject();
        if (trying == null || !trying.equals(p.getString("loaded", ""))) {
            r.put("rolledBack", false);
            call.resolve(r);
            return;
        }
        SharedPreferences.Editor e = p.edit();
        markBad(p, e, trying);
        String current = p.getString("current", null);
        if (current != null && !dir(ctx, current).isDirectory()) current = null;
        e.remove("trying").remove("tries").putString("loaded", current == null ? "" : current).commit();
        serve(ctx, current);
        r.put("rolledBack", true);
        call.resolve(r);
        if (current != null) getBridge().setServerBasePath(dir(ctx, current).getAbsolutePath());
        else getBridge().setServerAssetPath("public");
    }

    // ---- download ----

    private JSObject doCheck(String server) throws Exception {
        Context ctx = getContext();
        SharedPreferences p = prefs(ctx);
        JSONObject m = new JSONObject(new String(fetch(server + "/app/web.json"), StandardCharsets.UTF_8));
        String version = m.optString("version", "");
        if (!version.matches("[0-9]+(\\.[0-9]+)*")) return result("unsupported", version); // development server
        if (m.optInt("native", 1) > NATIVE_API) return result("needs-app", version);
        if (!isNewer(version, running(ctx))) return result("latest", version);
        if (isBad(p, version)) return result("failed", version);
        if (version.equals(p.getString("pending", null)) && dir(ctx, version).isDirectory()) return result("ready", version);

        File tmp = new File(root(ctx), version + ".part");
        deleteTree(tmp);
        String loaded = p.getString("loaded", "");
        File from = loaded.isEmpty() ? null : dir(ctx, loaded);
        JSONArray files = m.getJSONArray("files");
        int downloaded = 0;
        for (int i = 0; i < files.length(); i++) {
            JSONObject f = files.getJSONObject(i);
            String path = f.getString("p"), hash = f.getString("h");
            if (path.startsWith("/") || Arrays.asList(path.split("/")).contains("..")) throw new IOException("Bad path " + path);
            File out = new File(tmp, path);
            File parent = out.getParentFile();
            if (parent != null && !parent.isDirectory() && !parent.mkdirs()) throw new IOException("Cannot write " + path);
            if (from != null && copyIfSame(open(new File(from, path)), out, hash)) continue;
            if (copyIfSame(openAsset(ctx, "public/" + path), out, hash)) continue;
            if (!copyIfSame(new java.io.ByteArrayInputStream(fetch(server + "/" + Uri.encode(path, "/"))), out, hash)) {
                throw new IOException("Download of " + path + " did not match");
            }
            downloaded++;
        }
        if (!new File(tmp, "index.html").isFile()) throw new IOException("No index.html");
        File target = dir(ctx, version);
        deleteTree(target);
        if (!tmp.renameTo(target)) throw new IOException("Cannot store version " + version);
        p.edit().putString("pending", version).commit();
        cleanup(ctx);
        JSObject r = result("ready", version);
        r.put("downloaded", downloaded);
        return r;
    }

    private static byte[] fetch(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setRequestProperty("Cache-Control", "no-cache");
        try {
            if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode() + " for " + url);
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                return out.toByteArray();
            }
        } finally {
            c.disconnect();
        }
    }

    /** Copies in to out if its SHA-256 is hash; otherwise leaves no file. A missing source counts as different. */
    private static boolean copyIfSame(InputStream in, File out, String hash) {
        if (in == null) return false;
        try (InputStream src = in; OutputStream dst = new FileOutputStream(out)) {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[16384];
            int n;
            while ((n = src.read(buf)) > 0) {
                md.update(buf, 0, n);
                dst.write(buf, 0, n);
            }
            StringBuilder sb = new StringBuilder();
            for (byte b : md.digest()) sb.append(String.format("%02x", b));
            if (sb.toString().equals(hash)) return true;
        } catch (Exception ignored) {
            // fall through: not usable
        }
        //noinspection ResultOfMethodCallIgnored
        out.delete();
        return false;
    }

    private static InputStream open(File f) {
        try {
            return f.isFile() ? new FileInputStream(f) : null;
        } catch (IOException e) {
            return null;
        }
    }

    private static InputStream openAsset(Context ctx, String path) {
        try {
            return ctx.getAssets().open(path);
        } catch (IOException e) {
            return null;
        }
    }

    // ---- helpers ----

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static File root(Context ctx) {
        return new File(ctx.getFilesDir(), "live");
    }

    private static File dir(Context ctx, String version) {
        return new File(root(ctx), version);
    }

    /** Tell Capacitor which folder to serve at the next start (empty: the copy inside the APK). */
    private static void serve(Context ctx, String version) {
        ctx.getSharedPreferences(CAP_PREFS, Context.MODE_PRIVATE).edit()
            .putString(CAP_PATH, version == null ? "" : dir(ctx, version).getAbsolutePath()).commit();
    }

    private static String running(Context ctx) {
        String loaded = prefs(ctx).getString("loaded", "");
        return loaded.isEmpty() ? bundledVersion(ctx) : loaded;
    }

    private static Set<String> bad(SharedPreferences p) {
        return new HashSet<>(Arrays.asList(p.getString("bad", "").split(",")));
    }

    private static boolean isBad(SharedPreferences p, String version) {
        return bad(p).contains(version);
    }

    private static void markBad(SharedPreferences p, SharedPreferences.Editor e, String version) {
        Set<String> b = bad(p);
        b.remove("");
        b.add(version);
        e.putString("bad", String.join(",", b));
    }

    private static void cleanup(Context ctx) {
        SharedPreferences p = prefs(ctx);
        Set<String> keep = new HashSet<>(Arrays.asList(p.getString("current", ""), p.getString("pending", ""), p.getString("trying", ""), p.getString("loaded", "")));
        File[] all = root(ctx).listFiles();
        if (all == null) return;
        for (File f : all) {
            if (!keep.contains(f.getName()) && !(busy.get() && f.getName().endsWith(".part"))) deleteTree(f);
        }
    }

    private static void deleteTree(File f) {
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteTree(k);
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    private static PackageInfo info(Context ctx) {
        try {
            return ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
        } catch (Exception e) {
            return null;
        }
    }

    private static String bundledVersion(Context ctx) {
        PackageInfo i = info(ctx);
        return i == null || i.versionName == null ? "0" : i.versionName;
    }

    @SuppressWarnings("deprecation")
    private static long versionCode(Context ctx) {
        PackageInfo i = info(ctx);
        if (i == null) return 0;
        return android.os.Build.VERSION.SDK_INT >= 28 ? i.getLongVersionCode() : i.versionCode;
    }

    static boolean isNewer(String a, String b) {
        String[] x = a.split("\\."), y = b.split("\\.");
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            long xa = i < x.length ? num(x[i]) : 0, yb = i < y.length ? num(y[i]) : 0;
            if (xa != yb) return xa > yb;
        }
        return false;
    }

    private static long num(String s) {
        try {
            return Long.parseLong(s.replaceAll("[^0-9].*$", ""));
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    private static JSObject result(String state, String version) {
        JSObject r = new JSObject();
        r.put("state", state);
        if (version != null) r.put("version", version);
        return r;
    }
}
