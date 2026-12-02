package co.misturnos.app;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(WidgetPlugin.class); // widget "Próximo turno" (debe ir antes de super.onCreate)
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
