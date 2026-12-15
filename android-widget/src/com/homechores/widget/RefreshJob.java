package com.homechores.widget;

import android.app.job.JobParameters;
import android.app.job.JobService;

public class RefreshJob extends JobService {
    @Override public boolean onStartJob(JobParameters p) {
        new Thread(() -> { TodayWidget.refresh(this); jobFinished(p, false); }).start();
        return true;
    }
    @Override public boolean onStopJob(JobParameters p) { return false; }
}
