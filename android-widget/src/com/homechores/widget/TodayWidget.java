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
import org.json.JSONException;
import android.text.style.StrikethroughSpan;
import android.text.SpannableString;
import java.io.OutputStream;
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
    static final String SITE = "https://lilchoochievert1.github.io/Chores-App/widget/";
    static final String LATEST = SITE + "latest.txt"; // written by build.sh
    static final String REFRESH = "com.homechores.widget.REFRESH";
    static final String TOGGLE = "com.homechores.widget.TOGGLE";
    static final String[] PRI = {"", "Low", "Normal", "High", "Urgent"};

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("w", Context.MODE_PRIVATE); }

    @Override public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        String a = intent.getAction();
        boolean update = AppWidgetManager.ACTION_APPWIDGET_UPDATE.equals(a) || REFRESH.equals(a);
        if (!update && !TOGGLE.equals(a)) return;
        schedule(context);
        final PendingResult result = goAsync();
        new Thread(() -> {
            try {
                if (update) refresh(context);
                else toggle(context, intent.getStringExtra("id"), intent.getBooleanExtra("priv", false), intent.getStringExtra("action"));
            } finally { result.finish(); }
        }).start();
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
    static synchronized void refresh(Context c) {
        try {
            HttpURLConnection h = (HttpURLConnection) new URL(LATEST + "?t=" + System.currentTimeMillis()).openConnection();
            h.setConnectTimeout(5000);
            h.setReadTimeout(5000);
            try (InputStream in = h.getInputStream(); Scanner s = new Scanner(in, "UTF-8").useDelimiter("\\A")) {
                prefs(c).edit().putInt("latest", Integer.parseInt(s.next().trim())).apply();
            }
        } catch (Exception e) { /* offline, or not published yet: no update line */ }
        send(c, null);
    }

    static long installed(Context c) {
        try { return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).getLongVersionCode(); } catch (Exception e) { return Long.MAX_VALUE; }
    }

    /** Show the tap right away, then save it; the reply is the fresh list. */
    static void toggle(Context c, String id, boolean priv, String action) {
        try {
            String before = prefs(c).getString("json", "");
            prefs(c).edit().putString("before", before).apply();
            JSONObject data = new JSONObject(before);
            JSONArray sections = data.getJSONArray("sections");
            for (int s = 0; s < sections.length(); s++) {
                JSONArray items = sections.getJSONObject(s).getJSONArray("items");
                for (int i = 0; i < items.length(); i++) {
                    JSONObject it = items.getJSONObject(i);
                    if (it.getString("id").equals(id) && it.getBoolean("priv") == priv)
                        it.put("busy", true).put("check", "uncheck".equals(action) ? "open" : "done");
                }
            }
            prefs(c).edit().putString("json", data.toString()).apply();
            draw(c, "");
            synchronized (TodayWidget.class) {
                send(c, new JSONObject().put("id", id).put("priv", priv).put("action", action).toString());
            }
        } catch (Exception e) { refresh(c); }
    }

    /** Put the list back the way it was before an unsaved tap. */
    private static void restore(Context c) {
        prefs(c).edit().putString("json", prefs(c).getString("before", "")).apply();
    }

    private static void send(Context c, String post) {
        String key = prefs(c).getString("key", "");
        String note = "";
        if (!key.isEmpty()) {
            try {
                HttpURLConnection h = (HttpURLConnection) new URL(FEED).openConnection();
                h.setConnectTimeout(8000);
                h.setReadTimeout(8000);
                h.setRequestProperty("x-widget-key", key);
                if (post != null) {
                    h.setRequestMethod("POST");
                    h.setDoOutput(true);
                    h.setRequestProperty("content-type", "application/json");
                    try (OutputStream out = h.getOutputStream()) { out.write(post.getBytes("UTF-8")); }
                }
                int code = h.getResponseCode();
                if (code == 200) {
                    try (InputStream in = h.getInputStream(); Scanner s = new Scanner(in, "UTF-8").useDelimiter("\\A")) {
                        prefs(c).edit().putString("json", s.hasNext() ? s.next() : "")
                            .putString("at", new SimpleDateFormat("h:mm a", Locale.US).format(new Date())).apply();
                    }
                } else if (code == 401) {
                    prefs(c).edit().remove("json").apply();
                    note = "Reconnect from Settings in the app.";
                } else note = post == null ? "Couldn’t update." : "Couldn’t save. Tap ↻ and try again.";
            } catch (Exception e) { note = post == null ? "Offline." : "Offline, so that wasn’t saved."; }
        }
        // A failed save must not leave the optimistic check on screen.
        if (post != null && !note.isEmpty() && !note.startsWith("Reconnect")) restore(c);
        draw(c, key.isEmpty() ? "Connect from Settings in the app." : note);
    }

    static void draw(Context c, String note) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget);
        RemoteViews.RemoteCollectionItems.Builder list = new RemoteViews.RemoteCollectionItems.Builder().setViewTypeCount(2);
        try {
            JSONArray sections = new JSONObject(prefs(c).getString("json", "")).getJSONArray("sections");
            long n = 0;
            for (int s = 0; s < sections.length(); s++) {
                JSONObject sec = sections.getJSONObject(s);
                JSONArray items = sec.getJSONArray("items");
                String title = sec.getString("title");
                if (items.length() == 0 && !title.equals("Today")) continue;
                list.addItem(n++, header(c, title + "  " + items.length()));
                if (items.length() == 0) list.addItem(n++, header(c, "Nothing due today. Nice."));
                for (int i = 0; i < items.length(); i++) list.addItem(n++, row(c, items.getJSONObject(i)));
            }
        } catch (Exception e) { if (note.isEmpty()) note = "Loading…"; }
        v.setRemoteAdapter(R.id.list, list.build());
        boolean newer = prefs(c).getInt("latest", 0) > installed(c);
        v.setViewVisibility(R.id.upd, newer ? View.VISIBLE : View.GONE);
        if (newer) v.setOnClickPendingIntent(R.id.upd, PendingIntent.getActivity(c, 2,
            new Intent(Intent.ACTION_VIEW, Uri.parse(SITE + "chores-widget.apk?v=" + prefs(c).getInt("latest", 0))), PendingIntent.FLAG_IMMUTABLE));
        v.setTextViewText(R.id.at, prefs(c).getString("at", ""));
        v.setTextViewText(R.id.note, note);
        v.setViewVisibility(R.id.note, note.isEmpty() ? View.GONE : View.VISIBLE);
        v.setPendingIntentTemplate(R.id.list, PendingIntent.getActivity(c, 1,
            new Intent(c, TapActivity.class), PendingIntent.FLAG_MUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        v.setOnClickPendingIntent(R.id.head, PendingIntent.getActivity(c, 0,
            new Intent(Intent.ACTION_VIEW, Uri.parse(APP)), PendingIntent.FLAG_IMMUTABLE));
        v.setOnClickPendingIntent(R.id.refresh, PendingIntent.getBroadcast(c, 0,
            new Intent(c, TodayWidget.class).setAction(REFRESH), PendingIntent.FLAG_IMMUTABLE));
        AppWidgetManager.getInstance(c).updateAppWidget(new ComponentName(c, TodayWidget.class), v);
    }

    static RemoteViews header(Context c, String text) {
        RemoteViews r = new RemoteViews(c.getPackageName(), R.layout.header);
        r.setTextViewText(R.id.title, text);
        return r;
    }

    static RemoteViews row(Context c, JSONObject it) throws JSONException {
        RemoteViews r = new RemoteViews(c.getPackageName(), R.layout.row);
        String check = it.getString("check");
        boolean done = check.equals("done");
        int pri = it.optInt("pri", 2);
        r.setImageViewResource(R.id.check, done ? R.drawable.done : check.equals("part") ? R.drawable.part : R.drawable.open);
        r.setContentDescription(R.id.check, done ? "Mark not done" : "Mark done");
        SpannableString title = new SpannableString(it.getString("title"));
        if (done) title.setSpan(new StrikethroughSpan(), 0, title.length(), 0);
        r.setTextViewText(R.id.title, title);
        r.setTextViewText(R.id.meta, it.getString("meta"));
        r.setColor(R.id.meta, "setTextColor", it.optBoolean("overdue") ? R.color.red : R.color.mut); // always set: rows get reused
        r.setTextViewText(R.id.pri, PRI[pri]);
        r.setViewVisibility(R.id.pri, pri > 2 ? View.VISIBLE : View.GONE); // only High and Urgent; rows get reused
        r.setInt(R.id.pri, "setBackgroundResource", pri == 4 ? R.drawable.pill_urgent : pri == 3 ? R.drawable.pill_high : R.drawable.pill);
        Intent open = new Intent().putExtra("id", it.getString("id")).putExtra("priv", it.getBoolean("priv"));
        r.setOnClickFillInIntent(R.id.card, open);
        if (!it.optBoolean("busy"))
            r.setOnClickFillInIntent(R.id.check, new Intent(open).putExtra("action", done ? "uncheck" : "check"));
        return r;
    }
}
