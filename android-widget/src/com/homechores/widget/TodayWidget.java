package com.homechores.widget;

import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.view.View;
import android.widget.RemoteViews;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.Scanner;
import org.json.JSONArray;
import org.json.JSONObject;

public class TodayWidget extends AppWidgetProvider {
    static final String FEED = "https://us-central1-chorey-9000a.cloudfunctions.net/widget";
    static final String APP = "https://lilchoochievert1.github.io/Chores-App/#today";
    static final String REFRESH = "com.homechores.widget.REFRESH";

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("w", Context.MODE_PRIVATE); }

    @Override public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        String a = intent.getAction();
        if (AppWidgetManager.ACTION_APPWIDGET_UPDATE.equals(a) || REFRESH.equals(a)) {
            schedule(context);
            final PendingResult result = goAsync();
            new Thread(() -> { try { refresh(context); } finally { result.finish(); } }).start();
        }
    }

    /** Refresh about every 15 minutes (the shortest Android allows), including after a restart. */
    static void schedule(Context c) {
        JobScheduler js = c.getSystemService(JobScheduler.class);
        if (js.getPendingJob(1) != null) return;
        js.schedule(new JobInfo.Builder(1, new ComponentName(c, RefreshJob.class))
            .setPeriodic(15 * 60 * 1000L).setPersisted(true)
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).build());
    }

    /** Fetch the list and redraw. Keeps the last good list if the phone is offline. */
    static void refresh(Context c) {
        String key = prefs(c).getString("key", "");
        String note = "";
        if (!key.isEmpty()) {
            try {
                HttpURLConnection h = (HttpURLConnection) new URL(FEED).openConnection();
                h.setConnectTimeout(8000);
                h.setReadTimeout(8000);
                h.setRequestProperty("x-widget-key", key);
                int code = h.getResponseCode();
                if (code == 200) {
                    try (InputStream in = h.getInputStream(); Scanner s = new Scanner(in, "UTF-8").useDelimiter("\\A")) {
                        prefs(c).edit().putString("json", s.hasNext() ? s.next() : "")
                            .putString("at", new SimpleDateFormat("h:mm a", Locale.US).format(new Date())).apply();
                    }
                } else if (code == 401) {
                    prefs(c).edit().remove("json").apply();
                    note = "Reconnect from Settings in the app.";
                } else note = "Couldn’t update.";
            } catch (Exception e) { note = "Offline."; }
        }
        draw(c, key.isEmpty() ? "Connect from Settings in the app." : note);
    }

    static void draw(Context c, String note) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget);
        v.removeAllViews(R.id.rows);
        String head = "Today";
        try {
            JSONArray items = new JSONObject(prefs(c).getString("json", "")).getJSONArray("items");
            head = "Today · " + items.length() + "  ·  " + prefs(c).getString("at", "");
            int shown = Math.min(items.length(), 7);
            for (int i = 0; i < shown; i++) {
                JSONObject it = items.getJSONObject(i);
                v.addView(R.id.rows, row(c, it.getString("title"), it.getString("meta"), it.optBoolean("overdue")));
            }
            if (items.length() == 0) v.addView(R.id.rows, row(c, "Nothing due. Nice.", "", false));
            if (items.length() > shown) v.addView(R.id.rows, row(c, "+" + (items.length() - shown) + " more", "", false));
        } catch (Exception e) { if (note.isEmpty()) note = "Loading…"; }
        if (!note.isEmpty()) v.addView(R.id.rows, row(c, note, "", false));
        v.setTextViewText(R.id.head, head);
        v.setOnClickPendingIntent(R.id.root, PendingIntent.getActivity(c, 0,
            new Intent(Intent.ACTION_VIEW, Uri.parse(APP)), PendingIntent.FLAG_IMMUTABLE));
        v.setOnClickPendingIntent(R.id.refresh, PendingIntent.getBroadcast(c, 0,
            new Intent(c, TodayWidget.class).setAction(REFRESH), PendingIntent.FLAG_IMMUTABLE));
        AppWidgetManager.getInstance(c).updateAppWidget(new ComponentName(c, TodayWidget.class), v);
    }

    static RemoteViews row(Context c, String title, String meta, boolean overdue) {
        RemoteViews r = new RemoteViews(c.getPackageName(), R.layout.row);
        r.setTextViewText(R.id.title, title);
        r.setTextViewText(R.id.meta, meta);
        r.setViewVisibility(R.id.meta, meta.isEmpty() ? View.GONE : View.VISIBLE);
        if (overdue) r.setTextColor(R.id.meta, 0xFFD13438);
        return r;
    }
}
