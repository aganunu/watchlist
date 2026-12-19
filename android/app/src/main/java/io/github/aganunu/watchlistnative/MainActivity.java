package io.github.aganunu.watchlistnative;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.UiModeManager;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.speech.RecognizerIntent;
import android.view.KeyEvent;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebResourceResponse;
import android.webkit.ServiceWorkerController;
import android.webkit.ServiceWorkerClient;
import java.util.Collections;
import org.json.JSONObject;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.lang.ref.WeakReference;
import java.nio.charset.StandardCharsets;

public final class MainActivity extends Activity {
    private WebView web;
    private Button sample,reload;
    private boolean handoff, tv;
    private boolean bundled;
    private EmbeddedTorrServer engine;
    private boolean engineBridge;
    private static final java.util.concurrent.ThreadPoolExecutor ENGINE_REQUESTS =
        new java.util.concurrent.ThreadPoolExecutor(4, 4, 20, java.util.concurrent.TimeUnit.SECONDS,
            new java.util.concurrent.ArrayBlockingQueue<>(4));
    private PosterLoader posters;
    private long startedAt, webReadyMs=-1;
    private String stagingAppTitle() {
        try {
            String version=getPackageManager().getPackageInfo(getPackageName(),0).versionName;
            return version==null?"Watchlist · STAGING":"Watchlist "+version+" · STAGING";
        } catch (android.content.pm.PackageManager.NameNotFoundException error) {
            return "Watchlist · STAGING";
        }
    }

    private static String webViewVersion() {
        if (android.os.Build.VERSION.SDK_INT < 26) return "не указана";
        android.content.pm.PackageInfo info = WebView.getCurrentWebViewPackage();
        return info != null && info.versionName != null ? info.versionName : "не указана";
    }

