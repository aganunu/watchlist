package io.github.aganunu.watchlistnative;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.media3.common.MediaItem;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.Format;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.C;
import androidx.media3.common.Tracks;
import androidx.media3.common.MimeTypes;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.RawResourceDataSource;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.ui.PlayerView;
import androidx.media3.ui.AspectRatioFrameLayout;
import androidx.media3.common.TrackSelectionOverride;
import org.json.JSONObject;
import org.json.JSONException;
import java.util.ArrayList;
import java.util.LinkedHashMap;

@UnstableApi
public final class PlayerActivity extends Activity {
    private ExoPlayer player;
    private PlayerView view;
    private TextView status;
    private Button retry, back, webFallback, otherTorrent, previousEpisode, nextEpisode, videoOptions;
    private boolean hasPrevious,hasNext,autoNext,returning;
    private LinearLayout top;
    private boolean controllerVisible;
    private final java.util.Map<Integer,Long> consumedTransportKeys=new java.util.HashMap<>();
    private String stream, format;
    private boolean builtIn, tv;
    private long position, lastDuration;
    private boolean ready, ended, deliberate, journaled;
    private long lastJournalWrite;
    private PlaybackJournal playbackJournal;
    private org.json.JSONObject journalTarget;
    private String journalSession;
    private String mediaTitle, mediaLabel, playbackId;
    private boolean remoteActive, remoteBusy;
    private int remoteEpoch, remoteSeq, awaitingPlay, terminalSequence;
    private long playDeadline,retryAvailableAt;
    private long rateLimitWaitUntil,sleepDeadline;
    private int mediaGeneration;
    private JSONObject remoteReceipt;
    private JSONObject skipSegments;

