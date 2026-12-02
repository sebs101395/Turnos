package co.misturnos.app;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Puente para que la app web pida redibujar el widget después de guardar cambios. */
@CapacitorPlugin(name = "TurnosWidget")
public class WidgetPlugin extends Plugin {

    @PluginMethod
    public void refresh(PluginCall call) {
        NextShiftWidget.updateAll(getContext());
        call.resolve();
    }
}
