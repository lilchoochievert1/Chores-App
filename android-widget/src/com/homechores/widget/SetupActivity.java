package com.homechores.widget;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Receives the key from the web app's Connect button, then offers to add the widget. */
public class SetupActivity extends Activity {
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        Uri data = getIntent().getData();
        String key = data == null ? null : data.getQueryParameter("key");
        if (key != null && key.length() > 20) TodayWidget.prefs(this).edit().putString("key", key).remove("json").remove("server_json").apply();
        boolean connected = !TodayWidget.prefs(this).getString("key", "").isEmpty();

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        int pad = (int) (28 * getResources().getDisplayMetrics().density);
        box.setPadding(pad, pad, pad, pad);

        TextView t = new TextView(this);
        t.setTextSize(18);
        t.setGravity(Gravity.CENTER);
        t.setText(connected ? "Connected. Add the “Chores widget” to your home screen."
            : "Open Home chores, go to Settings, and tap Connect under Home screen widget.");
        box.addView(t);

        if (connected) {
            AppWidgetManager m = getSystemService(AppWidgetManager.class);
            if (m.isRequestPinAppWidgetSupported()) {
                Button add = new Button(this);
                add.setText("Add widget to home screen");
                add.setOnClickListener(x -> m.requestPinAppWidget(new ComponentName(this, TodayWidget.class), null, null));
                box.addView(add);
            }
            sendBroadcast(new Intent(this, TodayWidget.class).setAction(TodayWidget.REFRESH));
        }
        setContentView(box);
    }
}