    private boolean playWhenReady=true, failed, attemptReady;
    private final NativePlaybackPolicy.BufferMonitor bufferMonitor=new NativePlaybackPolicy.BufferMonitor();
    private final Handler handler=new Handler(Looper.getMainLooper());
    private final Runnable tick=new Runnable(){@Override public void run(){
        if(player==null)return;
        checkpoint(false);
        writeJournal(false);
        long clock=android.os.SystemClock.elapsedRealtime();
        if(NativePlaybackPolicy.sleepExpired(sleepDeadline,clock)){
            sleepDeadline=0;
            player.pause();
            finishWithProgress();
            return;
        }
        if(rateLimitWaitUntil>clock&&!failed){
            status.setText("Источник ограничил запросы · повтор через "+((rateLimitWaitUntil-clock+999)/1000)+" с");
        }else if(!failed && player.getPlaybackState()==Player.STATE_BUFFERING){
            long at=player.getCurrentPosition(), buffered=player.getBufferedPosition();
            long seconds=bufferMonitor.bufferSeconds(at,buffered);
            boolean stalled=bufferMonitor.observe(android.os.SystemClock.elapsedRealtime(),at,buffered);
            status.setText(stalled?"Буфер не продвигается · "+seconds+" с. Можно повторить.":"Media3 · подготовка видео · буфер плеера: "+seconds+" с");
            boolean takeFocus=PlayerOverlayPolicy.focusStallActions(tv,stalled,retry.isShown(),controllerVisible);
            boolean actionFocused=retry.hasFocus()||otherTorrent.hasFocus();
            retry.setVisibility(stalled?View.VISIBLE:View.GONE);
            status.setVisibility(View.VISIBLE);
            updateOverlay();
            if(actionFocused&&!stalled)view.requestFocus();
            if(takeFocus&&retry.isShown()&&!top.hasFocus())focusStallAction();
        }
        if(failed)updateRetryButton(clock);
        if(controllerVisible&&ready&&!failed&&player.getPlaybackState()==Player.STATE_READY)updatePlayingSummary();
        pollPlaybackRemote();
        handler.postDelayed(this,1000);
    }};
    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        builtIn=getIntent().getBooleanExtra("builtIn",false);
        tv=getIntent().getBooleanExtra("tv",false);
        hasPrevious=getIntent().getBooleanExtra("previous",false);
        hasNext=getIntent().getBooleanExtra("next",false);
        autoNext=getIntent().getBooleanExtra("autoNext",false);
        format=StreamPolicy.normalizeFormat(getIntent().getStringExtra("format"));
        stream=builtIn?RawResourceDataSource.buildRawResourceUri(R.raw.watchlist_test).toString():StreamPolicy.validatePlayback(getIntent().getStringExtra("stream"));
        if(stream==null){finish();return;}
        position = Math.max(0,getIntent().getLongExtra("positionMs",0));
        playbackJournal=new PlaybackJournal(this);
        journalSession=getIntent().getStringExtra("checkpointSession");
        playbackId=getIntent().getStringExtra("playbackId");
        try{
            String raw=getIntent().getStringExtra("checkpoint");
            if(raw!=null)journalTarget=PlaybackJournal.request(new org.json.JSONObject(raw));
        }catch(org.json.JSONException ignored){}
        try{
            String raw=getIntent().getStringExtra("segments");
            if(raw!=null&&raw.length()<256)skipSegments=new JSONObject(raw);
        }catch(JSONException ignored){}
        deliberate=getIntent().getBooleanExtra("restart",false);
        mediaTitle=getIntent().getStringExtra("title");
        mediaLabel=getIntent().getStringExtra("label");
        if(state!=null){
            position=state.getLong("position");playWhenReady=state.getBoolean("playWhenReady",true);
            ready=state.getBoolean("ready");ended=state.getBoolean("ended");lastDuration=state.getLong("duration");
            deliberate=state.getBoolean("deliberate",deliberate);journaled=state.getBoolean("journaled");
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        FrameLayout root=new FrameLayout(this);root.setBackgroundColor(Color.BLACK);
        view=new PlayerView(this);view.setUseController(true);view.setControllerAutoShow(!tv);view.setControllerShowTimeoutMs(5000);view.setShowSubtitleButton(false);
        root.addView(view,new FrameLayout.LayoutParams(-1,-1));
        top=new LinearLayout(this);top.setGravity(Gravity.CENTER_VERTICAL);top.setBackgroundColor(0xB010151A);
        back=new Button(this);back.setText("Назад");back.setOnClickListener(v->finishWithProgress());top.addView(back);
        status=new TextView(this);status.setTextColor(Color.WHITE);status.setMaxLines(3);status.setEllipsize(android.text.TextUtils.TruncateAt.END);status.setText("Media3 · подключение");status.setPadding(12,0,12,0);top.addView(status,new LinearLayout.LayoutParams(0,-2,1));
        retry=new Button(this);retry.setText("Повторить");retry.setVisibility(View.GONE);retry.setOnClickListener(v->{
            if(android.os.SystemClock.elapsedRealtime()<retryAvailableAt)return;
            if(getIntent().getBooleanExtra("refreshOnRetry",false)){finishPlayback(false,"refresh");return;}
            release();initialize();
        });top.addView(retry);
        otherTorrent=new Button(this);otherTorrent.setText("Другая раздача");otherTorrent.setVisibility(View.GONE);
        otherTorrent.setOnClickListener(v->{if(otherTorrent.isShown())finishPlayback(false,"otherTorrent");});
        top.addView(otherTorrent);
        webFallback=new Button(this);webFallback.setText("Веб-плеер");webFallback.setVisibility(View.GONE);
        webFallback.setOnClickListener(v->finishPlayback(true));top.addView(webFallback);
        previousEpisode=new Button(this);previousEpisode.setText("← Серия");previousEpisode.setContentDescription("Предыдущая серия");
        previousEpisode.setOnClickListener(v->finishPlayback(false,"previous"));top.addView(previousEpisode);
        nextEpisode=new Button(this);nextEpisode.setText("Серия →");nextEpisode.setContentDescription("Следующая серия");
        nextEpisode.setOnClickListener(v->finishPlayback(false,"next"));top.addView(nextEpisode);
        videoOptions=new Button(this);videoOptions.setText("Видео");videoOptions.setOnClickListener(v->openVideoOptions());top.addView(videoOptions);
        view.setResizeMode(playbackSettings().getBoolean("zoom",false)?AspectRatioFrameLayout.RESIZE_MODE_ZOOM:AspectRatioFrameLayout.RESIZE_MODE_FIT);
        if(view.getSubtitleView()!=null)view.getSubtitleView().setFractionalTextSize(playbackSettings().getFloat("subtitleSize",.0533f));
        FrameLayout.LayoutParams lp=new FrameLayout.LayoutParams(-1,-2,Gravity.TOP);root.addView(top,lp);
        controllerVisible=view.isControllerFullyVisible();
        updateOverlay();
        setContentView(root);
        view.setControllerVisibilityListener((PlayerView.ControllerVisibilityListener) visibility->{
            controllerVisible=visibility==View.VISIBLE;
            updateOverlay();
        });
        updateOverlay();view.requestFocus();
    }
    // TV uses the hardware Back key; the extra Back button is error-only.
    // Never let a stale Media3 visibility callback put it on top of normal video.
    private void updateRetryButton(long clock){
        long wait=Math.max(0,retryAvailableAt-clock);
        retry.setEnabled(wait==0);
        retry.setText(wait==0?"Повторить":wait<=99_000?"Через "+((wait-1)/1000+1)+" с":"Подождите");
    }
    private boolean focusStallAction(){
        return (otherTorrent.isShown()&&otherTorrent.requestFocus())||(retry.isEnabled()&&retry.requestFocus());
    }
    private void updatePlayingSummary(){
        if(player==null||status==null)return;
        long at=player.getCurrentPosition(),duration=player.getDuration();
        String heading=mediaTitle;
        if(mediaLabel!=null&&!mediaLabel.isEmpty())heading+=" · "+mediaLabel;
        Format video=player.getVideoFormat();
        ArrayList<String> info=new ArrayList<>();
        if(video!=null&&video.width>0&&video.height>0)info.add(video.width+" × "+video.height);
        if(video!=null&&video.bitrate>0)info.add(Math.round(video.bitrate/1000f)+" кбит/с");
        info.add("Буфер "+bufferMonitor.bufferSeconds(at,player.getBufferedPosition())+" с");
        long seconds=NativePlaybackPolicy.remainingWallSeconds(at,duration,player.getPlaybackParameters().speed);
        if(seconds>0){
            String finish=android.text.format.DateFormat.getTimeFormat(this).format(
                new java.util.Date(System.currentTimeMillis()+seconds*1000));
            info.add("Окончание ≈ "+finish);
        }
        status.setText(heading+"\n"+String.join(" · ",info));
        status.setVisibility(View.VISIBLE);
    }
    private void updateOverlay(){
        if (android.os.Build.VERSION.SDK_INT >= 26 && isInPictureInPictureMode()) {
            top.setVisibility(View.GONE);
            return;
        }
        if(top==null)return;
        boolean showBack=PlayerOverlayPolicy.showBack(tv,controllerVisible,failed);
        View focused=top.findFocus();
        back.setVisibility(showBack?View.VISIBLE:View.GONE);
        if(ready&&!failed&&!ended&&player!=null&&player.getPlaybackState()==Player.STATE_READY){
            if(controllerVisible)updatePlayingSummary();else status.setVisibility(View.INVISIBLE);
        }
        boolean switchTorrent=NativePlaybackPolicy.offerTorrentChoice(getIntent().getBooleanExtra("nativeOffer",false),
            embeddedEngine!=null||StreamPolicy.validate(stream)!=null,ended,failed,retry.getVisibility()==View.VISIBLE);
        otherTorrent.setVisibility(switchTorrent?View.VISIBLE:View.GONE);
        boolean showEpisode=(controllerVisible||ended)&&!switchTorrent;
        boolean showOptions=controllerVisible&&ready&&!failed;
        videoOptions.setVisibility(showOptions?View.VISIBLE:View.GONE);
        previousEpisode.setVisibility(showEpisode&&hasPrevious?View.VISIBLE:View.GONE);
        nextEpisode.setVisibility(showEpisode&&hasNext?View.VISIBLE:View.GONE);
        top.setVisibility(PlayerOverlayPolicy.showTop(tv,controllerVisible,failed,status.getVisibility()==View.VISIBLE)||
            showOptions||showEpisode&&(hasNext||hasPrevious)?View.VISIBLE:View.GONE);
        if(focused!=null&&!focused.isShown())view.requestFocus();
    }
    private void trace(String stage){
        if((getApplicationInfo().flags&android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE)==0)return;
        long duration=player==null?-1:player.getDuration();
        long current=player==null?-1:player.getCurrentPosition();
        android.util.Log.d("WatchlistPlayback",stage+" posMs="+current+" durationMs="+duration);
    }
    private void initialize(){
        if(player!=null || stream==null)return;
        failed=false;attemptReady=false;bufferMonitor.reset();retry.setVisibility(View.GONE);webFallback.setVisibility(View.GONE);status.setVisibility(View.VISIBLE);status.setText(builtIn?"Media3 · встроенный MP4":embeddedEngine!=null?"Media3 · встроенный TorrServer":StreamPolicy.validate(stream)!=null?"Media3 · локальный TorrServer":"Media3 · HTTPS");updateOverlay();
        final int generation=++mediaGeneration;
        final NativePlaybackPolicy.ResourceLength size="hls".equals(format)?null:new NativePlaybackPolicy.ResourceLength();
        final NativePlaybackPolicy.RetryBudget budget=new NativePlaybackPolicy.RetryBudget();
        final TorrentMp4Index movieIndex=journalTarget==null||size==null?null:
            TorrentMp4Index.forTorrent(journalTarget.optString("owner")+"|"+journalTarget.optString("target"),stream);
        androidx.media3.datasource.DataSource.Factory data = builtIn ?
            new DefaultDataSource.Factory(this) : () -> new ScopedMediaDataSource(embeddedEngine,stream,size,budget,movieIndex,delay->handler.post(()->{
                if(generation!=mediaGeneration||player==null||failed||returning)return;
                rateLimitWaitUntil=android.os.SystemClock.elapsedRealtime()+delay;
                trace("rate-limit retryMs="+delay);
            }),message->handler.post(()->{if(generation==mediaGeneration)trace(message);}));
        rateLimitWaitUntil=0;retryAvailableAt=0;updateRetryButton(0);
        DefaultMediaSourceFactory mediaFactory=new DefaultMediaSourceFactory(data).setLoadErrorHandlingPolicy(
            new androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy(){
                @Override public long getRetryDelayMsFor(LoadErrorInfo info){
                    ScopedMediaDataSource.Failure failure=transportFailure(info.exception);
                    if(failure!=null&&(failure.http==429||movieIndex!=null&&
                        NativePlaybackPolicy.stopTransportRetry(failure.kind,failure.http)))return C.TIME_UNSET;
                    return super.getRetryDelayMsFor(info);
                }
            });
        long seekStep=NativePlaybackPolicy.seekStepSeconds(playbackSettings().getInt("seekStep",5))*1000L;
        // Only fall back when a decoder cannot initialize. Never loop on a mid-stream failure.
        androidx.media3.exoplayer.DefaultRenderersFactory renderers =
            new androidx.media3.exoplayer.DefaultRenderersFactory(this).setEnableDecoderFallback(true);
        player=new ExoPlayer.Builder(this,renderers).setSeekBackIncrementMs(seekStep).setSeekForwardIncrementMs(seekStep)
            .setMediaSourceFactory(mediaFactory)
            .setAudioAttributes(AudioAttributes.DEFAULT,true).setHandleAudioBecomingNoisy(true).build();
        String preferred=playbackSettings().getString("audioLanguage",null);
        String subtitles=playbackSettings().getString("subtitleLanguage","");
        player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
            .setMaxVideoSize(Integer.MAX_VALUE,NativePlaybackPolicy.maxHeight(playbackSettings().getInt("qualityCap",0)))
            .setPreferredAudioLanguage(preferred)
            .setPreferredTextLanguage(subtitles.isEmpty()||"off".equals(subtitles)?null:subtitles)
            .setTrackTypeDisabled(C.TRACK_TYPE_TEXT,"off".equals(subtitles)).build());
        player.setVideoChangeFrameRateStrategy(frameRateStrategy());
        player.setPlaybackSpeed(playbackSettings().getFloat("speed",1f));
        view.setPlayer(player);
        trace("source="+(builtIn?"bundled":embeddedEngine!=null?"embedded-torrserver":StreamPolicy.validate(stream)!=null?"torrserver":"https")
            +" target="+(journalTarget==null?"none":"verified")+" format="+
            ("hls".equals(format)||"mp4".equals(format)||"webm".equals(format)?format:"auto"));
        player.addListener(new Player.Listener(){
            @Override public void onRenderedFirstFrame(){
                if(generation!=mediaGeneration)return;
                trace("first-frame");
                if(!failed&&movieIndex!=null&&movieIndex.rendered(android.os.SystemClock.elapsedRealtime()))
                    trace("mp4-index stored");
            }
            @Override public void onPlaybackStateChanged(int state){
                if(failed)return;
                trace("state="+state);
                if(state==Player.STATE_READY){rateLimitWaitUntil=0;ready=true;attemptReady=true;bufferMonitor.reset();checkpoint(false);if(deliberate)writeJournal(true);status.setVisibility(View.INVISIBLE);retry.setVisibility(View.GONE);}
                else if(state==Player.STATE_BUFFERING){bufferMonitor.reset();retry.setVisibility(View.GONE);status.setVisibility(View.VISIBLE);status.setText("Media3 · подготовка видео…");}
                else if(state==Player.STATE_ENDED){bufferMonitor.reset();retry.setVisibility(View.GONE);ended=true;checkpoint(false);writeJournal(true);status.setVisibility(View.VISIBLE);status.setText("Просмотр завершён");if(hasNext&&autoNext)finishPlayback(false,"continue");}
                updateOverlay();
            }
            @Override public void onTracksChanged(Tracks tracks){
                trace("tracks video="+tracks.isTypeSelected(C.TRACK_TYPE_VIDEO)+" audio="+tracks.isTypeSelected(C.TRACK_TYPE_AUDIO));
                view.setShowSubtitleButton(tracks.isTypeSupported(C.TRACK_TYPE_TEXT));
            }
            @Override public void onIsPlayingChanged(boolean playing){if(!playing){checkpoint(false);writeJournal(true);}}
            @Override public void onPositionDiscontinuity(Player.PositionInfo oldPosition, Player.PositionInfo newPosition,int reason){
                if(reason==Player.DISCONTINUITY_REASON_SEEK){trace("seek");ended=false;deliberate=true;checkpoint(true);writeJournal(true);}
            }
            @Override public void onPlayerError(PlaybackException error){
                if(movieIndex!=null)movieIndex.invalidate();
                trace("error="+error.errorCode);
                ScopedMediaDataSource.Failure failure=transportFailure(error);
                if(failure!=null&&failure.http==429){
                    long now=android.os.SystemClock.elapsedRealtime();
                    retryAvailableAt=now+Math.min(Long.MAX_VALUE-now,Math.max(2000,failure.retryAfterMs));
                    updateRetryButton(now);
                }
                checkpoint(false);writeJournal(true);failed=true;status.setVisibility(View.VISIBLE);status.setText("Источник: "+(builtIn?"встроенное видео":embeddedEngine!=null?"встроенный TorrServer":StreamPolicy.validate(stream)!=null?"TorrServer":String.valueOf(android.net.Uri.parse(stream).getHost()))+"\nОшибка Media3: "+error.getErrorCodeName()+" ("+error.errorCode+")\n"+playbackErrorAdvice(error));retry.setVisibility(View.VISIBLE);if(embeddedEngine==null&&(failure==null||failure.http!=429)&&getIntent().getBooleanExtra("nativeOffer",false)
                        &&!String.valueOf(android.net.Uri.parse(stream).getLastPathSegment()).toLowerCase(java.util.Locale.ROOT).endsWith(".avi"))
                    webFallback.setVisibility(View.VISIBLE);
                updateOverlay();
                if(otherTorrent.isShown()&&error.getErrorCodeName().startsWith("ERROR_CODE_DECOD"))otherTorrent.requestFocus();
                else retry.requestFocus();
            }
        });
        MediaItem.Builder media=new MediaItem.Builder().setUri(stream).setMediaMetadata(new MediaMetadata.Builder().setTitle(mediaTitle).setSubtitle(mediaLabel).build());
        if("hls".equals(format))media.setMimeType(MimeTypes.APPLICATION_M3U8);
        else if("mp4".equals(format))media.setMimeType(MimeTypes.VIDEO_MP4);
        else if("webm".equals(format))media.setMimeType(MimeTypes.VIDEO_WEBM);
        player.setMediaItem(media.build(),position);player.setPlayWhenReady(playWhenReady);player.prepare();view.showController();handler.post(tick);
    }
    @Override public boolean dispatchKeyEvent(KeyEvent event){
        int key=event.getKeyCode();
        if(event.getAction()==KeyEvent.ACTION_UP&&consumedTransportKeys.remove(key)!=null)return true;
        if(event.getAction()!=KeyEvent.ACTION_DOWN||player==null||failed||returning)return super.dispatchKeyEvent(event);
        // Media3 can keep focus on its full-screen surface while a torrent is stalled.
        if(tv&&key==KeyEvent.KEYCODE_DPAD_UP&&retry.isShown()&&!top.hasFocus()&&focusStallAction())return true;
        boolean hiddenDpad=PlayerOverlayPolicy.useTransportKeys(tv,controllerVisible,top.hasFocus());
        int command=key==KeyEvent.KEYCODE_MEDIA_REWIND||hiddenDpad&&key==KeyEvent.KEYCODE_DPAD_LEFT?
            Player.COMMAND_SEEK_BACK:key==KeyEvent.KEYCODE_MEDIA_FAST_FORWARD||hiddenDpad&&key==KeyEvent.KEYCODE_DPAD_RIGHT?
            Player.COMMAND_SEEK_FORWARD:hiddenDpad&&(key==KeyEvent.KEYCODE_DPAD_CENTER||key==KeyEvent.KEYCODE_ENTER)?
            Player.COMMAND_PLAY_PAUSE:Player.COMMAND_INVALID;
        Long last=consumedTransportKeys.get(key);
        long now=event.getEventTime();
        if(event.getRepeatCount()==0){
            consumedTransportKeys.remove(key);
            if(!player.isCommandAvailable(command))return super.dispatchKeyEvent(event);
            consumedTransportKeys.put(key,now);
            if(command==Player.COMMAND_SEEK_BACK)player.seekBack();
            else if(command==Player.COMMAND_SEEK_FORWARD)player.seekForward();
            else{player.setPlayWhenReady(!player.getPlayWhenReady());view.showController();}
            return true;
        }
        if(last==null)return super.dispatchKeyEvent(event);
        boolean back=command==Player.COMMAND_SEEK_BACK;
        if((back||command==Player.COMMAND_SEEK_FORWARD)&&player.isCommandAvailable(command)&&
                player.isCommandAvailable(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)&&player.getDuration()>0){
            long multiplier=NativePlaybackPolicy.seekRepeatMultiplier(now-event.getDownTime(),now-last);
            if(multiplier>0){
                consumedTransportKeys.put(key,now);
                long step=multiplier*(back?player.getSeekBackIncrement():player.getSeekForwardIncrement());
                long at=player.getCurrentPosition();
                long requested=Math.max(0,Math.min(player.getDuration(),at+(back?-step:step)));
                if(requested!=at)player.seekTo(requested);
            }
        }
        return true;
    }
    private android.content.SharedPreferences playbackSettings(){return getSharedPreferences("native_player_preferences",MODE_PRIVATE);}
    private int frameRateStrategy() {
        return playbackSettings().getBoolean("matchFrameRate", true)
            ? C.VIDEO_CHANGE_FRAME_RATE_STRATEGY_ONLY_IF_SEAMLESS : C.VIDEO_CHANGE_FRAME_RATE_STRATEGY_OFF;
    }

    private boolean allowsPictureInPicture(ExoPlayer media) {
        return android.os.Build.VERSION.SDK_INT >= 26 && !tv && media == player
            && media.getPlaybackState() == Player.STATE_READY && media.getCurrentTracks().isTypeSelected(C.TRACK_TYPE_VIDEO)
            && getPackageManager().hasSystemFeature(android.content.pm.PackageManager.FEATURE_PICTURE_IN_PICTURE);
    }

    private void enterPictureInPicture(ExoPlayer media) {
        if (android.os.Build.VERSION.SDK_INT < 26 || !allowsPictureInPicture(media)) return;
        Format video = media.getVideoFormat();
        android.util.Rational aspect = new android.util.Rational(16, 9);
        if (video != null && video.width > 0 && video.height > 0) {
            double ratio = (double) video.width / video.height;
            if (ratio >= 1.0 / 2.39 && ratio <= 2.39) aspect = new android.util.Rational(video.width, video.height);
        }
        try {
            enterPictureInPictureMode(new android.app.PictureInPictureParams.Builder().setAspectRatio(aspect).build());
        } catch (IllegalStateException unavailable) {
            status.setText("Режим «Картинка в картинке» сейчас недоступен.");
            status.setVisibility(View.VISIBLE);
        }
    }

    @Override public void onPictureInPictureModeChanged(boolean inPictureInPicture,
            android.content.res.Configuration configuration) {
        super.onPictureInPictureModeChanged(inPictureInPicture, configuration);
        if (view == null) return;
        view.setUseController(!inPictureInPicture);
        if (!inPictureInPicture) view.requestFocus();
        updateOverlay();
    }

    private void openExternalPlayer(ExoPlayer media) {
        if (player != media || builtIn || StreamPolicy.embeddedPath(stream) != null) return;
        Intent external = new Intent(Intent.ACTION_VIEW);
        external.setDataAndType(android.net.Uri.parse(stream), "hls".equals(format)
            ? "application/vnd.apple.mpegurl" : "video/*");
        try {
            checkpoint(false);
            writeJournal(true);
            startActivity(Intent.createChooser(external, "Открыть видео"));
        } catch (android.content.ActivityNotFoundException unavailable) {
            status.setText("Нет приложения для воспроизведения этого формата.");
            status.setVisibility(View.VISIBLE);
        }
    }

    private long activeSegment(ExoPlayer media,String kind){
        if(skipSegments==null||!media.isCurrentMediaItemSeekable()||media.isCurrentMediaItemLive())return -1;
        JSONObject mark=skipSegments.optJSONObject(kind);
        if(mark==null)return -1;
        return NativePlaybackPolicy.segmentEnd("credits".equals(kind),mark.optLong("startMs",-1),mark.optLong("endMs",-1),
            media.getCurrentPosition(),media.getDuration());
    }
    private void openVideoOptions(){
        ExoPlayer media=player;
        if(media==null||failed)return;
        ArrayList<String> labels=new ArrayList<>();ArrayList<Runnable> actions=new ArrayList<>();
        for(String kind:new String[]{"intro","credits"})if(activeSegment(media,kind)>=0){
            labels.add("intro".equals(kind)?"Пропустить заставку":"Пропустить титры");
            actions.add(()->{
                if(player!=media||failed)return;
                long end=activeSegment(media,kind);
                if(end>=0)media.seekTo(end);
            });
        }
        labels.add("Шаг перемотки: "+(media.getSeekForwardIncrement()/1000)+" с");
        actions.add(()->{
            int[] seconds={5,10,15,30};
            String[] options={"5 секунд","10 секунд","15 секунд","30 секунд"};
            int current=NativePlaybackPolicy.seekStepSeconds(playbackSettings().getInt("seekStep",5)),selected=0;
            for(int i=0;i<seconds.length;i++)if(seconds[i]==current)selected=i;
            new android.app.AlertDialog.Builder(this).setTitle("Шаг перемотки при следующем запуске")
                .setSingleChoiceItems(options,selected,(dialog,which)->{
                    if(player==media)playbackSettings().edit().putInt("seekStep",seconds[which]).apply();
                    dialog.dismiss();
                }).show();
        });
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            boolean matching = playbackSettings().getBoolean("matchFrameRate", true);
            labels.add("Частота кадров: "+(matching?"авто (плавное переключение)":"как на дисплее"));
            actions.add(()->{
                if (player != media) return;
                playbackSettings().edit().putBoolean("matchFrameRate", !matching).apply();
                media.setVideoChangeFrameRateStrategy(frameRateStrategy());
            });
        }
        if (allowsPictureInPicture(media)) {
            labels.add("Картинка в картинке");
            actions.add(()->enterPictureInPicture(media));
        }
        if (journalTarget != null && "episode".equals(journalTarget.optString("kind"))) {
            labels.add("Эпизоды и сезоны");
            actions.add(()->finishPlayback(false, "episodes"));
        }
        if (StreamPolicy.embeddedPath(stream) == null && !builtIn) {
            labels.add("Открыть в другом плеере");
            actions.add(()->openExternalPlayer(media));
        }
        labels.add("Масштаб: "+(playbackSettings().getBoolean("zoom",false)?"заполнение":"вписать"));
        actions.add(()->{
            boolean zoom=!playbackSettings().getBoolean("zoom",false);
            playbackSettings().edit().putBoolean("zoom",zoom).apply();
            view.setResizeMode(zoom?AspectRatioFrameLayout.RESIZE_MODE_ZOOM:AspectRatioFrameLayout.RESIZE_MODE_FIT);
        });
        if(media.getCurrentTracks().isTypeSupported(C.TRACK_TYPE_TEXT)&&view.getSubtitleView()!=null){
            labels.add("Выбрать дорожку субтитров");
            actions.add(()->openSubtitleTracks(media));
            labels.add("Язык субтитров");
            actions.add(()->openSubtitleLanguage(media));
            labels.add("Размер субтитров");
            actions.add(()->new android.app.AlertDialog.Builder(this).setTitle("Размер субтитров")
                .setItems(new String[]{"Малый","Обычный","Крупный"},(dialog,which)->{
                    float size=new float[]{.042f,.0533f,.075f}[which];
                    playbackSettings().edit().putFloat("subtitleSize",size).apply();view.getSubtitleView().setFractionalTextSize(size);
                }).show());
        }
        labels.add("Предпочтительный предел качества: "+NativePlaybackPolicy.qualityLabel(playbackSettings().getInt("qualityCap",0)));
        actions.add(()->openQualityCap(media));
        LinkedHashMap<String,TrackSelectionOverride> levels=new LinkedHashMap<>();
        LinkedHashMap<String,String> languages=new LinkedHashMap<>();
        for(Tracks.Group group:media.getCurrentTracks().getGroups()){
            for(int i=0;i<group.length;i++){
                if(!group.isTrackSupported(i))continue;
                Format format=group.getTrackFormat(i);
                if(group.getType()==C.TRACK_TYPE_VIDEO&&format.height>0&&group.isAdaptiveSupported()){
                    levels.putIfAbsent(format.height+"p",new TrackSelectionOverride(group.getMediaTrackGroup(),i));
                }else if(group.getType()==C.TRACK_TYPE_AUDIO&&format.language!=null&&format.language.matches("[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*")&&!"und".equals(format.language)){
                    languages.putIfAbsent(format.language,java.util.Locale.forLanguageTag(format.language).getDisplayName());
                }
            }
        }
        if(levels.size()>1){
            labels.add("Качество видео");
            actions.add(()->{
                ArrayList<String> options=new ArrayList<>();options.add("Авто");options.addAll(levels.keySet());
                new android.app.AlertDialog.Builder(this).setTitle("Качество видео").setItems(options.toArray(new String[0]),(dialog,which)->{
                    if(player!=media)return;
                    androidx.media3.common.TrackSelectionParameters.Builder builder=media.getTrackSelectionParameters().buildUpon().clearOverridesOfType(C.TRACK_TYPE_VIDEO);
                    if(which>0){
                        TrackSelectionOverride chosen=levels.get(options.get(which));
                        if(!validOverride(media,chosen,C.TRACK_TYPE_VIDEO))return;
                        builder.setOverrideForType(chosen);
                    }
                    media.setTrackSelectionParameters(builder.build());
                }).show();
            });
        }
        if(languages.size()>1){
            labels.add("Предпочтительный язык звука");
            actions.add(()->{
                ArrayList<String> codes=new ArrayList<>();codes.add(null);codes.addAll(languages.keySet());
                ArrayList<String> names=new ArrayList<>();names.add("Авто");names.addAll(languages.values());
                new android.app.AlertDialog.Builder(this).setTitle("Предпочтительный язык")
                    .setItems(names.toArray(new String[0]),(dialog,which)->{
                        if(player!=media)return;
                        String language=codes.get(which);playbackSettings().edit().putString("audioLanguage",language).apply();
                        media.setTrackSelectionParameters(media.getTrackSelectionParameters().buildUpon().clearOverridesOfType(C.TRACK_TYPE_AUDIO)
                            .setPreferredAudioLanguage(language).build());
                    }).show();
            });
        }
        if(media.getCurrentTracks().isTypeSupported(C.TRACK_TYPE_AUDIO)){
            labels.add("Аудиодорожка");
            actions.add(()->openAudioTracks(media));
        }
        long remaining=Math.max(0,sleepDeadline-android.os.SystemClock.elapsedRealtime());
        labels.add("Таймер сна: "+(remaining>0?(remaining+59_999)/60_000+" мин":"выкл."));
        actions.add(()->new android.app.AlertDialog.Builder(this).setTitle("Таймер сна")
            .setItems(new String[]{"Выключить","Через 15 минут","Через 30 минут","Через 60 минут"},(dialog,which)->{
                if(player!=media)return;
                int minutes=new int[]{0,15,30,60}[which];
                sleepDeadline=NativePlaybackPolicy.sleepDeadline(android.os.SystemClock.elapsedRealtime(),minutes);
            }).setNegativeButton("Назад",null).show());
        labels.add("Скорость воспроизведения");
        actions.add(()->{
            float[] speeds={.75f,1f,1.25f,1.5f,2f};
            String[] options={"0,75×","1×","1,25×","1,5×","2×"};
            int selected=1;
            for(int i=0;i<speeds.length;i++)if(media.getPlaybackParameters().speed==speeds[i])selected=i;
            new android.app.AlertDialog.Builder(this).setTitle("Скорость воспроизведения")
                .setSingleChoiceItems(options,selected,(dialog,which)->{
                    if(player==media){
                        media.setPlaybackSpeed(speeds[which]);
                        playbackSettings().edit().putFloat("speed",speeds[which]).apply();
                    }
                    dialog.dismiss();
                }).show();
        });
        labels.add("Поток и кадры");
        actions.add(()->showFrameDiagnostics(media));
        Format video=media.getVideoFormat(),audio=media.getAudioFormat();
        String info=(video==null?"":video.width>0&&video.height>0?video.width+" × "+video.height:"")+
            (video!=null&&video.sampleMimeType!=null?" · "+video.sampleMimeType:"")+
            (audio!=null&&audio.sampleMimeType!=null?" · "+audio.sampleMimeType:"");
        if(video!=null&&video.colorInfo!=null){
            if(video.colorInfo.colorTransfer==C.COLOR_TRANSFER_ST2084)info+=" · PQ";
            else if(video.colorInfo.colorTransfer==C.COLOR_TRANSFER_HLG)info+=" · HLG";
            else if(video.colorInfo.colorTransfer==C.COLOR_TRANSFER_SDR)info+=" · SDR";
        }
        if(video!=null&&video.bitrate>0)info+=" · "+Math.round(video.bitrate/1000f)+" кбит/с";
        if(audio!=null&&audio.channelCount>0)info+=" · аудиоканалов: "+audio.channelCount;
        new android.app.AlertDialog.Builder(this).setTitle(info.isEmpty()?"Настройки видео":info)
            .setItems(labels.toArray(new String[0]),(dialog,which)->{if(player==media)actions.get(which).run();})
            .setNegativeButton("Закрыть",null).show();
    }
    private void showFrameDiagnostics(ExoPlayer media) {
        if(player!=media)return;
        StringBuilder report=new StringBuilder();
        Format video=media.getVideoFormat();
        if(video!=null&&Float.isFinite(video.frameRate)&&video.frameRate>0)
            report.append("Частота потока: ").append(String.format(java.util.Locale.ROOT,"%.2f",video.frameRate)).append(" кадр/с\n");
        android.view.Display display=getWindowManager().getDefaultDisplay();
        report.append("Частота дисплея: ").append(String.format(java.util.Locale.ROOT,"%.2f",display.getRefreshRate())).append(" Гц\n");
        android.view.Display.HdrCapabilities hdr=display.getHdrCapabilities();
        if(hdr!=null)report.append("HDR-режимов дисплея: ").append(hdr.getSupportedHdrTypes().length).append('\n');
        androidx.media3.exoplayer.DecoderCounters counters=media.getVideoDecoderCounters();
        if(counters!=null){
            counters.ensureUpdated();
            report.append("Кадров выведено: ").append(counters.renderedOutputBufferCount)
                .append("\nКадров пропущено: ").append(counters.droppedBufferCount)
                .append("\nМаксимум пропусков подряд: ").append(counters.maxConsecutiveDroppedBufferCount);
        }else report.append("Статистика декодера пока недоступна.");
        new android.app.AlertDialog.Builder(this).setTitle("Поток и кадры").setMessage(report)
            .setPositiveButton("Закрыть",null).show();
    }

    private String playbackErrorAdvice(PlaybackException error){
        boolean refresh=getIntent().getBooleanExtra("refreshOnRetry",false);
        ScopedMediaDataSource.Failure failure=transportFailure(error);
        if(failure!=null)return NativePlaybackPolicy.transportAdvice(failure.kind,failure.http,refresh)+
            (failure.rangeDetails.isEmpty()?"":"\n"+failure.rangeDetails);
        return NativePlaybackPolicy.errorAdvice(error.getErrorCodeName(),refresh);
    }
    private static ScopedMediaDataSource.Failure transportFailure(Throwable cause){
        for(int i=0;i<8&&cause!=null;i++,cause=cause.getCause()){
            if(cause instanceof ScopedMediaDataSource.Failure)return (ScopedMediaDataSource.Failure)cause;
        }
        return null;
    }
    private boolean validOverride(ExoPlayer media,TrackSelectionOverride override,int type){
        if(player!=media||override==null)return false;
        for(Tracks.Group group:media.getCurrentTracks().getGroups()){
            if(group.getType()!=type||!group.getMediaTrackGroup().equals(override.mediaTrackGroup))continue;
            if(override.trackIndices.isEmpty())return false;
            for(int index:override.trackIndices)if(index<0||index>=group.length||!group.isTrackSupported(index))return false;
            return true;
        }
        return false;
    }
    private void openQualityCap(ExoPlayer media){
        int[] values={0,480,720,1080,2160};String[] labels={"Авто","До 480p","До 720p","До 1080p","До 2160p"};
        int cap=NativePlaybackPolicy.qualityCap(playbackSettings().getInt("qualityCap",0)),selected=0;
        for(int i=0;i<values.length;i++)if(values[i]==cap)selected=i;
        new android.app.AlertDialog.Builder(this).setTitle("Предпочтительное качество (если доступно)")
            .setSingleChoiceItems(labels,selected,(dialog,which)->{
                if(player==media){int value=values[which];
                    media.setTrackSelectionParameters(media.getTrackSelectionParameters().buildUpon()
                        .clearOverridesOfType(C.TRACK_TYPE_VIDEO).setMaxVideoSize(Integer.MAX_VALUE,NativePlaybackPolicy.maxHeight(value)).build());
                    playbackSettings().edit().putInt("qualityCap",value).apply();
                }
                dialog.dismiss();
            }).setNegativeButton("Отмена",null).show();
    }
    private void openSubtitleTracks(ExoPlayer media){
        ArrayList<String> labels=new ArrayList<>();ArrayList<TrackSelectionOverride> choices=new ArrayList<>();
        labels.add("Авто");labels.add("Выключить");
        int selected=media.getTrackSelectionParameters().disabledTrackTypes.contains(C.TRACK_TYPE_TEXT)?1:0;
        for(Tracks.Group group:media.getCurrentTracks().getGroups()){
            if(group.getType()!=C.TRACK_TYPE_TEXT)continue;
            for(int i=0;i<group.length;i++){
                if(!group.isTrackSupported(i))continue;
                Format f=group.getTrackFormat(i);String lang=f.language==null||"und".equals(f.language)?"":java.util.Locale.forLanguageTag(f.language).getDisplayName();
                String label=f.label==null||f.label.trim().isEmpty()?lang:f.label;
                TrackSelectionOverride choice=new TrackSelectionOverride(group.getMediaTrackGroup(),i);choices.add(choice);
                labels.add("Дорожка "+choices.size()+(label.isEmpty()?"":" · "+label)+((f.selectionFlags&C.SELECTION_FLAG_FORCED)!=0?" · принудительная":""));
                if(selected!=1&&choice.equals(media.getTrackSelectionParameters().overrides.get(group.getMediaTrackGroup())))selected=labels.size()-1;
            }
        }
        new android.app.AlertDialog.Builder(this).setTitle("Дорожка субтитров").setSingleChoiceItems(labels.toArray(new String[0]),selected,(dialog,which)->{
            if(player==media){
                androidx.media3.common.TrackSelectionParameters.Builder builder=media.getTrackSelectionParameters().buildUpon()
                    .clearOverridesOfType(C.TRACK_TYPE_TEXT).setTrackTypeDisabled(C.TRACK_TYPE_TEXT,which==1);
                if(which>=2){TrackSelectionOverride choice=choices.get(which-2);if(!validOverride(media,choice,C.TRACK_TYPE_TEXT)){dialog.dismiss();return;}builder.setOverrideForType(choice);}
                if(which==0||which==1)builder.setPreferredTextLanguage(null);
                media.setTrackSelectionParameters(builder.build());
                if(which<2||"off".equals(playbackSettings().getString("subtitleLanguage","")))playbackSettings().edit().putString("subtitleLanguage",which==1?"off":"").apply();
            }
            dialog.dismiss();
        }).setNegativeButton("Отмена",null).show();
    }
    private void openSubtitleLanguage(ExoPlayer media){
        LinkedHashMap<String,String> languages=new LinkedHashMap<>();
        languages.put("","Авто");languages.put("off","Выключить");
        for(Tracks.Group group:media.getCurrentTracks().getGroups()){
            if(group.getType()!=C.TRACK_TYPE_TEXT)continue;
            for(int i=0;i<group.length;i++){
                String code=group.getTrackFormat(i).language;
                if(group.isTrackSupported(i)&&code!=null&&code.matches("[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*")&&!"und".equals(code)&&!"off".equals(code)){
                    languages.putIfAbsent(code,java.util.Locale.forLanguageTag(code).getDisplayName());
                }
            }
        }
        ArrayList<String> codes=new ArrayList<>(languages.keySet());
        int selected=codes.indexOf(playbackSettings().getString("subtitleLanguage",""));
        new android.app.AlertDialog.Builder(this).setTitle("Язык субтитров")
            .setSingleChoiceItems(languages.values().toArray(new String[0]),selected,(dialog,which)->{
                if(player==media){
                    String code=codes.get(which);
                    media.setTrackSelectionParameters(media.getTrackSelectionParameters().buildUpon()
                        .clearOverridesOfType(C.TRACK_TYPE_TEXT)
                        .setTrackTypeDisabled(C.TRACK_TYPE_TEXT,"off".equals(code))
                        .setPreferredTextLanguage(code.isEmpty()||"off".equals(code)?null:code).build());
                    playbackSettings().edit().putString("subtitleLanguage",code).apply();
                }
                dialog.dismiss();
            }).show();
    }
    private void openAudioTracks(ExoPlayer media){
        ArrayList<String> labels=new ArrayList<>();
        ArrayList<TrackSelectionOverride> overrides=new ArrayList<>();
        labels.add("Авто");
        int selected=0;
        boolean manual=!media.getTrackSelectionParameters().overrides.isEmpty();
        for(Tracks.Group group:media.getCurrentTracks().getGroups()){
            if(group.getType()!=C.TRACK_TYPE_AUDIO)continue;
            for(int i=0;i<group.length;i++){
                if(!group.isTrackSupported(i))continue;
                Format format=group.getTrackFormat(i);
                String language=format.language==null||"und".equals(format.language)?"":java.util.Locale.forLanguageTag(format.language).getDisplayName();
                String name=format.label!=null?format.label:language;
                String label="Дорожка "+(overrides.size()+1)+(name.isEmpty()?"":" · "+name);
                labels.add(label+(format.channelCount>0?" · "+format.channelCount+" кан.":""));
                TrackSelectionOverride override=new TrackSelectionOverride(group.getMediaTrackGroup(),i);
                overrides.add(override);
                if(manual&&override.equals(media.getTrackSelectionParameters().overrides.get(group.getMediaTrackGroup())))selected=labels.size()-1;
            }
        }
        new android.app.AlertDialog.Builder(this).setTitle("Аудиодорожка")
            .setSingleChoiceItems(labels.toArray(new String[0]),selected,(dialog,which)->{
                if(player==media){
                    androidx.media3.common.TrackSelectionParameters.Builder builder=media.getTrackSelectionParameters().buildUpon().clearOverridesOfType(C.TRACK_TYPE_AUDIO);
                    if(which>0){
                        TrackSelectionOverride override=overrides.get(which-1);
                        for(Tracks.Group group:media.getCurrentTracks().getGroups()){
                            if(group.getMediaTrackGroup().equals(override.mediaTrackGroup)){
                                builder.setOverrideForType(override);
                                break;
                            }
                        }
                    }
                    media.setTrackSelectionParameters(builder.build());
                }
                dialog.dismiss();
            }).show();
    }
    private void release(){
        mediaGeneration++;
        consumedTransportKeys.clear();
        handler.removeCallbacks(tick);
        if(player!=null){checkpoint(false);playWhenReady=player.getPlayWhenReady();view.setPlayer(null);player.release();player=null;}
    }
    private void setReceipt(int seq,boolean applied){
        try{remoteReceipt=new JSONObject().put("seq",seq).put("result",applied?"applied":"rejected");}
        catch(JSONException ignored){}
    }
    private void pollPlaybackRemote(){
        if(!remoteActive||playbackId==null||remoteBusy||player==null||returning)return;
        long elapsed=android.os.SystemClock.elapsedRealtime();
        if(awaitingPlay>0&&(player.isPlaying()||failed||elapsed>=playDeadline)){
            setReceipt(awaitingPlay,player.isPlaying());awaitingPlay=0;
        }
        try{
            JSONObject snapshot=new JSONObject().put("ready",awaitingPlay==0).put("playing",player.isPlaying())
                .put("buffering",player.getPlaybackState()==Player.STATE_BUFFERING)
                .put("position",Math.max(0,player.getCurrentPosition())/1000)
                .put("duration",player.getDuration()>0?player.getDuration()/1000:JSONObject.NULL);
            if(mediaTitle!=null)snapshot.put("title",mediaTitle.substring(0,Math.min(96,mediaTitle.length())));
            JSONObject target=journalTarget==null?null:journalTarget.optJSONObject("target");
            if(target!=null&&"episode".equals(target.optString("kind"))){
                snapshot.put("season",target.optInt("seasonNumber")).put("episode",target.optInt("episodeNumber"));
            }
            int epoch=remoteEpoch;
            JSONObject receipt=remoteReceipt;remoteReceipt=null;remoteBusy=true;
            MainActivity.exchangePlaybackRemote(playbackId,snapshot,receipt,command->{
                if(epoch!=remoteEpoch)return;
                remoteBusy=false;
                if(remoteActive&&command!=null)applyRemoteCommand(command);
            });
        }catch(JSONException ignored){}
    }
    private void applyRemoteCommand(JSONObject command){
        int seq=command.optInt("seq");
        if(seq<=remoteSeq||returning||player==null)return;
        remoteSeq=seq;
        boolean applied=false;
        String action=command.optString("name");
        if(command.optLong("until")<System.currentTimeMillis()){setReceipt(seq,false);return;}
        switch(action){
            case "play":
                if(!failed&&player.getPlaybackState()!=Player.STATE_ENDED){
                    player.play();
                    awaitingPlay=seq;playDeadline=android.os.SystemClock.elapsedRealtime()+3500;
                    return;
                }
                break;
            case "pause":
                player.pause();applied=!player.isPlaying()&&!player.getPlayWhenReady();break;
            case "seek": case "rewind": case "forward":
                long duration=player.getDuration();
                if(!failed&&duration>0&&player.isCurrentMediaItemSeekable()){
                    int seconds=command.optInt("seconds",-1);
                    long requested="seek".equals(action)?1000L*seconds:player.getCurrentPosition()+("rewind".equals(action)?-5000:5000);
                    if(!"seek".equals(action)||seconds>=0&&seconds<=999999){
                        long at=Math.min(duration,Math.max(0,requested));
                        player.seekTo(at);
                        applied=Math.abs(player.getCurrentPosition()-at)<=1500;
                    }
                }
                break;
            case "stop": case "next": case "previous":
                if("stop".equals(action)||"next".equals(action)&&hasNext||"previous".equals(action)&&hasPrevious){
                    terminalSequence=seq;finishPlayback(false,"stop".equals(action)?null:action);return;
                }
                break;
            default: break;
        }
        setReceipt(seq,applied);
    }
    private void checkpoint(boolean deliberateSeek){
        if(!ready||!attemptReady||player==null||failed)return;
        long duration=player.getDuration(), time=player.getCurrentPosition();
        if(duration<=0||time<0)return;
        lastDuration=duration;
        if(time>0||deliberateSeek||position==0)position=Math.min(time,duration);
    }
    private void writeJournal(boolean force){
        long clock=android.os.SystemClock.elapsedRealtime();
        if(!ready||journalTarget==null||lastDuration<=0||(!force&&clock-lastJournalWrite<5000))return;
        journaled=playbackJournal.record(journalSession,journalTarget,position,lastDuration,ended,deliberate);
        if(force)trace("checkpoint written="+journaled+" posMs="+position);
        if(journaled)lastJournalWrite=clock;
    }
    private void finishWithProgress(){finishPlayback(false);}
    private void finishPlayback(boolean fallback){finishPlayback(fallback,null);}
    private void finishPlayback(boolean fallback,String episodeAction){
        if(returning)return;
        returning=true;
        checkpoint(false);
        writeJournal(true);
        Intent result=new Intent().putExtra("positionMs",position).putExtra("durationMs",lastDuration)
            .putExtra("receiptSeq",terminalSequence).putExtra("ready",ready).putExtra("ended",ended).putExtra("journaled",journaled).putExtra("fallback",fallback).putExtra("episodeAction",episodeAction);
        trace("return ready="+ready+" ended="+ended+" journaled="+journaled);
        setResult(RESULT_OK,result);
        finish();
    }
    @Override public void onBackPressed(){finishWithProgress();}
    private EmbeddedTorrServer embeddedEngine;
    @Override protected void onStart(){
        super.onStart();
        if (StreamPolicy.embeddedPath(stream) != null) {
            embeddedEngine = EmbeddedTorrServer.get(this);
            embeddedEngine.retain();
        }
        initialize();
    }
    @Override protected void onResume(){super.onResume();remoteActive=true;}
    @Override protected void onPause(){consumedTransportKeys.clear();remoteActive=false;remoteBusy=false;remoteEpoch++;awaitingPlay=0;remoteReceipt=null;checkpoint(false);writeJournal(true);super.onPause();}
    @Override protected void onStop(){
        release();
        if (embeddedEngine != null) {
            embeddedEngine.release();
            embeddedEngine = null;
        }
        super.onStop();
    }
    @Override protected void onSaveInstanceState(Bundle out){super.onSaveInstanceState(out);checkpoint(false);out.putLong("position",position);out.putBoolean("playWhenReady",player==null?playWhenReady:player.getPlayWhenReady());out.putBoolean("ready",ready);out.putBoolean("ended",ended);out.putLong("duration",lastDuration);out.putBoolean("deliberate",deliberate);out.putBoolean("journaled",journaled);}
    @Override protected void onDestroy(){release();super.onDestroy();}
}