    private int pageGeneration;
    private int nativeGeneration;
    private String nativeRequest;
    private static WeakReference<MainActivity> nativeOwner=new WeakReference<>(null);
    private boolean journalInFlight;
    private PlaybackJournal playbackJournal;
    private static final int PLAYBACK_REQUEST = 29, PICK_DOCUMENT_REQUEST = 30, SAVE_BACKUP_REQUEST = 31, VOICE_REQUEST = 32;
    private int voiceRequest, voiceGeneration;
    private ValueCallback<Uri[]> documentCallback;
    private int documentGeneration, backupGeneration;
    private static final int BACKUP_LIMIT = 4 * 1024 * 1024, BACKUP_CHUNK = 16000;
    private String backupRequest;
    private byte[] pendingBackup;
    private String patch, patchStatus="ожидание веб-части";
    private static final String TORRENT = "http://127.0.0.1:8090/stream/Big%20Buck%20Bunny.mp4?link=dd8255ecdc7ca55fb0bbf81323d87062db1f6d1c&index=2&play";
    private static final String MP4="https://media.w3.org/2010/05/bunny/trailer.mp4";
    private static final String HLS="https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8";
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        startedAt = android.os.SystemClock.elapsedRealtime();
        android.app.ActivityManager manager = getSystemService(android.app.ActivityManager.class);
        posters = new PosterLoader(manager != null && (manager.isLowRamDevice() || manager.getMemoryClass() <= 192));
        playbackJournal=new PlaybackJournal(this);
        UiModeManager mode=(UiModeManager)getSystemService(Context.UI_MODE_SERVICE);
        tv=mode!=null&&mode.getCurrentModeType()==Configuration.UI_MODE_TYPE_TELEVISION;
        if(!tv)tv=getPackageManager().hasSystemFeature("android.software.leanback");
        bundled = readPatch("native-bundle/index.html") != null;
        String basePatch=readPatch("beta27-tv.js"), layoutPatch=readPatch("beta28-tv-layout.js");
        String playbackAdapter=readPatch("watchlist-native-playback.js");
        patch=basePatch==null||layoutPatch==null?null:(playbackAdapter==null?"":playbackAdapter+";\n")+basePatch+";\n"+layoutPatch;
        LinearLayout root = new LinearLayout(this); root.setOrientation(LinearLayout.VERTICAL); root.setBackgroundColor(Color.rgb(16,21,26));
        LinearLayout top = new LinearLayout(this); top.setGravity(android.view.Gravity.CENTER_VERTICAL);
        TextView title = new TextView(this); title.setText(stagingAppTitle()); title.setTextColor(Color.WHITE); title.setPadding(dp(12),0,dp(8),0);
        top.addView(title,new LinearLayout.LayoutParams(0,-2,1));
        sample = new Button(this);sample.setId(View.generateViewId()); sample.setText("Медиа / APK"); sample.setOnClickListener(v -> showTests()); top.addView(sample);
        reload = new Button(this);reload.setId(View.generateViewId()); reload.setText("Обновить страницу"); reload.setOnClickListener(v -> {if(bundled&&!"index.html".equals(StreamPolicy.bundledAsset(web.getUrl(),"GET")))web.loadUrl(home());else web.reload();}); top.addView(reload);
        if(tv){sample.setMinHeight(dp(38));sample.setMinimumHeight(dp(38));sample.setTextSize(12);reload.setMinHeight(dp(38));reload.setMinimumHeight(dp(38));reload.setTextSize(12);reload.setText("Обновить");title.setTextSize(12);}
        root.addView(top,new LinearLayout.LayoutParams(-1,-2));
        web = new WebView(this);web.setId(View.generateViewId()); web.setBackgroundColor(Color.rgb(16,21,26));
        sample.setNextFocusRightId(reload.getId()); reload.setNextFocusLeftId(sample.getId());
        styleToolbarButton(sample);styleToolbarButton(reload);
        sample.setNextFocusDownId(web.getId());reload.setNextFocusDownId(web.getId());
        web.setNextFocusUpId(sample.getId());
        WebSettings settings = web.getSettings(); settings.setJavaScriptEnabled(true); settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false); settings.setAllowContentAccess(false); settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false); settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView view,ValueCallback<Uri[]> callback,FileChooserParams params){
                if(documentCallback!=null||view!=web||!StreamPolicy.trustedPage(view.getUrl())){
                    callback.onReceiveValue(null);
                    return true;
                }
                boolean json=false,video=false,torrent=false,image=false;
                for(String group:params.getAcceptTypes()){
                    for(String type:group.split(",")){
                        switch(type.trim()){
                            case "image/jpeg": case "image/png": image=true;break;
                            case ".json": case "application/json": json=true;break;
                            case ".mov": case ".qt": case "video/*": video=true;break;
                            case ".torrent": case "application/x-bittorrent": torrent=true;break;
                        }
                    }
                }
                if((json?1:0)+(video?1:0)+(torrent?1:0)!=1||params.isCaptureEnabled()||params.getMode()!=FileChooserParams.MODE_OPEN){
                    callback.onReceiveValue(null);
                    return true;
                }
                Intent intent=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(video?"video/*":"*/*").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                // Some Android providers expose JSON as text/plain or application/octet-stream.
                if(json)intent.putExtra(Intent.EXTRA_MIME_TYPES,image
                    ? new String[]{"application/json","text/plain","image/png","image/jpeg"}
                    : new String[]{"application/json","text/plain","application/octet-stream"});
                if(torrent)intent.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"application/x-bittorrent","application/octet-stream"});
                documentCallback=callback;documentGeneration=pageGeneration;
                try{startActivityForResult(intent,PICK_DOCUMENT_REQUEST);}
                catch(android.content.ActivityNotFoundException unavailable){finishDocumentSelection(null);}
                return true;
            }
        });
        if(bundled)ServiceWorkerController.getInstance().setServiceWorkerClient(
            new NativeBundleWorker(getApplicationContext().getAssets(),posters));
        installEngineBridge();
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest request){
                return artworkOrBundle(request);
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri=request.getUrl(); String url=uri.toString();
                if (!request.isForMainFrame()) return "intent".equals(uri.getScheme())||"watchlist-native".equals(uri.getScheme());
                if ("watchlist-native".equals(uri.getScheme())) {
                    if(!request.isRedirect()&&StreamPolicy.trustedPage(view.getUrl())&&
                        (!"voice".equals(uri.getHost())||request.hasGesture()))handleNativeRoute(uri);
                    return true;
                }
                if (StreamPolicy.trustedPage(url)) return false;
                if (url.startsWith("intent:")) {
                    String safe=StreamPolicy.fromIntent(url);
                    if (safe!=null && StreamPolicy.trustedPage(view.getUrl())) confirmPlayback(safe,"auto",true);
                    else toast("Этот способ открытия не поддерживается в тестовой сборке.");
                    return true;
                }
                if ("https".equals(uri.getScheme()) && request.hasGesture()) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); }
                    catch (Exception e) { toast("Нет приложения для открытия ссылки."); }
                }
                return true;
            }
            @Override public void onPageStarted(WebView view,String url,android.graphics.Bitmap icon) {
                pageGeneration++;
                journalInFlight=false;
                patchStatus="загрузка веб-части";if(tv)top.setVisibility(View.VISIBLE);
                if (!StreamPolicy.trustedPage(url)) { view.stopLoading(); view.loadUrl(home()); }
            }
            @Override public void onPageFinished(WebView view,String url){
                if(!StreamPolicy.trustedPage(url)||!StreamPolicy.trustedPage(view.getUrl())||patch==null)return;
                boolean embedded = engineBridge && "index.html".equals(StreamPolicy.bundledAsset(url, "GET"));
                if (bundled && "index.html".equals(StreamPolicy.bundledAsset(url, "GET"))) {
                    int generation = pageGeneration;
                    new Thread(() -> {
                        try {
                            JSONObject profile = new JSONObject();
                            profile.put("heights", new JSONObject(DecoderProfile.json()));
                            android.content.SharedPreferences playback = getSharedPreferences("native_player_preferences", MODE_PRIVATE);
                            profile.put("audio", playback.getString("audioLanguage", ""));
                            profile.put("text", playback.getString("subtitleLanguage", ""));
                            android.view.Display.HdrCapabilities hdr = getWindowManager().getDefaultDisplay().getHdrCapabilities();
                            profile.put("hdr", hdr != null && hdr.getSupportedHdrTypes().length > 0);
                            runOnUiThread(() -> {
                                if (view == web && generation == pageGeneration) {
                                    view.evaluateJavascript("window.watchlistDecodeProfile="+profile+";", null);
                                }
                            });
                        } catch (Exception unknown) {}
                    }, "watchlist-decoder-profile").start();
                }
                final int evaluatedGeneration = pageGeneration;
                boolean voiceAvailable=voiceIntent().resolveActivity(getPackageManager())!=null;
                view.evaluateJavascript("document.documentElement.dataset.watchlistEmbeddedEngine='"+embedded+"';document.documentElement.dataset.watchlistNativeVoice='"+voiceAvailable+"';document.documentElement.dataset.watchlistNativeApp='true';document.documentElement.dataset.watchlistNativeTv="+(tv?"'true'":"'false'")+";\n"+patch,result->{
                    if(view!=web||evaluatedGeneration!=pageGeneration)return;
                    patchStatus="\"installed\"".equals(result)||"\"already installed\"".equals(result)?"активны":"не активны: "+result;
                    if(tv&&"активны".equals(patchStatus)){top.setVisibility(View.GONE);web.requestFocus();}
                    if(webReadyMs<0&&"активны".equals(patchStatus)){
                        webReadyMs=android.os.SystemClock.elapsedRealtime()-startedAt;
                        if((getApplicationInfo().flags&android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE)!=0)
                            android.util.Log.i("WatchlistStartup","shellReadyMs="+webReadyMs+" bundled="+bundled);
                    }
                    deliverNativeJournal();
                });
            }
        });
        root.addView(web,new LinearLayout.LayoutParams(-1,0,1)); setContentView(root);
        if(state!=null){
            nativeRequest=state.getString("nativeRequest");
            nativeGeneration=state.getInt("nativeGeneration");
        }
        if(state==null || web.restoreState(state)==null) web.loadUrl(home());
        if(tv)sample.requestFocus();else web.requestFocus();
    }
    private void installEngineBridge() {
        if (!bundled || !androidx.webkit.WebViewFeature.isFeatureSupported(
                androidx.webkit.WebViewFeature.WEB_MESSAGE_LISTENER)) return;
        engine = EmbeddedTorrServer.get(this);
        if (!engine.available()) return;
        installTransport("WatchlistVault", true);
        installTransport("WatchlistTorrTransport", false);
        engineBridge = true;
    }

    private void installTransport(String channel, boolean vault) {
        androidx.webkit.WebViewCompat.addWebMessageListener(web, channel,
            Collections.singleton("https://aganunu.github.io"), (view, message, origin, mainFrame, reply) -> {
                if (!mainFrame || view != web ||
                        !"index.html".equals(StreamPolicy.bundledAsset(view.getUrl(), "GET"))) return;
                String value = message.getData();
                if (value == null || value.length() > 12000) return;
                try {
                    JSONObject request = new JSONObject(value);
                    String id = request.getString("id");
                    if (!id.matches("[0-9a-f]{32}")) return;
                    int generation = pageGeneration;
                    ENGINE_REQUESTS.execute(() -> {
                        String data = null;
                        try {
                            if (!vault) data=engine.request(request);
                            else if ("search".equals(request.optString("vault"))) data=ParserSearch.request(request);
                            else data=ProviderVault.process(request);
                        } catch (Exception unavailable) {}
                        final String result = data;
                        runOnUiThread(() -> {
                            if (view == web && generation == pageGeneration) {
                                try {
                                    reply.postMessage(new JSONObject().put("id", id)
                                        .put("data", result == null ? JSONObject.NULL : result).toString());
                                } catch (org.json.JSONException | IllegalStateException ignored) {}
                            }
                        });
                    });
                } catch (org.json.JSONException | java.util.concurrent.RejectedExecutionException ignored) {}
            });
    }

    private String home(){return bundled?StreamPolicy.NATIVE_HOME:StreamPolicy.HOME;}
    private WebResourceResponse artworkOrBundle(WebResourceRequest request){
        WebResourceResponse local=bundled?bundledResponse(getAssets(),request):null;
        return local!=null?local:posters.intercept(request);
    }

    private static final class NativeBundleWorker extends ServiceWorkerClient {
        private final android.content.res.AssetManager assets;
        private final PosterLoader posters;

        NativeBundleWorker(android.content.res.AssetManager assets,PosterLoader posters){
            this.assets=assets;
            this.posters=posters;
        }
        @Override public WebResourceResponse shouldInterceptRequest(WebResourceRequest request){
            WebResourceResponse local=bundledResponse(assets,request);
            return local!=null?local:posters.intercept(request);
        }
    }

    private static WebResourceResponse bundledResponse(android.content.res.AssetManager assets,WebResourceRequest request){
        String file=StreamPolicy.bundledAsset(request.getUrl().toString(),request.getMethod());
        if(file==null)return null;
        try{
            String type=file.endsWith(".html")?"text/html":file.endsWith(".png")?"image/png":
                file.endsWith(".webmanifest")?"application/manifest+json":"application/javascript";
            return new WebResourceResponse(type,file.endsWith(".png")?null:"UTF-8",200,"OK",
                Collections.singletonMap("Cache-Control","no-store"),assets.open("native-bundle/"+file));
        }catch(java.io.IOException e){return null;}
    }
    private String readPatch(String name){
        try(InputStream in=getAssets().open(name);ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] buf=new byte[4096];int n;while((n=in.read(buf))!=-1)out.write(buf,0,n);
            return new String(out.toByteArray(),StandardCharsets.UTF_8);
        }catch(Exception e){return null;}
    }
    private void handleNativeRoute(Uri uri){
        if(uri.getUserInfo()!=null||uri.getPort()!=-1||uri.getFragment()!=null||!(uri.getPath()==null||uri.getPath().isEmpty()))return;
        if("voice".equals(uri.getHost())&&uri.getQueryParameterNames().size()==1&&uri.getQueryParameters("id").size()==1){
            String id=uri.getQueryParameter("id");
            if(voiceRequest==0&&id!=null&&id.matches("[1-9][0-9]{0,8}")){
                voiceRequest=Integer.parseInt(id);voiceGeneration=pageGeneration;
                try{startActivityForResult(voiceIntent(),VOICE_REQUEST);}
                catch(android.content.ActivityNotFoundException|SecurityException unavailable){finishVoice(null);}
            }
            return;
        }
        if("media".equals(uri.getHost())&&uri.getQueryParameterNames().size()==1&&uri.getQueryParameters("id").size()==1){
            String id=uri.getQueryParameter("id");
            if(id!=null&&id.matches("[0-9a-f]{32}"))requestNativePlayback(id);
            return;
        }
        if("backup".equals(uri.getHost())&&uri.getQueryParameterNames().size()==1&&uri.getQueryParameters("id").size()==1){
            String id=uri.getQueryParameter("id");
            if(id!=null&&id.matches("[0-9a-f]{32}")&&backupRequest==null&&pendingBackup==null){
                backupRequest=id;backupGeneration=pageGeneration;
                readBackupChunk(id,pageGeneration,web.getUrl(),new StringBuilder());
            }
            return;
        }
        if("updates".equals(uri.getHost())&&uri.getQuery()==null){startActivity(new Intent(this,UpdateActivity.class));return;}
        if("journal".equals(uri.getHost())&&uri.getQuery()==null){deliverNativeJournal();return;}
        if("toolbar".equals(uri.getHost())&&uri.getQuery()==null){if(tv)showTests();else sample.requestFocus();return;}
        if("play".equals(uri.getHost())&&uri.getQueryParameterNames().size()==2&&uri.getQueryParameters("url").size()==1&&uri.getQueryParameters("format").size()==1){
            String safe=StreamPolicy.validatePlayback(uri.getQueryParameter("url"));
            if(safe==null){toast("Media3: адрес не разрешён. Используйте HTTPS-видео или локальный TorrServer.");return;}
            confirmPlayback(safe,StreamPolicy.normalizeFormat(uri.getQueryParameter("format")),false);
        }
    }
    private Intent voiceIntent(){
        return new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE,java.util.Locale.getDefault().toLanguageTag())
            .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS,1);
    }
    private void finishVoice(Intent result){
        int id=voiceRequest;voiceRequest=0;
        if(id==0||voiceGeneration!=pageGeneration||web==null||!StreamPolicy.trustedPage(web.getUrl()))return;
        String text="";
        if(result!=null){
            java.util.ArrayList<String> values=result.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            if(values!=null&&!values.isEmpty()&&values.get(0)!=null){
                String first=values.get(0);text=first.substring(0,Math.min(first.length(),200));
            }
        }
        web.evaluateJavascript("window.watchlistVoiceResult?.("+id+","+JSONObject.quote(text)+")",null);
    }
    private void readBackupChunk(String id,int generation,String page,StringBuilder text){
        if(!id.equals(backupRequest))return;
        if(web==null||generation!=pageGeneration||!page.equals(web.getUrl())||!StreamPolicy.trustedPage(page)){
            backupRequest=null;
            return;
        }
        web.evaluateJavascript("window.watchlistNativeReadBackup?.("+JSONObject.quote(id)+","+text.length()+")",value->{
            if(!id.equals(backupRequest))return;
            try{
                if(web==null||generation!=pageGeneration||!page.equals(web.getUrl()))throw new IllegalStateException();
                Object chunk=new org.json.JSONTokener(value==null?"null":value).nextValue();
                if(!(chunk instanceof String)||((String)chunk).length()>BACKUP_CHUNK||
                    text.length()+((String)chunk).length()>BACKUP_LIMIT)throw new IllegalArgumentException();
                text.append((String)chunk);
                if(((String)chunk).length()==BACKUP_CHUNK){readBackupChunk(id,generation,page,text);return;}
                JSONObject data=new JSONObject(text.toString());
                String format=data.optString("format"),filename;
                if("watchlist-full-backup".equals(format)&&data.optInt("formatVersion")==1&&
                    data.optJSONObject("state")!=null&&!data.has("tmdbToken")){
                    filename="watchlist-backup.json";
                }else if("watchlist-device-preferences".equals(format)&&data.optInt("version")==1&&text.length()<=32768){
                    filename="watchlist-device-preferences.json";
                }else throw new IllegalArgumentException();
                byte[] encoded=text.toString().getBytes(StandardCharsets.UTF_8);
                if(encoded.length>BACKUP_LIMIT){
                    backupRequest=null;
                    web.evaluateJavascript("window.watchlistNativeFinishBackup?.("+JSONObject.quote(id)+")",null);
                    toast("Копия слишком большая для экспорта в Android. Используйте браузерную версию.");
                    return;
                }
                pendingBackup=encoded;
                backupRequest=null;
                web.evaluateJavascript("window.watchlistNativeFinishBackup?.("+JSONObject.quote(id)+")",null);
                Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("application/json").putExtra(Intent.EXTRA_TITLE,filename);
                startActivityForResult(intent,SAVE_BACKUP_REQUEST);
            }catch(Exception invalid){
                backupRequest=null;pendingBackup=null;
                if(web!=null&&generation==pageGeneration)web.evaluateJavascript("window.watchlistNativeFinishBackup?.("+JSONObject.quote(id)+")",null);
                toast("Не удалось подготовить копию без токенов.");
            }
        });
    }
    private void requestNativePlayback(String id){
        if(nativeRequest!=null||handoff||isFinishing())return;
        final int generation=pageGeneration;
        final String page=web.getUrl();
        web.evaluateJavascript("window.watchlistNativeTake && window.watchlistNativeTake("+JSONObject.quote(id)+")",value->{
            if(web==null||nativeRequest!=null||pageGeneration!=generation||!page.equals(web.getUrl())||
                !StreamPolicy.trustedPage(page)||isFinishing())return;
            try{
                if(value==null||value.length()>12000)throw new IllegalArgumentException();
                JSONObject data=new JSONObject(value);
                String valid=StreamPolicy.validatePlayback(data.optString("url"));
                if (valid == null || StreamPolicy.embeddedPath(valid) != null &&
                        (!engineBridge || !"index.html".equals(StreamPolicy.bundledAsset(page, "GET")))) {
                    throw new IllegalArgumentException();
                }
                long position=data.optLong("positionMs",0);
                if(position<0||position>604800000L)throw new IllegalArgumentException();
                String title=data.optString("title"),label=data.optString("label");
                if(title.length()>350||label.length()>350)throw new IllegalArgumentException();
                Intent i=new Intent(this,PlayerActivity.class);
                i.putExtra("playbackId",id).putExtra("refreshOnRetry",data.optBoolean("refreshOnRetry"));
                i.putExtra("stream",valid);i.putExtra("format",StreamPolicy.normalizeFormat(data.optString("format")));
                i.putExtra("title",title);i.putExtra("label",label);i.putExtra("positionMs",position);i.putExtra("tv",tv);i.putExtra("nativeOffer",true);
                JSONObject segments=data.optJSONObject("segments");
                if (segments!=null&&bundled&&"index.html".equals(StreamPolicy.bundledAsset(page,"GET"))&&
                    StreamPolicy.embeddedPath(valid)==null) i.putExtra("segments",segments.toString());
                for(String action:new String[]{"previous","next","autoNext"})i.putExtra(action,data.optBoolean(action));
                JSONObject checkpoint=PlaybackJournal.request(data);
                if(checkpoint!=null){
                    i.putExtra("checkpoint",checkpoint.toString());i.putExtra("checkpointSession",id);
                    i.putExtra("restart",data.optBoolean("restart"));
                }
                nativeRequest=id;nativeGeneration=generation;nativeOwner=new WeakReference<>(this);
                startActivityForResult(i,PLAYBACK_REQUEST);
            }catch(Exception e){nativeRequest=null;replyNativePlayback(id,"{\"fallback\":true}");}
        });
    }
    static void exchangePlaybackRemote(String id,JSONObject snapshot,JSONObject receipt,ValueCallback<JSONObject> reply){
        MainActivity owner=nativeOwner.get();
        if(owner==null||!owner.nativePage(id)){reply.onReceiveValue(null);return;}
        owner.web.evaluateJavascript("window.watchlistNativePoll?.("+JSONObject.quote(id)+","+snapshot+","+receipt+")",value->{
            if(!owner.nativePage(id)||value==null||value.length()>1024){reply.onReceiveValue(null);return;}
            JSONObject command=null;
            try{if(value.startsWith("{"))command=new JSONObject(value);}catch(org.json.JSONException ignored){}
            reply.onReceiveValue(command);
        });
    }
    private boolean nativePage(String id){
        return id!=null&&id.equals(nativeRequest)&&nativeGeneration==pageGeneration&&web!=null&&
            !isFinishing()&&StreamPolicy.trustedPage(web.getUrl());
    }
    private boolean sameJournalPage(int generation) {
        return web!=null&&generation==pageGeneration&&StreamPolicy.trustedPage(web.getUrl());
    }
    private void deliverNativeJournal(){
        if(journalInFlight||web==null||!StreamPolicy.trustedPage(web.getUrl()))return;
        final int generation=pageGeneration;
        journalInFlight=true;
        web.evaluateJavascript("window.watchlistNativeJournalOwner?.() ?? null",value->{
            if(!sameJournalPage(generation))return;
            try {
                Object ownerValue=new org.json.JSONTokener(value).nextValue();
                if(!(ownerValue instanceof String)||!PlaybackJournal.isOwner((String)ownerValue)){journalInFlight=false;return;}
                String owner=(String)ownerValue;
                org.json.JSONArray entries=playbackJournal.pending(owner);
                if(entries.length()==0){journalInFlight=false;return;}
                web.evaluateJavascript("window.watchlistNativeApplyCheckpoints?.("+entries.toString()+") ?? []",reply->{
                    if(!sameJournalPage(generation))return;
                    journalInFlight=false;
                    try{playbackJournal.acknowledge(owner,new org.json.JSONArray(reply));}catch(org.json.JSONException ignored){}
                });
            }catch(Exception ignored){journalInFlight=false;}
        });
    }
    private void replyNativePlayback(String id,String json){
        if(web!=null&&StreamPolicy.trustedPage(web.getUrl()))web.evaluateJavascript(
            "window.watchlistNativeReply && window.watchlistNativeReply("+JSONObject.quote(id)+","+json+")",null);
    }
    @Override protected void onActivityResult(int requestCode,int resultCode,Intent result){
        super.onActivityResult(requestCode,resultCode,result);
        if(requestCode==VOICE_REQUEST){finishVoice(resultCode==RESULT_OK?result:null);return;}
        if(requestCode==SAVE_BACKUP_REQUEST){
            byte[] data=pendingBackup;pendingBackup=null;
            Uri uri=resultCode==RESULT_OK&&result!=null?result.getData():null;
            if(data!=null&&backupGeneration==pageGeneration&&uri!=null&&"content".equals(uri.getScheme())&&
                uri.getAuthority()!=null&&!getPackageName().concat(".updates").equals(uri.getAuthority())){
                new Thread(()->{
                    boolean saved=false;
                    try(java.io.OutputStream output=getContentResolver().openOutputStream(uri,"wt")){
                        if(output!=null){output.write(data);output.flush();saved=true;}
                    }catch(Exception ignored){saved=false;}
                    final boolean written=saved;
                    runOnUiThread(()->{if(!isDestroyed())toast(written?"Копия сохранена.":"Не удалось записать копию.");});
                },"watchlist-backup-export").start();
            }
            return;
        }
        if(requestCode==PICK_DOCUMENT_REQUEST){
            Uri selected=resultCode==RESULT_OK&&result!=null?result.getData():null;
            finishDocumentSelection(selected);
            return;
        }
        if(requestCode!=PLAYBACK_REQUEST||nativeRequest==null)return;
        String id=nativeRequest;nativeRequest=null;
        if(nativeOwner.get()==this)nativeOwner.clear();
        if(nativeGeneration!=pageGeneration)return;
        try{
            JSONObject reply=new JSONObject();
            if(resultCode==RESULT_OK&&result!=null){
                reply.put("ready",result.getBooleanExtra("ready",false));
                reply.put("ended",result.getBooleanExtra("ended",false));
                reply.put("journaled",result.getBooleanExtra("journaled",false));
                reply.put("fallback",result.getBooleanExtra("fallback",false));
                reply.put("episodeAction",result.getStringExtra("episodeAction"));
                int receiptSeq=result.getIntExtra("receiptSeq",0);
                if(receiptSeq>0)reply.put("receipt",new JSONObject().put("seq",receiptSeq).put("result","applied"));
                reply.put("positionMs",result.getLongExtra("positionMs",0));
                reply.put("durationMs",result.getLongExtra("durationMs",0));
            }
            replyNativePlayback(id,reply.toString());
            deliverNativeJournal();
        }catch(org.json.JSONException e){replyNativePlayback(id,"{}");}
    }
    private void finishDocumentSelection(Uri uri){
        ValueCallback<Uri[]> callback=documentCallback;
        documentCallback=null;
        if(callback==null)return;
        boolean allowed=uri!=null&&"content".equals(uri.getScheme())&&
            uri.getAuthority()!=null&&!getPackageName().concat(".updates").equals(uri.getAuthority())&&
            documentGeneration==pageGeneration&&web!=null&&StreamPolicy.trustedPage(web.getUrl());
        callback.onReceiveValue(allowed?new Uri[]{uri}:null);
    }
    @Override public boolean dispatchKeyEvent(KeyEvent event){
        if(tv&&event.getAction()==KeyEvent.ACTION_DOWN&&event.getKeyCode()==KeyEvent.KEYCODE_DPAD_DOWN&&(getCurrentFocus()==sample||getCurrentFocus()==reload)){
            web.requestFocus();if(StreamPolicy.trustedPage(web.getUrl()))web.evaluateJavascript("window.__watchlist27FocusHeader && window.__watchlist27FocusHeader()",null);return true;
        }
        return super.dispatchKeyEvent(event);
    }
    private void styleToolbarButton(Button button){
        StateListDrawable states=new StateListDrawable();
        states.addState(new int[]{android.R.attr.state_focused},toolbarShape(0xFF394552,0xFFFFDB66));
        states.addState(new int[]{android.R.attr.state_pressed},toolbarShape(0xFF394552,0xFFFFDB66));
        states.addState(new int[]{},toolbarShape(0xFF202B36,0xFF607080));
        button.setBackground(states);button.setTextColor(Color.WHITE);
        button.setPadding(dp(12),dp(4),dp(12),dp(4));
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-2,-2);lp.setMargins(dp(4),dp(4),dp(4),dp(4));button.setLayoutParams(lp);
    }
    private GradientDrawable toolbarShape(int color,int stroke){GradientDrawable shape=new GradientDrawable();shape.setColor(color);shape.setCornerRadius(dp(6));shape.setStroke(dp(2),stroke);return shape;}
    private int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
    private void toast(String text){Toast.makeText(this,text,Toast.LENGTH_LONG).show();}
    private void showTests(){
        String[] choices={"Встроенный MP4 · без интернета","HTTPS MP4 · Big Buck Bunny","HTTPS HLS · тест потока","TorrServer на телевизоре · Big Buck Bunny","Обновление APK (staging)","Диагностика сборки","Обновить веб-часть"};
        new AlertDialog.Builder(this).setTitle("Media3 и приложение").setItems(choices,(d,w)->{
            if(w==0)launch(null,"mp4",false,true);
            else if(w==1)confirmPlayback(MP4,"mp4",false);
            else if(w==2)confirmPlayback(HLS,"hls",false);
            else if(w==3)confirmPlayback(TORRENT,"auto",false);
            else if(w==4)startActivity(new Intent(this,UpdateActivity.class));
            else if(w==6)web.reload();
            else new AlertDialog.Builder(this).setTitle(stagingAppTitle()).setMessage("Android "+android.os.Build.VERSION.RELEASE+" · Android TV: "+(tv?"да":"нет")+"\nВеб-часть: "+(bundled&&"index.html".equals(StreamPolicy.bundledAsset(web.getUrl(),"GET"))?"встроенная в APK":"опубликованный STAGING")+"\nГотовность оболочки: "+(webReadyMs>=0?webReadyMs+" мс":"ожидание")+"\n"+posters.diagnostic()+"\nAndroid System WebView: "+webViewVersion()+"\nВеб-исправления: "+patchStatus+"\nMedia3: 1.5.1\nTorrServer: "+(engine==null?"транспорт WebView недоступен":engine.diagnostic())+"\nОбновить страницу — загрузка веб-части, не обновление APK.").setPositiveButton("OK",null).show();
        }).setNegativeButton("Назад",null).show();
    }
    private void confirmPlayback(String url,String format,boolean stopWebPlayer){
        String safe=StreamPolicy.validatePlayback(url);if(safe==null||StreamPolicy.embeddedPath(safe)!=null||handoff||isFinishing())return;
        handoff=true;
        String host=Uri.parse(safe).getHost();
        AlertDialog dialog=new AlertDialog.Builder(this).setTitle("Нативный плеер Watchlist")
            .setMessage("Открыть видео через Media3?\nИсточник: "+host+"\nПозиция пока не синхронизируется с сайтом.")
            .setNegativeButton("Отмена",null).setPositiveButton("Смотреть",(d,w)->launch(safe,format,stopWebPlayer,false)).create();
        dialog.setOnDismissListener(d->handoff=false);dialog.show();
    }
    private void launch(String safe,String format,boolean stopWebPlayer,boolean builtIn){
        if(stopWebPlayer&&StreamPolicy.trustedPage(web.getUrl()))web.evaluateJavascript("if(typeof backFromPlayer==='function' && typeof currentView!=='undefined' && currentView==='player'){backFromPlayer();}",null);
        Intent i=new Intent(this,PlayerActivity.class);i.putExtra("stream",safe);i.putExtra("format",format);i.putExtra("builtIn",builtIn);i.putExtra("tv",tv);startActivity(i);
    }
    @Override public void onBackPressed(){
        if(web!=null&&StreamPolicy.trustedPage(web.getUrl()))web.evaluateJavascript("window.__watchlist27Back ? window.__watchlist27Back() : false",result->{if(!"true".equals(result))backDefault();});else backDefault();
    }
    private void backDefault(){if(web!=null&&web.canGoBack())web.goBack();else super.onBackPressed();}
    @Override protected void onSaveInstanceState(Bundle out){super.onSaveInstanceState(out);if(web!=null)web.saveState(out);out.putString("nativeRequest",nativeRequest);out.putInt("nativeGeneration",nativeGeneration);}
    @Override protected void onPause(){super.onPause();if(web!=null)web.onPause();}
    @Override protected void onResume(){super.onResume();if(web!=null)web.onResume();deliverNativeJournal();}
    @Override public void onTrimMemory(int level){
        super.onTrimMemory(level);
        if(posters!=null&&(level==android.content.ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL||
            level>=android.content.ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN))posters.clear();
    }
    @Override protected void onDestroy(){if(posters!=null)posters.close();if(nativeOwner.get()==this)nativeOwner.clear();backupRequest=null;pendingBackup=null;finishDocumentSelection(null);if(web!=null){web.stopLoading();web.destroy();web=null;}super.onDestroy();}
}
