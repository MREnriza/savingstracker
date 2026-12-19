package com.savings.tracker;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/**
 * Native capabilities exposed to the bundled frontend as {@code window.AndroidBridge}.
 *
 * <p>Only our local, packaged page is loaded in the WebView and external
 * navigation is blocked, so no third-party content can reach these methods.
 */
public class WebAppBridge {

    private final MainActivity activity;

    WebAppBridge(MainActivity activity) {
        this.activity = activity;
    }

    /** Lets the API layer switch to the on-device backend. */
    @JavascriptInterface
    public boolean isAndroidApp() {
        return true;
    }

    /** Synchronises the Android system bars with the in-app light/dark toggle. */
    @JavascriptInterface
    public void setTheme(String mode) {
        activity.setWebTheme(mode);
    }

    /**
     * Saves an exported CSV/XLSX file to Downloads/Savings Tracker.
     *
     * @param filename  suggested file name
     * @param mimeType  MIME type for the Downloads entry
     * @param base64Data base64-encoded file bytes
     * @return JSON {@code {"ok":true,"message":"Saved to ..."}} or an error object
     */
    @JavascriptInterface
    public String saveFile(String filename, String mimeType, String base64Data) {
        try {
            String safeName = sanitizeFilename(filename);
            byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
            String location = saveToDownloads(safeName, mimeType, bytes);
            return result(true, "Saved to " + location);
        } catch (Exception e) {
            String message = e.getMessage() != null ? e.getMessage() : "Could not save the file";
            return result(false, message);
        }
    }

    private static String result(boolean ok, String message) {
        JSONObject json = new JSONObject();
        try {
            json.put("ok", ok);
            json.put("message", message);
        } catch (Exception ignored) {
            // JSONObject only holds plain strings/booleans here, so this cannot fail.
        }
        return json.toString();
    }

    private static String sanitizeFilename(String filename) {
        String name = filename == null ? "" : filename.trim();
        name = name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_");
        if (name.isEmpty() || ".".equals(name) || "..".equals(name)) {
            name = "export";
        }
        return name;
    }

    private String saveToDownloads(String filename, String mimeType, byte[] bytes) throws Exception {
        String mime = (mimeType == null || mimeType.trim().isEmpty())
                ? "application/octet-stream" : mimeType.trim();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentResolver resolver = activity.getContentResolver();
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, filename);
            values.put(MediaStore.Downloads.MIME_TYPE, mime);
            values.put(MediaStore.Downloads.RELATIVE_PATH,
                    Environment.DIRECTORY_DOWNLOADS + "/Savings Tracker");
            values.put(MediaStore.Downloads.IS_PENDING, 1);

            Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) {
                throw new Exception("Could not create a file in Downloads");
            }
            try {
                try (OutputStream out = resolver.openOutputStream(uri)) {
                    if (out == null) {
                        throw new Exception("Could not open the Downloads file");
                    }
                    out.write(bytes);
                    out.flush();
                }
            } catch (Exception e) {
                resolver.delete(uri, null, null);
                throw e;
            }

            values.clear();
            values.put(MediaStore.Downloads.IS_PENDING, 0);
            resolver.update(uri, values, null, null);
            return "Downloads/Savings Tracker/" + filename;
        }

        // Android 7-9: no runtime permission is needed for the app-specific folder.
        File base = activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        File dir = base != null ? new File(base, "Savings Tracker") : new File(activity.getFilesDir(), "exports");
        if (!dir.exists() && !dir.mkdirs()) {
            throw new Exception("Could not create the downloads folder");
        }
        File file = new File(dir, filename);
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(bytes);
        }
        return file.getAbsolutePath();
    }
}
