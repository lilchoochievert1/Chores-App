package com.homechores.widget;

import android.app.job.JobParameters;
import android.app.job.JobService;
import android.os.PersistableBundle;

public class RefreshJob extends JobService {
    @Override public boolean onStartJob(JobParameters p) {
        new Thread(() -> {
            PersistableBundle ex = p.getExtras();
            String id = ex.getString("id");
            String action = ex.getString("action");
            boolean ok;
            if (id != null && action != null) {
                ok = TodayWidget.sendToggle(this, id, ex.getInt("priv", 0) == 1, action);
                // Don't retry a failed toggle automatically (it was already reverted on screen).
                jobFinished(p, false);
            } else {
                ok = TodayWidget.refresh(this);
                // Retry one-shot refresh jobs automatically when network returns.
                jobFinished(p, !ok && p.getJobId() != 1);
            }
        }).start();
        return true;
    }
    @Override public boolean onStopJob(JobParameters p) { return p.getJobId() == 2; }
}
