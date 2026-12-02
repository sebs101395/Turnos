package co.misturnos.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.os.Build;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * Widget "Próximo turno": muestra el turno en curso o el siguiente, y el que viene después.
 * Lee los datos que la app guarda en SharedPreferences (plugin Preferences, grupo "CapacitorStorage").
 * Se actualiza cuando la app guarda cambios (WidgetPlugin), cada 30 min y al empezar/terminar cada turno.
 */
public class NextShiftWidget extends AppWidgetProvider {

    static final String STORE = "CapacitorStorage";
    static final String KEY = "mis-turnos-v1";
    private static final String[] DAYS = {"lun", "mar", "mié", "jue", "vie", "sáb", "dom"};
    private static final String[] MONTHS = {"ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"};

    /** Un turno ya convertido a fechas y horas absolutas. */
    static class Shift {
        LocalDateTime start, end;
        String name, abbr, startTxt, endTxt;
        int color;
    }

    @Override
    public void onUpdate(Context ctx, AppWidgetManager mgr, int[] ids) {
        render(ctx, mgr, ids);
    }

    @Override
    public void onReceive(Context ctx, Intent intent) {
        super.onReceive(ctx, intent);
        String a = intent.getAction();
        if (Intent.ACTION_TIME_CHANGED.equals(a) || Intent.ACTION_TIMEZONE_CHANGED.equals(a) || Intent.ACTION_DATE_CHANGED.equals(a)) {
            updateAll(ctx);
        }
    }

