package com.axon.app.browser;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.net.Uri;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.Message;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.util.Base64;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.URLUtil;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

/**
 * AXON Web, embedded: real WebViews for the owner's normal tabs, drawn BEHIND the app screen
 * (the screen is transparent where the page shows). Touches inside the page area go to the page
 * unless the screen says an overlay (menu, sheet, drawer) is on top.
 * No JavaScript interface is ever added to a page. Only plain Android APIs are used.
 */
final class EmbeddedWeb {
    interface Sink { void changed(JSONObject state); void event(String name, JSONObject data); }
    interface Done { void done(JSONObject value); }

    private static final String DESKTOP_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
    private static final int MAX_TABS = 40;

    private static final class Page {
        WebView view;
        String url = "";
        String title = "";
        boolean loading = false;
        int progress = 0;
        boolean desktop = false;
        String defaultUa = "";
    }

    private final Activity activity;
    private final WebView bridgeView;
    private final Sink sink;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ArrayList<Page> pages = new ArrayList<>();
    private FrameLayout container = null;
    private int active = -1;
    private int left = 0, top = 0, width = 0, height = 0;
    private boolean shown = false;
    private boolean interactive = true;
    private boolean routing = false;
    private boolean emitPending = false;
    private String toolsScript = null;
    private String lastFind = "";
    private int lastFindCount = 0;

    EmbeddedWeb(Activity activity, WebView bridgeView, Sink sink) {
        this.activity = activity;
        this.bridgeView = bridgeView;
        this.sink = sink;
    }

    // ---------- layout and touch ----------

    private void ensureContainer() {
        if (container != null) return;
        ViewGroup content = (ViewGroup) activity.findViewById(android.R.id.content);
        container = new FrameLayout(activity);
        container.setBackgroundColor(Color.WHITE);
        container.setVisibility(View.GONE);
        content.addView(container, 0, new FrameLayout.LayoutParams(1, 1));
        bridgeView.setBackgroundColor(Color.TRANSPARENT);
        bridgeView.setOnTouchListener((view, event) -> onBridgeTouch(event));
    }

