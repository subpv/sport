package app.sport.training;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** The web app keeps the home-screen widgets up to date through this. */
@CapacitorPlugin(name = "Widgets")
public class WidgetPlugin extends Plugin {

    /** server, token and data (the JSON of GET /api/widget). */
    @PluginMethod
    public void save(PluginCall call) {
        JSObject data = call.getObject("data");
        Widgets.save(getContext(), call.getString("server", ""), call.getString("token", ""), data == null ? null : data.toString());
        Widgets.renderAll(getContext());
        call.resolve();
    }

    @PluginMethod
    public void clear(PluginCall call) {
        Widgets.clear(getContext());
        Widgets.renderAll(getContext());
        call.resolve();
    }

    /** placed: is a widget on the home screen; canPin: can the app offer to add one. */
    @PluginMethod
    public void status(PluginCall call) {
        JSObject r = new JSObject();
        r.put("placed", Widgets.anyPlaced(getContext()));
        r.put("canPin", Build.VERSION.SDK_INT >= 26 && AppWidgetManager.getInstance(getContext()).isRequestPinAppWidgetSupported());
        call.resolve(r);
    }

    /** kind: streak | week. Asks the launcher to put that widget on the home screen. */
    @PluginMethod
    public void pin(PluginCall call) {
        AppWidgetManager m = AppWidgetManager.getInstance(getContext());
        if (Build.VERSION.SDK_INT < 26 || !m.isRequestPinAppWidgetSupported()) { call.reject("Not supported by this launcher"); return; }
        Class<?> kind = "week".equals(call.getString("kind", "streak")) ? WeekWidget.class : StreakWidget.class;
        boolean ok = m.requestPinAppWidget(new ComponentName(getContext(), kind), null, null);
        JSObject r = new JSObject();
        r.put("ok", ok);
        call.resolve(r);
    }
}
