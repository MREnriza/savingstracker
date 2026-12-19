# Keep the JavaScript bridge methods when minification is enabled.
-keepclassmembers class com.savings.tracker.WebAppBridge {
    @android.webkit.JavascriptInterface <methods>;
}
