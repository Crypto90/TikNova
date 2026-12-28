package com.vacuumadventure.game;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.ActivityManager;
import android.app.AlertDialog;
import android.app.UiModeManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.DisplayCutout;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.ByteArrayInputStream;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The shell of VacuumAdventure on Android: a window for the page, and what no page can do. The game, its rules and its shop are in the
 * page (scripts/phone.py puts it into assets/www); what the two say to each other stands in static/js/alone/phone.js.
 */
public final class MainActivity extends Activity implements Pads.Page {
    private static final String HOST = "appassets.androidplatform.net", HOME = "https://" + HOST + "/", LOG = "VacuumAdventure";      // set aside by Google for files of an app: nothing on the internet answers there
    private static final String POLICY = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://vacuumadventure.com https://static-cdn.jtvnw.net; media-src 'self' blob: https://vacuumadventure.com; connect-src 'self' data: blob: https://id.twitch.tv https://api.twitch.tv wss://*.twitch.tv; frame-src 'none'; object-src 'none'; form-action 'none'";
    private static final int MOST_TEXT = 8 * 1024 * 1024, TEXT_WITHIN = 60_000;      // bytes and milliseconds of an answer that is no file
    private static final Map<String, String> KINDS = new HashMap<>();

    static {
        String[] all = {"html", "text/html", "js", "text/javascript", "css", "text/css", "json", "application/json", "webp", "image/webp", "png", "image/png", "svg", "image/svg+xml", "mp3", "audio/mpeg", "glb", "model/gltf-binary", "woff2", "font/woff2"};
        for (int n = 0; n < all.length; n += 2) KINDS.put(all[n], all[n + 1]);
    }

    private static final ExecutorService DISK = Executors.newSingleThreadExecutor();      // one after the other, so that what is said last is what stays; also when the game is closed and opened again at once
    private final ExecutorService web = Executors.newFixedThreadPool(4);      // a level that is loaded, the words from the website, a newer version of the game: none of them may keep the shop waiting
    private final Map<String, String> kept = new TreeMap<>(), levels = new TreeMap<>();      // guarded by themselves
    private Store store;
    private FrameLayout frame;
    private WebView page;
    private Pads pads;
    private Updates updates;
    private boolean tv, front;
    private volatile boolean fell;                                // the page has ended by itself, most likely for want of memory
    private float[] edges = new float[4];

