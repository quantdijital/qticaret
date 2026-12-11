package com.quantdijital.panel;

import android.os.Bundle;
import android.os.SystemClock;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    /** A page that never says it is shown (an old bundle, a failed load) is not hidden for long. */
    private static final long KEEP_SPLASH_MAX_MS = 3000;

    private volatile boolean introShown = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppIntroPlugin.class);
        SplashScreen splash = SplashScreen.installSplashScreen(this);
        super.onCreate(savedInstanceState);
        // The system splash stays until the page's opening, whose first frame is the same
        // picture, is on screen: no blank page between them
        long until = SystemClock.uptimeMillis() + KEEP_SPLASH_MAX_MS;
        splash.setKeepOnScreenCondition(() -> !introShown && SystemClock.uptimeMillis() < until);
        // Gone at once rather than faded: beneath it is the same picture
        splash.setOnExitAnimationListener(view -> view.remove());
    }

    void introShown() {
        introShown = true;
    }
}