    /** Vuelve a dibujar todos los widgets colocados. */
    public static void updateAll(Context ctx) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, NextShiftWidget.class));
        if (ids.length > 0) render(ctx, mgr, ids);
    }

    static List<Shift> loadShifts(Context ctx) {
        List<Shift> out = new ArrayList<>();
        SharedPreferences prefs = ctx.getSharedPreferences(STORE, Context.MODE_PRIVATE);
        String json = prefs.getString(KEY, null);
        if (json == null) return out;
        try {
            JSONObject data = new JSONObject(json);
            JSONArray types = data.optJSONArray("types");
            JSONArray shifts = data.optJSONArray("shifts");
            if (shifts == null) return out;
            for (int i = 0; i < shifts.length(); i++) {
                JSONObject s = shifts.getJSONObject(i);
                Shift sh = new Shift();
                LocalDate date = LocalDate.parse(s.getString("date"));
                LocalTime st = LocalTime.parse(s.getString("start"));
                LocalTime en = LocalTime.parse(s.getString("end"));
                sh.start = LocalDateTime.of(date, st);
                sh.end = LocalDateTime.of(en.isAfter(st) ? date : date.plusDays(1), en); // cruza la medianoche
                sh.startTxt = s.getString("start");
                sh.endTxt = s.getString("end");
                sh.name = "Personalizado";
                sh.abbr = "P";
                sh.color = Color.parseColor("#7A8691");
                String typeId = s.optString("typeId");
                if (types != null) {
                    for (int j = 0; j < types.length(); j++) {
                        JSONObject t = types.getJSONObject(j);
                        if (typeId.equals(t.optString("id"))) {
                            sh.name = t.optString("name", sh.name);
                            sh.abbr = t.optString("abbr", sh.abbr);
                            try { sh.color = Color.parseColor(t.optString("color")); } catch (Exception ignored) {}
                        }
                    }
                }
                out.add(sh);
            }
        } catch (Exception ignored) {
            // Datos dañados o vacíos: el widget muestra "sin turnos"
        }
        out.sort(Comparator.comparing(x -> x.start));
        return out;
    }

    static String dayLabel(LocalDate d, LocalDate today) {
        if (d.equals(today)) return "hoy";
        if (d.equals(today.plusDays(1))) return "mañana";
        return DAYS[d.getDayOfWeek().getValue() - 1] + " " + d.getDayOfMonth() + " " + MONTHS[d.getMonthValue() - 1];
    }

    static String inLabel(Duration d) {
        long min = Math.max(1, d.toMinutes());
        if (min < 60) return "en " + min + " min";
        long h = min / 60, m = min % 60;
        if (h < 24) return "en " + h + " h" + (m > 0 && h < 10 ? " " + m + " min" : "");
        long days = (h + 12) / 24;
        return "en " + days + (days == 1 ? " día" : " días");
    }

    static void render(Context ctx, AppWidgetManager mgr, int[] ids) {
        LocalDateTime now = LocalDateTime.now();
        LocalDate today = now.toLocalDate();
        List<Shift> shifts = loadShifts(ctx);

        Shift current = null, next = null, after = null;
        for (Shift s : shifts) {
            if (!s.start.isAfter(now) && s.end.isAfter(now)) { current = s; continue; }
            if (s.start.isAfter(now)) {
                if (next == null) next = s;
                else if (after == null) { after = s; break; }
            }
        }
        // Si está en turno: se muestra ese turno y "después" es el siguiente
        Shift main = current != null ? current : next;
        Shift then = current != null ? next : after;

        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_next_shift);
        Intent open = new Intent(ctx, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        v.setOnClickPendingIntent(R.id.widget_root, PendingIntent.getActivity(ctx, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));

        if (main == null) {
            v.setTextViewText(R.id.widget_label, "MIS TURNOS");
            v.setTextViewText(R.id.widget_title, "Sin turnos próximos");
            v.setTextViewText(R.id.widget_detail, "Toca para agregar turnos");
            v.setViewVisibility(R.id.widget_chip, View.GONE);
            v.setViewVisibility(R.id.widget_next, View.GONE);
        } else {
            v.setViewVisibility(R.id.widget_chip, View.VISIBLE);
            v.setTextViewText(R.id.widget_chip, main.abbr);
            setChipColor(v, main.color);
            String hours = main.startTxt + "–" + main.endTxt;
            if (main == current) {
                v.setTextViewText(R.id.widget_label, "EN TURNO AHORA");
                v.setTextViewText(R.id.widget_title, main.name);
                v.setTextViewText(R.id.widget_detail, hours + " · termina " + inLabel(Duration.between(now, main.end)));
            } else {
                v.setTextViewText(R.id.widget_label, "PRÓXIMO TURNO");
                v.setTextViewText(R.id.widget_title, main.name + " · " + dayLabel(main.start.toLocalDate(), today));
                v.setTextViewText(R.id.widget_detail, hours + " · " + inLabel(Duration.between(now, main.start)));
            }
            if (then != null) {
                v.setViewVisibility(R.id.widget_next, View.VISIBLE);
                LocalDate d = then.start.toLocalDate();
                String when = d.equals(today) ? "hoy" : DAYS[d.getDayOfWeek().getValue() - 1] + " " + d.getDayOfMonth();
                v.setTextViewText(R.id.widget_next, "Después: " + then.name + " · " + when + " · " + then.startTxt);
            } else {
                v.setViewVisibility(R.id.widget_next, View.GONE);
            }
        }
        for (int id : ids) mgr.updateAppWidget(id, v);
        scheduleNext(ctx, now, current, next);
    }

    private static void setChipColor(RemoteViews v, int color) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            v.setColorStateList(R.id.widget_chip, "setBackgroundTintList", ColorStateList.valueOf(color));
        } else {
            v.setInt(R.id.widget_chip, "setBackgroundColor", color);
        }
    }

    /** Programa la próxima actualización: al cambiar de turno, al cambiar el día o en 15 minutos (para "en X min"). */
    private static void scheduleNext(Context ctx, LocalDateTime now, Shift current, Shift next) {
        LocalDateTime when = now.toLocalDate().plusDays(1).atStartOfDay().plusMinutes(1);
        if (current != null && current.end.isBefore(when)) when = current.end.plusSeconds(30);
        if (next != null && next.start.isBefore(when)) when = next.start.plusSeconds(30);
        LocalDateTime soon = now.plusMinutes(15);
        if (soon.isBefore(when)) when = soon;
        long at = when.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli();

        Intent i = new Intent(ctx, NextShiftWidget.class).setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
        i.putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS,
            AppWidgetManager.getInstance(ctx).getAppWidgetIds(new ComponentName(ctx, NextShiftWidget.class)));
        PendingIntent pi = PendingIntent.getBroadcast(ctx, 7, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am != null) am.set(AlarmManager.RTC, at, pi); // inexacta: no despierta el teléfono, ahorra batería
    }

    @Override
    public void onDisabled(Context ctx) {
        // Se quitó el último widget: cancelar la actualización programada
        Intent i = new Intent(ctx, NextShiftWidget.class).setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
        PendingIntent pi = PendingIntent.getBroadcast(ctx, 7, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_NO_CREATE);
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (pi != null && am != null) am.cancel(pi);
    }
}
