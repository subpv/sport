package app.sport.training;

import android.content.Context;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Rich vibration for the "activity saved" moment: waveforms with real amplitude control and
 * the phone's own crisp click/tick effects, instead of the flat buzz navigator.vibrate gives.
 */
@CapacitorPlugin(name = "Haptics")
public class HapticsPlugin extends Plugin {

    private Vibrator vibrator() {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= 31) {
            VibratorManager vm = (VibratorManager) ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
            return vm == null ? null : vm.getDefaultVibrator();
        }
        return (Vibrator) ctx.getSystemService(Context.VIBRATOR_SERVICE);
    }

    /** effect: tick | click | heavy | double */
    @PluginMethod
    public void effect(PluginCall call) {
        Vibrator v = vibrator();
        if (v == null || !v.hasVibrator()) { call.resolve(); return; }
        String name = call.getString("name", "click");
        if (Build.VERSION.SDK_INT >= 29) {
            int id;
            switch (name) {
                case "tick": id = VibrationEffect.EFFECT_TICK; break;
                case "heavy": id = VibrationEffect.EFFECT_HEAVY_CLICK; break;
                case "double": id = VibrationEffect.EFFECT_DOUBLE_CLICK; break;
                default: id = VibrationEffect.EFFECT_CLICK;
            }
            v.vibrate(VibrationEffect.createPredefined(id));
        } else if (Build.VERSION.SDK_INT >= 26) {
            v.vibrate(VibrationEffect.createOneShot("tick".equals(name) ? 8 : 20, VibrationEffect.DEFAULT_AMPLITUDE));
        } else {
            v.vibrate("tick".equals(name) ? 8 : 20);
        }
        call.resolve();
    }

    /** waveform: timings (ms) and amplitudes (0-255) of equal length. */
    @PluginMethod
    public void waveform(PluginCall call) {
        Vibrator v = vibrator();
        if (v == null || !v.hasVibrator()) { call.resolve(); return; }
        try {
            JSArray t = call.getArray("timings");
            JSArray a = call.getArray("amplitudes");
            long[] timings = new long[t.length()];
            int[] amps = new int[t.length()];
            for (int i = 0; i < timings.length; i++) {
                timings[i] = t.getLong(i);
                amps[i] = Math.max(0, Math.min(255, a != null && i < a.length() ? a.getInt(i) : 255));
            }
            if (Build.VERSION.SDK_INT >= 26) {
                boolean amp = v.hasAmplitudeControl();
                if (!amp) for (int i = 0; i < amps.length; i++) amps[i] = amps[i] > 0 ? 255 : 0;
                v.vibrate(VibrationEffect.createWaveform(timings, amps, -1));
            } else {
                v.vibrate(timings, -1);
            }
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }
}