    // ── The window ──

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        tv = ((UiModeManager) getSystemService(Context.UI_MODE_SERVICE)).getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION || getPackageManager().hasSystemFeature(PackageManager.FEATURE_LEANBACK);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        frame = new FrameLayout(this);
        frame.setBackgroundColor(Color.rgb(27, 23, 51));
        frame.setOnApplyWindowInsetsListener((view, insets) -> {
            DisplayCutout hole = Build.VERSION.SDK_INT >= 28 ? insets.getDisplayCutout() : null;
            float dense = getResources().getDisplayMetrics().density;
            edges = hole == null ? new float[4] : new float[] {hole.getSafeInsetLeft() / dense, hole.getSafeInsetTop() / dense, hole.getSafeInsetRight() / dense, hole.getSafeInsetBottom() / dense};
            tellEdges();
            return insets;
        });
        setContentView(frame);
        try {
            store = new Store(getFilesDir(), getCacheDir());
            kept.putAll(DISK.submit(store::texts).get());
            levels.putAll(DISK.submit(store::levels).get());
        } catch (IOException | ExecutionException | InterruptedException error) {
            Log.e(LOG, "nothing can be kept", error);
        }
        if (WebView.getCurrentWebViewPackage() == null) {
            new AlertDialog.Builder(this).setTitle(R.string.old).setMessage(R.string.update).setOnDismissListener(dialog -> finish()).show();
            return;
        }
        pads = new Pads(this, this);
        updates = new Updates(this, this);
        open();
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void open() {
        page = new WebView(this);
        page.setBackgroundColor(Color.rgb(27, 23, 51));
        page.setOverScrollMode(View.OVER_SCROLL_NEVER);
        page.setVerticalScrollBarEnabled(false);
        page.setHorizontalScrollBarEnabled(false);
        page.setHapticFeedbackEnabled(false);
        page.setOnLongClickListener(view -> !(page.getHitTestResult().getType() == WebView.HitTestResult.EDIT_TEXT_TYPE));      // a thumb that rests on the stick marks nothing
        WebSettings settings = page.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(false);
        settings.setSupportZoom(false);
        settings.setTextZoom(100);                                // the page has sizes of its own, made for this screen
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);          // the pictures of the website need not come again at every start; the game's own files say themselves that nobody keeps them (file)
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);
        page.addJavascriptInterface(new Object() {
            @JavascriptInterface
            public void say(String text) {
                try {
                    said(new JSONObject(text));
                } catch (JSONException error) {
                    Log.w(LOG, "not understood: " + text.substring(0, Math.min(200, text.length())));
                }
            }
        }, "ANDROID");
        page.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri address = request.getUrl();
                return HOST.equals(address.getHost()) ? file(address.getPath() == null || address.getPath().equals("/") ? "/index.html" : address.getPath()) : null;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !HOST.equals(request.getUrl().getHost());      // nobody but the game is shown in this window
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                Log.e(LOG, "the page is gone; crashed: " + detail.didCrash());
                if (view != page) return true;
                fell = true;
                close();
                open();
                return true;
            }
        });
        page.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage said) {
                if (said.messageLevel() == ConsoleMessage.MessageLevel.ERROR) Log.e(LOG, said.message() + " (" + said.sourceId() + ":" + said.lineNumber() + ")");
                return true;
            }

            @Override
            public Bitmap getDefaultVideoPoster() {               // otherwise a grey arrow shows until a film begins
                return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);
            }
        });
        frame.addView(page, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        page.requestFocus();
        page.loadUrl(HOME);
    }

    private void close() {
        if (page == null) return;
        frame.removeView(page);
        page.destroy();
        page = null;
    }

    @Override
    public void onWindowFocusChanged(boolean here) {
        super.onWindowFocusChanged(here);
        if (here) alone();
    }

    /** Only the game is on the screen; the system's bars come back for a moment with a swipe from the edge. */
    @SuppressWarnings("deprecation")
    private void alone() {
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            WindowInsetsController bars = getWindow().getInsetsController();
            if (bars == null) return;
            bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            bars.hide(WindowInsets.Type.systemBars());
        } else getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }

    @Override
    protected void onPause() {
        super.onPause();
        front = false;
        if (updates != null) updates.front(false);
        if (pads != null) pads.rest();
        WebView resting = page;
        if (resting != null) resting.evaluateJavascript("window.SHELL && SHELL.hear('rest', true)", done -> {
            if (resting == page && !front) resting.onPause();      // it has written everything down by now
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        front = true;
        if (updates != null) updates.front(true);
        if (page == null) return;
        page.onResume();
        hear("rest", false);
    }

    @Override
    protected void onDestroy() {
        if (pads != null) pads.end();
        if (updates != null) updates.end();
        close();
        web.shutdownNow();
        super.onDestroy();
    }

    // ── Keys ──

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        hear("back", true);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (pads != null && pads.key(event)) return true;
        int scan = 0, code = event.getKeyCode();                  // a remote control: the page knows its keys by the name a keyboard has for them
        switch (code) {
            case KeyEvent.KEYCODE_DPAD_CENTER: code = KeyEvent.KEYCODE_ENTER; scan = 28; break;
            case KeyEvent.KEYCODE_DPAD_UP: scan = 103; break;
            case KeyEvent.KEYCODE_DPAD_LEFT: scan = 105; break;
            case KeyEvent.KEYCODE_DPAD_RIGHT: scan = 106; break;
            case KeyEvent.KEYCODE_DPAD_DOWN: scan = 108; break;
            default: return super.dispatchKeyEvent(event);
        }
        return super.dispatchKeyEvent(new KeyEvent(event.getDownTime(), event.getEventTime(), event.getAction(), code, event.getRepeatCount(), event.getMetaState(), event.getDeviceId(), scan, event.getFlags(), InputDevice.SOURCE_KEYBOARD));
    }

    @Override
    public boolean dispatchGenericMotionEvent(MotionEvent event) {
        return pads != null && pads.motion(event) || super.dispatchGenericMotionEvent(event);
    }

    // ── What the page gets ──

    private WebResourceResponse file(String path) {
        String kind = KINDS.get(path.substring(path.lastIndexOf('.') + 1));
        InputStream from = null;
        try {
            if (path.equals("/shell.js")) from = new ByteArrayInputStream(start().getBytes(StandardCharsets.UTF_8));
            else if (path.startsWith("/levels/home/")) {
                java.io.File file = store == null ? null : store.file(path.substring("/levels/home/".length()));
                if (file != null) from = new FileInputStream(file);
            } else from = getAssets().open("www" + path);
        } catch (IOException | JSONException error) {
            from = null;
        }
        Map<String, String> more = new HashMap<>();
        more.put("Cache-Control", "no-store");
        more.put("Content-Security-Policy", POLICY);
        if (from == null) return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", more, new ByteArrayInputStream(new byte[0]));
        boolean words = kind != null && (kind.startsWith("text/") || kind.endsWith("json") || kind.endsWith("xml"));
        return new WebResourceResponse(kind == null ? "application/octet-stream" : kind, words ? "utf-8" : null, 200, "OK", more, from);
    }

    /** What the page is told before anything else. */
    private String start() throws JSONException {
        ActivityManager.MemoryInfo memory = new ActivityManager.MemoryInfo();
        ((ActivityManager) getSystemService(Context.ACTIVITY_SERVICE)).getMemoryInfo(memory);
        JSONObject told = new JSONObject().put("kind", tv ? "tv" : getResources().getConfiguration().smallestScreenWidthDp >= 600 ? "tablet" : "phone").put("system", "android").put("tag", Locale.getDefault().toLanguageTag()).put("memory", memory.totalMem / 1048576).put("fell", fell);
        synchronized (kept) {
            told.put("kept", new JSONObject(kept));
        }
        synchronized (levels) {
            told.put("packs", new JSONObject(levels));
        }
        return "window.SHELL_START = " + told + ";\n";
    }

    @Override
    public void hear(String name, Object data) {
        run("window.SHELL && SHELL.hear(" + JSONObject.quote(name) + ", " + data + ")");
    }

    private void answer(long id, JSONObject said) {
        run("window.SHELL && SHELL.answer(" + id + ", " + said + ")");
    }

    private void run(String script) {
        runOnUiThread(() -> {
            if (page != null) page.evaluateJavascript(script, null);
        });
    }

    private void tellEdges() {
        try {
            JSONArray all = new JSONArray();
            for (float edge : edges) all.put(Math.round(edge * 10) / 10.0);
            hear("edges", all);
        } catch (JSONException error) {
            throw new IllegalStateException(error);
        }
    }

    // ── What the page says ──

    private interface Work {
        JSONObject run() throws IOException, JSONException;
    }

    /** Do it beside everything else, and say what became of it. */
    private void work(ExecutorService who, JSONObject said, Work what) {
        long id = said.optLong("id");
        who.execute(() -> {
            try {
                answer(id, what.run());
            } catch (IOException | JSONException | RuntimeException error) {
                Log.w(LOG, said.optString("what") + ": " + error);
                try {
                    answer(id, new JSONObject().put("error", String.valueOf(error.getMessage())));
                } catch (JSONException never) {
                    throw new IllegalStateException(never);
                }
            }
        });
    }

    private void said(JSONObject said) throws JSONException {     // on a thread of the web view
        switch (said.getString("what")) {
            case "keep": keep(said.getString("name"), said.getString("text")); break;
            case "http": work(web, said, () -> http(said)); break;
            case "pull": work(web, said, () -> pull(said)); break;
            case "names": work(DISK, said, () -> {
                JSONArray names = new JSONArray();
                for (Map.Entry<String, Long> one : store().names().entrySet()) names.put(new JSONArray().put(one.getKey()).put(one.getValue()));
                return new JSONObject().put("names", names);
            }); break;
            case "unpack": work(DISK, said, () -> {
                String level = said.getString("level"), text = said.getString("text");
                boolean before = store().unpack(level, text);
                synchronized (levels) {
                    levels.put(level, text);
                }
                return new JSONObject().put("before", before);
            }); break;
            case "drop": work(DISK, said, () -> {
                store().drop();
                synchronized (levels) {
                    levels.clear();
                }
                return new JSONObject();
            }); break;
            case "update": work(web, said, () -> {
                updates.install(said.getString("url"), said.getLong("size"), said.getString("sha256"));
                return new JSONObject();
            }); break;
            case "visit": work(web, said, () -> new JSONObject().put("fine", visit(said.getString("url")))); break;
            case "feel": {
                JSONArray feel = said.getJSONArray("feel");
                double[] much = {feel.optDouble(0, 0), feel.optDouble(1, 0), 0, 0};
                runOnUiThread(() -> {
                    if (pads != null) pads.feel(much);
                });
                break;
            }
            case "begun":
                fell = false;
                runOnUiThread(() -> {
                    if (pads != null) pads.tell();
                    tellEdges();
                });
                break;
            case "aside": runOnUiThread(() -> moveTaskToBack(true)); break;
            case "quit": runOnUiThread(this::finishAndRemoveTask); break;
            default: Log.w(LOG, "unknown: " + said.getString("what"));
        }
    }

    private Store store() throws IOException {
        if (store == null) throw new IOException("nothing can be kept here");
        return store;
    }

    private void keep(String name, String text) {
        synchronized (kept) {
            kept.put(name, text);                                 // the next page reads it from here, even if the disk is slow
        }
        DISK.execute(() -> {
            try {
                store().keep(name, text);
            } catch (IOException error) {
                Log.e(LOG, "not kept: " + name, error);
            }
        });
    }

    private boolean visit(String address) {
        Uri link = Uri.parse(address);
        if (tv || !"https".equals(link.getScheme())) return false;      // a TV has something that says it is a browser, and only says that there is none
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, link).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return true;
        } catch (RuntimeException error) {
            return false;
        }
    }

    // ── The shop ──

    private HttpURLConnection ask(JSONObject said, boolean get) throws IOException, JSONException {
        JSONObject fields = said.getJSONObject("fields");
        StringBuilder all = new StringBuilder();
        for (Iterator<String> names = fields.keys(); names.hasNext(); ) {
            String name = names.next();
            all.append(all.length() > 0 ? "&" : "").append(URLEncoder.encode(name, "UTF-8")).append('=').append(URLEncoder.encode(fields.getString(name), "UTF-8"));
        }
        URL address = new URL(said.getString("url") + (get ? "?" + all : ""));
        if (!"https".equals(address.getProtocol())) throw new IOException("only over a secure line");
        HttpURLConnection line = (HttpURLConnection) address.openConnection();
        line.setConnectTimeout(15000);
        line.setReadTimeout(30000);
        line.setRequestProperty("User-Agent", "VacuumAdventure/" + BuildConfig.VERSION);
        if (!get) {
            line.setDoOutput(true);
            line.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
            line.getOutputStream().write(all.toString().getBytes(StandardCharsets.UTF_8));
        }
        return line;
    }

    private static InputStream body(HttpURLConnection line) throws IOException {
        InputStream body = line.getResponseCode() < 400 ? line.getInputStream() : line.getErrorStream();
        return body == null ? new ByteArrayInputStream(new byte[0]) : body;
    }

    private static JSONObject text(HttpURLConnection line) throws IOException, JSONException {
        return new JSONObject().put("status", line.getResponseCode()).put("type", String.valueOf(line.getContentType())).put("text", new String(Store.all(body(line), MOST_TEXT, TEXT_WITHIN), StandardCharsets.UTF_8));
    }

    private JSONObject http(JSONObject said) throws IOException, JSONException {
        HttpURLConnection line = ask(said, "GET".equals(said.optString("method")));
        try {
            return text(line);
        } finally {
            line.disconnect();
        }
    }

    private JSONObject pull(JSONObject said) throws IOException, JSONException {
        HttpURLConnection line = ask(said, false);
        try {
            String kind = String.valueOf(line.getContentType());
            if (line.getResponseCode() != 200 || kind.contains("json")) return text(line);
            Store.Pulled got = store().pull(body(line), said.getLong("most"));
            return new JSONObject().put("status", 200).put("type", kind).put("size", got.size).put("sha256", got.sha256);
        } finally {
            line.disconnect();
        }
    }
}
