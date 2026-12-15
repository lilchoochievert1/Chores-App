package com.homechores.widget;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

/** Invisible hop for taps in the list: a circle checks off in place, the rest of the row opens the app. */
public class TapActivity extends Activity {
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        Intent in = getIntent();
        if (in.getStringExtra("action") != null) {
            sendBroadcast(new Intent(this, TodayWidget.class).setAction(TodayWidget.TOGGLE).putExtras(in));
        } else if (in.getStringExtra("id") != null) {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(TodayWidget.APP.replace("#today", "#task=" + Uri.encode(in.getStringExtra("id")))))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        }
        finish();
    }
}
