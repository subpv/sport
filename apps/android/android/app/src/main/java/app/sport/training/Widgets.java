package app.sport.training;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.widget.RemoteViews;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Shared code of the home-screen widgets. The app hands over the server, the login token and
 * the latest widget data (GET /api/widget) whenever it opens or saves an activity; the widgets
 * show that right away and refresh it from the server on their own every half hour.
 */
final class Widgets {
    private static final String PREFS = "sport_widget";
    private static final int[] DOTS = { R.id.d0, R.id.d1, R.id.d2, R.id.d3, R.id.d4, R.id.d5, R.id.d6 };
    private static final int[] LETTERS = { R.id.l0, R.id.l1, R.id.l2, R.id.l3, R.id.l4, R.id.l5, R.id.l6 };
    private static final int TEXT = 0xffeef1f5, MUTED = 0xff8d96a7, LIT_MUTED = 0xffffe2cc;

    private Widgets() {}

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static void save(Context c, String server, String token, String data) {
        SharedPreferences.Editor e = prefs(c).edit();
        if (server != null && !server.isEmpty()) e.putString("server", server.replaceAll("/+$", ""));
        if (token != null && !token.isEmpty()) e.putString("token", token);
        if (data != null) e.putString("data", data);
        e.putBoolean("logged_out", false);
        e.apply();
    }

    /** Logged out: forget the token and the data. */
    static void clear(Context c) {
        prefs(c).edit().clear().putBoolean("logged_out", true).apply();
    }

    private static JSONObject cached(Context c) {
        String s = prefs(c).getString("data", null);
        if (s == null) return null;
        try { return new JSONObject(s); } catch (Exception e) { return null; }
    }

    /** Loads fresh data from the server (call off the main thread). Returns false when it couldn't. */
    static boolean refresh(Context c) {
        SharedPreferences p = prefs(c);
        String server = p.getString("server", null), token = p.getString("token", null);
        if (server == null || token == null) return false;
        HttpURLConnection con = null;
        try {
            int tz = TimeZone.getDefault().getOffset(System.currentTimeMillis()) / 60000;
            con = (HttpURLConnection) new URL(server + "/api/widget?tz=" + tz).openConnection();
            con.setConnectTimeout(6000);
            con.setReadTimeout(6000);
            con.setRequestProperty("Authorization", "Bearer " + token);
            int code = con.getResponseCode();
            if (code == 401) { clear(c); return false; }
            if (code != 200) return false;
            InputStream in = con.getInputStream();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            String body = out.toString(StandardCharsets.UTF_8.name());
            new JSONObject(body); // only keep what parses
            p.edit().putString("data", body).apply();
            return true;
        } catch (Exception e) {
            return false; // offline: keep showing the last data
        } finally {
            if (con != null) con.disconnect();
        }
    }

    /** Redraws every placed widget of both kinds. */
    static void renderAll(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        int[] small = m.getAppWidgetIds(new ComponentName(c, StreakWidget.class));
        int[] wide = m.getAppWidgetIds(new ComponentName(c, WeekWidget.class));
        if (small.length > 0) m.updateAppWidget(small, views(c, R.layout.widget_streak));
        if (wide.length > 0) m.updateAppWidget(wide, views(c, R.layout.widget_week));
    }

    /** True if at least one widget is on the home screen. */
    static boolean anyPlaced(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        return m.getAppWidgetIds(new ComponentName(c, StreakWidget.class)).length > 0
            || m.getAppWidgetIds(new ComponentName(c, WeekWidget.class)).length > 0;
    }

    /** A tap opens the app on a page, e.g. "#/record". */
    private static PendingIntent open(Context c, String hash, int request) {
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("app.sport.training://open?to=" + Uri.encode(hash)), c, MainActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, request, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static RemoteViews views(Context c, int layout) {
        RemoteViews v = new RemoteViews(c.getPackageName(), layout);
        boolean wide = layout == R.layout.widget_week;
        v.setOnClickPendingIntent(R.id.root, open(c, "#/", 1));
        JSONObject d = cached(c);
        if (d == null) {
            v.setTextViewText(R.id.status, c.getString(prefs(c).getBoolean("logged_out", false) ? R.string.widget_logged_out : R.string.widget_open_app));
            return v;
        }
        JSONObject t = d.optJSONObject("text");
        if (t == null) t = new JSONObject();
        boolean lit = d.optBoolean("active", false);

        v.setInt(R.id.root, "setBackgroundResource", lit ? R.drawable.widget_bg_lit : R.drawable.widget_bg);
        v.setImageViewResource(R.id.flame, lit ? R.drawable.widget_flame_white : R.drawable.widget_flame);
        int muted = lit ? LIT_MUTED : MUTED;
        v.setTextViewText(R.id.title, t.optString("title", c.getString(R.string.widget_streak_title)));
        v.setTextColor(R.id.title, muted);
        v.setTextViewText(R.id.streak, t.optString("streak", "0"));
        v.setTextViewText(R.id.unit, t.optString("unit", ""));
        v.setTextViewText(R.id.status, t.optString("status", ""));
        v.setTextColor(R.id.status, lit ? TEXT : MUTED);

        JSONArray days = d.optJSONArray("week_days");
        JSONArray letters = d.optJSONArray("day_letters");
        int today = d.optInt("today_idx", -1);
        for (int i = 0; i < 7; i++) {
            boolean on = days != null && days.optBoolean(i, false);
            int dot = on ? (lit ? R.drawable.widget_dot_on_lit : R.drawable.widget_dot_on) : i == today ? R.drawable.widget_dot_today : R.drawable.widget_dot_off;
            v.setImageViewResource(DOTS[i], dot);
            if (letters != null) v.setTextViewText(LETTERS[i], letters.optString(i, ""));
            v.setTextColor(LETTERS[i], i == today ? (lit ? 0xffffffff : TEXT) : muted);
        }

        if (wide) {
            v.setTextViewText(R.id.week_label, t.optString("this_week", c.getString(R.string.widget_this_week)));
            v.setTextColor(R.id.week_label, muted);
            v.setTextViewText(R.id.totals, t.optString("totals", "–"));
            v.setTextViewText(R.id.week, t.optString("week", ""));
            v.setTextColor(R.id.week, muted);
            v.setTextViewText(R.id.next_label, t.optString("next_label", c.getString(R.string.widget_next)));
            v.setTextColor(R.id.next_label, muted);
            v.setTextViewText(R.id.next, t.optString("next", ""));
            v.setOnClickPendingIntent(R.id.next_box, open(c, d.optString("next_url", "#/record"), 2));
        }
        return v;
    }
}
