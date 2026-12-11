package app.sport.training;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(InstallerPlugin.class); // one-tap app updates from your server
        registerPlugin(SharePlugin.class);     // share cards and flyovers to WhatsApp, Element, ...
        registerPlugin(HapticsPlugin.class);   // the satisfying buzz when an activity is saved
        registerPlugin(WidgetPlugin.class);    // home-screen widgets: streak, week, next session
        registerPlugin(LiveUpdatePlugin.class); // interface updates from your server without a new APK
        LiveUpdatePlugin.beforeStart(this);     // pick the interface version before Capacitor loads it
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