    private boolean onBridgeTouch(MotionEvent event) {
        if (container == null || container.getVisibility() != View.VISIBLE || !interactive || active < 0 || active >= pages.size()) { routing = false; return false; }
        int action = event.getActionMasked();
        if (action == MotionEvent.ACTION_DOWN) {
            float x = event.getX(), y = event.getY();
            routing = x >= left && x < left + width && y >= top && y < top + height;
        }
        if (!routing) return false;
        MotionEvent copy = MotionEvent.obtain(event);
        copy.offsetLocation(-left, -top);
        pages.get(active).view.dispatchTouchEvent(copy);
        copy.recycle();
        if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) routing = false;
        return true;
    }

    private void applyVisibility() {
        if (container == null) return;
        boolean visible = shown && active >= 0 && active < pages.size();
        container.setVisibility(visible ? View.VISIBLE : View.GONE);
        for (int i = 0; i < pages.size(); i++) {
            Page page = pages.get(i);
            boolean on = i == active;
            page.view.setVisibility(on ? View.VISIBLE : View.GONE);
            if (on && visible) page.view.onResume(); else page.view.onPause();
        }
    }

    void setRect(double x, double y, double w, double h) {
        ensureContainer();
        float density = activity.getResources().getDisplayMetrics().density;
        left = Math.round((float) x * density);
        top = Math.round((float) y * density);
        width = Math.max(1, Math.round((float) w * density));
        height = Math.max(1, Math.round((float) h * density));
        FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(width, height);
        params.leftMargin = left;
        params.topMargin = top;
        params.gravity = Gravity.TOP | Gravity.START;
        container.setLayoutParams(params);
        shown = true;
        applyVisibility();
    }

    void hide() { shown = false; routing = false; applyVisibility(); }
    void setInteractive(boolean value) { interactive = value; if (!value) routing = false; }

    // ---------- pages ----------

    private void emit() {
        if (emitPending) return;
        emitPending = true;
        main.postDelayed(() -> { emitPending = false; sink.changed(state()); }, 80);
    }

    private int indexOf(WebView view) {
        for (int i = 0; i < pages.size(); i++) { if (pages.get(i).view == view) return i; }
        return -1;
    }

    private Page createPage() {
        final Page page = new Page();
        WebView view = new WebView(activity);
        page.view = view;
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setSupportMultipleWindows(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        android.content.SharedPreferences prefs = activity.getSharedPreferences("axon_web_normal", Context.MODE_PRIVATE);
        settings.setTextZoom(prefs.getInt("textZoom", 100));
        page.defaultUa = settings.getUserAgentString();
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(view, prefs.getBoolean("thirdPartyCookies", true));
        view.setLayoutParams(new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        view.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView v, String url, Bitmap favicon) { page.url = url == null ? "" : url; page.loading = true; page.progress = 0; emit(); }
            @Override public void onPageFinished(WebView v, String url) {
                page.url = url == null ? page.url : url;
                page.loading = false; page.progress = 100;
                String title = v.getTitle();
                if (title != null) page.title = title;
                emit();
                sink.event("pageFinished", tabRow(indexOf(v), page));
            }
            @Override public void doUpdateVisitedHistory(WebView v, String url, boolean isReload) { if (url != null) page.url = url; emit(); }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                String u = request.getUrl().toString();
                if (u.startsWith("https://") || u.startsWith("http://") || u.equals("about:blank")) return false;
                if ((u.startsWith("mailto:") || u.startsWith("tel:")) && request.hasGesture()) {
                    try { activity.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(u))); } catch (Exception ignored) { }
                }
                return true;
            }
        });
        view.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView v, int newProgress) { page.progress = newProgress; emit(); }
            @Override public void onReceivedTitle(WebView v, String title) { if (title != null) page.title = title; emit(); }
            @Override public void onPermissionRequest(PermissionRequest request) { request.deny(); }
            @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) { callback.invoke(origin, false, false); }
            @Override public boolean onCreateWindow(WebView v, boolean isDialog, boolean isUserGesture, Message resultMsg) {
                if (!isUserGesture || pages.size() >= MAX_TABS) return false;
                Page popup = createPage();
                addPage(popup);
                WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
                transport.setWebView(popup.view);
                resultMsg.sendToTarget();
                return true;
            }
        });
        view.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> startDownload(url, userAgent, contentDisposition, mimeType));
        return page;
    }

    private void addPage(Page page) {
        ensureContainer();
        container.addView(page.view);
        pages.add(page);
        active = pages.size() - 1;
        applyVisibility();
        emit();
    }

    private void startDownload(String url, String userAgent, String contentDisposition, String mimeType) {
        try {
            String name = URLUtil.guessFileName(url, contentDisposition, mimeType);
            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
            request.addRequestHeader("User-Agent", userAgent);
            String cookie = CookieManager.getInstance().getCookie(url);
            if (cookie != null) request.addRequestHeader("Cookie", cookie);
            request.setTitle(name);
            if (mimeType != null) request.setMimeType(mimeType);
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "Axon/" + name);
            DownloadManager manager = (DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE);
            manager.enqueue(request);
            JSONObject data = new JSONObject();
            data.put("title", name); data.put("url", url);
            sink.event("download", data);
        } catch (Exception ignored) { }
    }

    private static String normalize(String raw) {
        String url = raw == null ? "" : raw.trim();
        if (url.isEmpty()) return "";
        if (url.startsWith("https://") || url.startsWith("http://")) return url;
        if (url.contains("://") || url.startsWith("javascript:") || url.startsWith("data:") || url.startsWith("file:")) return "";
        return "https://" + url;
    }

    private JSONObject tabRow(int index, Page page) {
        JSONObject row = new JSONObject();
        try {
            row.put("index", index); row.put("url", page.url); row.put("title", page.title);
            row.put("loading", page.loading); row.put("progress", page.progress);
            row.put("canGoBack", page.view.canGoBack()); row.put("canGoForward", page.view.canGoForward());
            row.put("desktop", page.desktop);
        } catch (JSONException ignored) { }
        return row;
    }

    JSONObject state() {
        JSONObject out = new JSONObject();
        try {
            JSONArray rows = new JSONArray();
            for (int i = 0; i < pages.size(); i++) rows.put(tabRow(i, pages.get(i)));
            out.put("tabs", rows); out.put("active", active); out.put("shown", shown);
        } catch (JSONException ignored) { }
        return out;
    }

    private JSONObject ok() { JSONObject o = new JSONObject(); try { o.put("ok", true); } catch (JSONException ignored) { } return o; }
    private JSONObject put(JSONObject o, String key, Object value) { try { o.put(key, value); } catch (JSONException ignored) { } return o; }
    private JSONObject fail(String code, String message) {
        JSONObject o = new JSONObject();
        try { o.put("ok", false); o.put("error", code); o.put("message", message); } catch (JSONException ignored) { }
        return o;
    }
    private Page current() { return active >= 0 && active < pages.size() ? pages.get(active) : null; }

    private String loadAsset(String name) {
        try (InputStream in = activity.getAssets().open(name); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[4096];
            int n;
            while ((n = in.read(buffer)) > 0) out.write(buffer, 0, n);
            return out.toString("UTF-8");
        } catch (IOException e) { return null; }
    }

    private JSONObject parseResult(String value) {
        try {
            Object decoded = new JSONTokener(value == null ? "null" : value).nextValue();
            if (decoded instanceof String) return new JSONObject((String) decoded);
            if (decoded instanceof JSONObject) return (JSONObject) decoded;
        } catch (JSONException ignored) { }
        return fail("bad-result", "The page returned no readable result.");
    }

    private void tool(String name, JSONObject args, Done done) {
        Page page = current();
        if (page == null) { done.done(fail("no-page", "There is no open page.")); return; }
        if (toolsScript == null) toolsScript = loadAsset("axon_page_tools.js");
        if (toolsScript == null) { done.done(fail("tools-missing", "The page tools script is missing from the app assets.")); return; }
        page.view.evaluateJavascript(toolsScript + "\n;window.__axonTools." + name + "(" + JSONObject.quote(args.toString()) + ")", value -> done.done(parseResult(value)));
    }

    // ---------- commands ----------

    void run(String command, JSONObject args, Done done) {
        try {
            switch (command) {
                case "rect": setRect(args.optDouble("x", 0), args.optDouble("y", 0), args.optDouble("width", 1), args.optDouble("height", 1)); done.done(ok()); return;
                case "hide": hide(); done.done(ok()); return;
                case "interactive": setInteractive(args.optBoolean("interactive", true)); done.done(ok()); return;
                case "state": done.done(put(state(), "ok", true)); return;
                case "newTab": {
                    if (pages.size() >= MAX_TABS) { done.done(fail("too-many-tabs", "Too many tabs are open.")); return; }
                    String url = normalize(args.optString("url", ""));
                    Page page = createPage();
                    addPage(page);
                    if (!url.isEmpty()) page.view.loadUrl(url);
                    done.done(put(ok(), "index", pages.size() - 1)); return;
                }
                case "switchTab": {
                    int index = args.optInt("index", -1);
                    if (index < 0 || index >= pages.size()) { done.done(fail("bad-index", "There is no such tab.")); return; }
                    active = index; applyVisibility(); emit(); done.done(ok()); return;
                }
                case "closeTab": {
                    int index = args.optInt("index", -1);
                    if (index < 0 || index >= pages.size()) { done.done(fail("bad-index", "There is no such tab.")); return; }
                    Page page = pages.remove(index);
                    container.removeView(page.view);
                    page.view.stopLoading(); page.view.destroy();
                    if (pages.isEmpty()) active = -1; else if (active >= pages.size()) active = pages.size() - 1; else if (index < active) active -= 1;
                    applyVisibility(); emit(); done.done(ok()); return;
                }
                case "navigate": {
                    Page page = current();
                    String url = normalize(args.optString("url", ""));
                    if (page == null) { done.done(fail("no-page", "There is no open page.")); return; }
                    if (url.isEmpty()) { done.done(fail("bad-url", "Give an http or https address.")); return; }
                    page.view.loadUrl(url); done.done(ok()); return;
                }
                case "back": { Page page = current(); if (page == null || !page.view.canGoBack()) { done.done(fail("no-history", "There is no earlier page.")); return; } page.view.goBack(); done.done(ok()); return; }
                case "forward": { Page page = current(); if (page == null || !page.view.canGoForward()) { done.done(fail("no-history", "There is no later page.")); return; } page.view.goForward(); done.done(ok()); return; }
                case "reload": { Page page = current(); if (page == null) { done.done(fail("no-page", "There is no open page.")); return; } page.view.reload(); done.done(ok()); return; }
                case "stop": { Page page = current(); if (page != null) page.view.stopLoading(); done.done(ok()); return; }
                case "find": {
                    Page page = current();
                    if (page == null) { done.done(fail("no-page", "There is no open page.")); return; }
                    final String query = args.optString("query", "").trim();
                    boolean forward = args.optBoolean("forward", true);
                    if (query.isEmpty()) { page.view.clearMatches(); lastFind = ""; lastFindCount = 0; done.done(put(ok(), "matches", 0)); return; }
                    if (query.equals(lastFind)) { page.view.findNext(forward); done.done(put(ok(), "matches", lastFindCount)); return; }
                    lastFind = query;
                    page.view.setFindListener((ordinal, matches, finished) -> { lastFindCount = matches; if (finished) done.done(put(ok(), "matches", matches)); });
                    page.view.findAllAsync(query);
                    return;
                }
                case "clearFind": { Page page = current(); if (page != null) page.view.clearMatches(); lastFind = ""; lastFindCount = 0; done.done(ok()); return; }
                case "desktop": {
                    Page page = current();
                    if (page == null) { done.done(fail("no-page", "There is no open page.")); return; }
                    boolean on = args.optBoolean("enabled", true);
                    WebSettings settings = page.view.getSettings();
                    settings.setUserAgentString(on ? DESKTOP_UA : page.defaultUa);
                    settings.setUseWideViewPort(true);
                    page.desktop = on;
                    page.view.reload();
                    done.done(put(ok(), "enabled", on)); return;
                }
                case "tool": tool(args.optString("name", ""), args.optJSONObject("args") == null ? new JSONObject() : args.optJSONObject("args"), done); return;
                case "thumbnail": {
                    Page page = current();
                    if (page == null || page.view.getWidth() <= 0 || page.view.getHeight() <= 0 || container == null || container.getVisibility() != View.VISIBLE) { done.done(fail("no-page", "There is no visible page to picture.")); return; }
                    int w = page.view.getWidth(), h = page.view.getHeight();
                    Bitmap full = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
                    page.view.draw(new Canvas(full));
                    int targetWidth = 240;
                    int targetHeight = Math.max(1, Math.round((float) h * targetWidth / (float) w));
                    Bitmap small = Bitmap.createScaledBitmap(full, targetWidth, targetHeight, true);
                    full.recycle();
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    small.compress(Bitmap.CompressFormat.JPEG, 60, out);
                    small.recycle();
                    done.done(put(ok(), "dataUrl", "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP))); return;
                }
                case "pdf": {
                    Page page = current();
                    if (page == null) { done.done(fail("no-page", "There is no open page.")); return; }
                    PrintManager manager = (PrintManager) activity.getSystemService(Context.PRINT_SERVICE);
                    String job = "AXON Web " + (page.title.isEmpty() ? "page" : page.title);
                    manager.print(job, page.view.createPrintDocumentAdapter(job), new PrintAttributes.Builder().build());
                    done.done(ok()); return;
                }
                case "copyText": {
                    String text = args.optString("text", "");
                    if (text.isEmpty()) { done.done(fail("no-text", "There is nothing to copy.")); return; }
                    ClipboardManager clipboard = (ClipboardManager) activity.getSystemService(Context.CLIPBOARD_SERVICE);
                    clipboard.setPrimaryClip(ClipData.newPlainText("AXON Web", text));
                    done.done(ok()); return;
                }
                case "shareText": {
                    String text = args.optString("text", "");
                    if (text.isEmpty()) { done.done(fail("no-text", "There is nothing to share.")); return; }
                    Intent send = new Intent(Intent.ACTION_SEND);
                    send.setType("text/plain");
                    send.putExtra(Intent.EXTRA_TEXT, text);
                    activity.startActivity(Intent.createChooser(send, "Share"));
                    done.done(ok()); return;
                }
                case "downloadPage": {
                    Page page = current();
                    if (page == null || page.url.isEmpty()) { done.done(fail("no-page", "There is no open page.")); return; }
                    startDownload(page.url, page.view.getSettings().getUserAgentString(), null, "text/html");
                    done.done(ok()); return;
                }
                case "clearData": {
                    JSONArray what = args.optJSONArray("what");
                    boolean all = what == null;
                    for (int i = 0; !all && i < what.length(); i++) {
                        String kind = what.optString(i, "");
                        if (kind.equals("cookies")) { CookieManager.getInstance().removeAllCookies(null); CookieManager.getInstance().flush(); }
                        else if (kind.equals("cache")) { for (Page page : pages) page.view.clearCache(true); }
                        else if (kind.equals("siteData")) WebStorage.getInstance().deleteAllData();
                    }
                    if (all) { CookieManager.getInstance().removeAllCookies(null); CookieManager.getInstance().flush(); WebStorage.getInstance().deleteAllData(); for (Page page : pages) page.view.clearCache(true); }
                    done.done(ok()); return;
                }
                default: done.done(fail("unknown-command", "This embedded browser command is not available.")); return;
            }
        } catch (Exception e) {
            done.done(fail("failed", e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage()));
        }
    }

    void pause() { for (Page page : pages) page.view.onPause(); }
    void resume() { applyVisibility(); }
    void destroy() {
        for (Page page : pages) { page.view.stopLoading(); page.view.destroy(); }
        pages.clear();
        active = -1;
        if (container != null) { ViewGroup parent = (ViewGroup) container.getParent(); if (parent != null) parent.removeView(container); container = null; }
    }
}
