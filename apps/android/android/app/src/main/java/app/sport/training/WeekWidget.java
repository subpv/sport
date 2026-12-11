package app.sport.training;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;

/** Home-screen widget: streak, this week and the next session (4×2). Drawing lives in {@link Widgets}. */
public class WeekWidget extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        Widgets.renderAll(context); // the last data right away
        final Context app = context.getApplicationContext();
        final PendingResult result = goAsync();
        new Thread(() -> {
            try {
                if (Widgets.refresh(app)) Widgets.renderAll(app);
            } finally {
                result.finish();
            }
        }).start();
    }
}
