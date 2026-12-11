package com.quantdijital.panel;

import android.webkit.WebView;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The page's opening ({@code features/native/intro}) tells the shell it is on screen (JS name
 * {@code AppIntro}, {@code shown()}), so the system splash kept by {@link MainActivity} can go.
 */
@CapacitorPlugin(name = "AppIntro")
public class AppIntroPlugin extends Plugin {

    @PluginMethod
    public void shown(PluginCall call) {
        WebView webView = getBridge().getWebView();
        // Not before the web view really draws the page: a frame the page has painted can still
        // be on its way to the screen, and the splash would give way to a blank view meanwhile
        webView.post(
            () ->
                webView.postVisualStateCallback(
                    0,
                    new WebView.VisualStateCallback() {
                        @Override
                        public void onComplete(long requestId) {
                            if (getActivity() instanceof MainActivity) {
                                ((MainActivity) getActivity()).introShown();
                            }
                        }
                    }
                )
        );
        call.resolve();
    }
}
