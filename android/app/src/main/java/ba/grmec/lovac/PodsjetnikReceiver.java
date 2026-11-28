package ba.grmec.lovac;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Podsjetnici za lov: alarmi koje sistem čuva i kad je aplikacija ugašena. JS šalje cijeli spisak
 * ([{ id, kada, naslov, tekst }], kada = ms od 1970.); svako novo slanje zamjenjuje prethodni spisak.
 * Alarmi se gube pri restartu telefona, pa se spisak pamti i ponovo zakazuje (BootReceiver).
 */
public class PodsjetnikReceiver extends BroadcastReceiver {
    static final String ACTION = "ba.grmec.lovac.PODSJETNIK";
    static final String CHANNEL = "podsjetnici";
    private static final String PREFS = "podsjetnici";
    private static final String KEY = "spisak";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (!ACTION.equals(intent.getAction())) return;
        prikazi(context, intent.getIntExtra("id", 1), intent.getStringExtra("naslov"), intent.getStringExtra("tekst"));
    }

    private static void prikazi(Context context, int id, String naslov, String tekst) {
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Podsjetnici za lov", NotificationManager.IMPORTANCE_HIGH);
            context.getSystemService(NotificationManager.class).createNotificationChannel(ch);
        }
        Intent open = new Intent(context, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(context, 3, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder b = new NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_trag)
                .setContentTitle(naslov == null ? "Lov" : naslov)
                .setContentText(tekst == null ? "" : tekst)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(tekst == null ? "" : tekst))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .setAutoCancel(true)
                .setContentIntent(pi);
        NotificationManagerCompat.from(context).notify(id, b.build());
    }

    private static PendingIntent alarmIntent(Context context, int id, String naslov, String tekst, int flags) {
        Intent i = new Intent(context, PodsjetnikReceiver.class).setAction(ACTION).putExtra("id", id);
        if (naslov != null) i.putExtra("naslov", naslov).putExtra("tekst", tekst);
        return PendingIntent.getBroadcast(context, id, i, flags | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Zamjenjuje sve zakazane podsjetnike novim spiskom (prazan spisak ih sve ukida). */
    static void zakazi(Context context, String json, boolean spremi) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        SharedPreferences sp = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        try {
            JSONArray stari = new JSONArray(sp.getString(KEY, "[]"));
            for (int k = 0; k < stari.length(); k++) {
                PendingIntent pi = alarmIntent(context, stari.getJSONObject(k).getInt("id"), null, null, PendingIntent.FLAG_NO_CREATE);
                if (pi != null) { am.cancel(pi); pi.cancel(); }
            }
        } catch (Exception e) {
            android.util.Log.w("Lovac", "Stari podsjetnici se ne mogu ukinuti", e);
        }
        long sada = System.currentTimeMillis();
        JSONArray vazeci = new JSONArray();
        try {
            JSONArray novi = new JSONArray(json == null ? "[]" : json);
            for (int k = 0; k < novi.length() && k < 60; k++) {
                JSONObject o = novi.getJSONObject(k);
                long kada = o.getLong("kada");
                if (kada <= sada + 1000) continue;
                int id = o.getInt("id");
                PendingIntent pi = alarmIntent(context, id, o.optString("naslov"), o.optString("tekst"), PendingIntent.FLAG_UPDATE_CURRENT);
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, kada, pi);
                vazeci.put(o);
            }
        } catch (Exception e) {
            android.util.Log.w("Lovac", "Podsjetnici nisu zakazani", e);
        }
        if (spremi) sp.edit().putString(KEY, vazeci.toString()).apply();
    }

    static void zakaziSpremljene(Context context) {
        SharedPreferences sp = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        zakazi(context, sp.getString(KEY, "[]"), true);
    }
}
