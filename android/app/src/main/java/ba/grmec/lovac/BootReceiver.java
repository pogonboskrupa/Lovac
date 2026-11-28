package ba.grmec.lovac;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Poslije restarta telefona ponovo zakazuje podsjetnike za lov (sistem briše alarme pri gašenju). */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())) PodsjetnikReceiver.zakaziSpremljene(context);
    }
}
