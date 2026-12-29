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
import android.os.PersistableBundle;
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
    static final String APP = "https://lilchoochievert1.github.io/Chores-App/#chores";
    static final String SITE = "https://lilchoochievert1.github.io/Chores-App/widget/";
    static final String LATEST = SITE + "latest.txt"; // written by build.sh
    static final String REFRESH = "com.homechores.widget.REFRESH";
    static final String TOGGLE = "com.homechores.widget.TOGGLE";
    static final String[] PRI = {"", "", "", "!", "!!"};

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("w", Context.MODE_PRIVATE); }

    @Override public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        String a = intent.getAction();
        boolean update = AppWidgetManager.ACTION_APPWIDGET_UPDATE.equals(a) || REFRESH.equals(a);
        if (!update && !TOGGLE.equals(a)) return;
        schedule(context);
        if (update) {
            // Android 15 blocks network calls from BroadcastReceivers; run all HTTP work in JobScheduler.
            if (REFRESH.equals(a)) draw(context, "Updating…");
            enqueueRefresh(context, REFRESH.equals(a));
        } else {
            String id = intent.getStringExtra("id");
            boolean priv = intent.getBooleanExtra("priv", false);
            String action = intent.getStringExtra("action");
            if (id != null && action != null) {
                optimisticToggle(context, id, priv, action);
                enqueueToggle(context, id, priv, action);
            }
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

    /** Run a one-shot refresh inside JobService so Android 15 grants background network access. */
    static void enqueueRefresh(Context c, boolean expedited) {
        JobScheduler js = c.getSystemService(JobScheduler.class);
        JobInfo.Builder b = new JobInfo.Builder(2, new ComponentName(c, RefreshJob.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY);
        if (expedited) b.setExpedited(true);
        try { js.schedule(b.build()); }
        catch (Exception e) {
            js.schedule(new JobInfo.Builder(2, new ComponentName(c, RefreshJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).build());
        }
    }

    /** Run a check-off POST inside an expedited JobService. */
    static void enqueueToggle(Context c, String id, boolean priv, String action) {
        JobScheduler js = c.getSystemService(JobScheduler.class);
        PersistableBundle ex = new PersistableBundle();
        ex.putString("id", id);
        ex.putInt("priv", priv ? 1 : 0);
        ex.putString("action", action);
        int jobId = 100 + (id.hashCode() & 0x7fff);
        try {
            js.schedule(new JobInfo.Builder(jobId, new ComponentName(c, RefreshJob.class))
                .setExpedited(true).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setExtras(ex).build());
        } catch (Exception e) {
            js.schedule(new JobInfo.Builder(jobId, new ComponentName(c, RefreshJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setExtras(ex).build());
        }
    }

    /** Fetch the list and redraw. Keeps the last good list if the phone is offline. Returns true if synced. */
    static synchronized boolean refresh(Context c) {
        boolean ok = send(c, null);
        if (ok && System.currentTimeMillis() - prefs(c).getLong("latestAt", 0) > 3600_000L) {
            HttpURLConnection h = null;
            try {
                h = (HttpURLConnection) new URL(LATEST + "?t=" + System.currentTimeMillis()).openConnection();
                h.setConnectTimeout(5000);
                h.setReadTimeout(5000);
                try (InputStream in = h.getInputStream(); Scanner s = new Scanner(in, "UTF-8").useDelimiter("\\A")) {
                    int latest = Integer.parseInt(s.next().trim());
                    prefs(c).edit().putInt("latest", latest).putLong("latestAt", System.currentTimeMillis()).apply();
                    if (latest > installed(c)) draw(c, "");
                }
            } catch (Exception e) { /* offline, or not published yet: no update line */ }
            finally { if (h != null) h.disconnect(); }
        }
        return ok;
    }

    static long installed(Context c) {
        try { return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).getLongVersionCode(); } catch (Exception e) { return Long.MAX_VALUE; }
    }

    /** Show the tap right away (local only, safe inside BroadcastReceiver). */
    static synchronized void optimisticToggle(Context c, String id, boolean priv, String action) {
        try {
            String cur = prefs(c).getString("json", "");
            JSONObject data = new JSONObject(cur);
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
        } catch (Exception e) { /* fall through to server sync */ }
    }

    /** Save the check-off to the server inside JobService; the reply is the fresh list. */
    static synchronized boolean sendToggle(Context c, String id, boolean priv, String action) {
        try {
            return send(c, new JSONObject().put("id", id).put("priv", priv).put("action", action).toString());
        } catch (Exception e) {
            return refresh(c);
        }
    }

    /** Put the list back to the last server-confirmed state after an unsaved tap. */
    private static void restore(Context c) {
        String last = prefs(c).getString("server_json", prefs(c).getString("before", ""));
        prefs(c).edit().putString("json", last).apply();
    }

    private static boolean send(Context c, String post) {
        String key = prefs(c).getString("key", "");
        String note = "";
        boolean ok = false;
        if (!key.isEmpty()) {
            HttpURLConnection h = null;
            try {
                h = (HttpURLConnection) new URL(FEED).openConnection();
                h.setConnectTimeout(12000);
                h.setReadTimeout(15000);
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
                        String body = s.hasNext() ? s.next() : "";
                        prefs(c).edit().putString("json", body).putString("server_json", body)
                            .putString("at", new SimpleDateFormat("h:mm a", Locale.US).format(new Date())).apply();
                    }
                    ok = true;
                } else if (code == 401) {
                    prefs(c).edit().remove("json").remove("server_json").apply();
                    note = "Reconnect from Settings in the app.";
                    ok = true; // don't keep retrying an expired key
                } else note = post == null ? "Couldn’t update." : "Couldn’t save. Tap ↻ and try again.";
            } catch (Exception e) { note = post == null ? "Offline." : "Offline, so that wasn’t saved."; }
            finally { if (h != null) h.disconnect(); }
        } else {
            ok = true;
        }
        // A failed save must not leave the optimistic check on screen.
        if (post != null && !note.isEmpty() && !note.startsWith("Reconnect")) restore(c);
        draw(c, key.isEmpty() ? "Connect from Settings in the app." : note);
        return ok;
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
        v.setTextViewText(R.id.head, "Today · " + new SimpleDateFormat("EEE, MMM d", Locale.US).format(new Date()));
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
        String meta = it.getString("meta");
        r.setTextViewText(R.id.meta, meta);
        r.setViewVisibility(R.id.meta, meta.isEmpty() ? View.GONE : View.VISIBLE);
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
