package app.sport.training;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(InstallerPlugin.class); // one-tap app updates from your server
        registerPlugin(SharePlugin.class);     // share cards and flyovers to WhatsApp, Element, ...
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
