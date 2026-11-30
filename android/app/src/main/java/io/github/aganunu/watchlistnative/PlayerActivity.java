package io.github.aganunu.watchlistnative;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.media3.common.MediaItem;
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

@UnstableApi
public final class PlayerActivity extends Activity {
    private ExoPlayer player;
    private PlayerView view;
    private TextView status;
    private Button retry, back, webFallback;
    private LinearLayout top;
    private boolean controllerVisible;
    private String stream, format;
    private boolean builtIn, tv;
    private long position, lastDuration;
    private boolean ready, ended, deliberate, journaled;
    private long lastJournalWrite;
    private PlaybackJournal playbackJournal;
    private org.json.JSONObject journalTarget;
    private String journalSession;
    private String mediaTitle, mediaLabel;
    private boolean playWhenReady=true, failed;
    private final Handler handler=new Handler(Looper.getMainLooper());
    private final Runnable tick=new Runnable(){@Override public void run(){
        if(player==null)return;
        checkpoint(false);
        writeJournal(false);
        if(!failed && player.getPlaybackState()==Player.STATE_BUFFERING){
            long seconds=Math.max(0,player.getBufferedPosition()-player.getCurrentPosition())/1000;
            status.setText("Media3 · подготовка видео · буфер плеера: "+seconds+" с");status.setVisibility(View.VISIBLE);updateOverlay();
        }
        handler.postDelayed(this,1000);
    }};
    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        builtIn=getIntent().getBooleanExtra("builtIn",false);
        tv=getIntent().getBooleanExtra("tv",false);
        format=StreamPolicy.normalizeFormat(getIntent().getStringExtra("format"));
        stream=builtIn?RawResourceDataSource.buildRawResourceUri(R.raw.watchlist_test).toString():StreamPolicy.validatePlayback(getIntent().getStringExtra("stream"));
        if(stream==null){finish();return;}
        position = Math.max(0,getIntent().getLongExtra("positionMs",0));
        playbackJournal=new PlaybackJournal(this);
        journalSession=getIntent().getStringExtra("checkpointSession");
        try{
            String raw=getIntent().getStringExtra("checkpoint");
            if(raw!=null)journalTarget=PlaybackJournal.request(new org.json.JSONObject(raw));
        }catch(org.json.JSONException ignored){}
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
        view=new PlayerView(this);view.setUseController(true);view.setControllerShowTimeoutMs(5000);view.setShowSubtitleButton(false);
        root.addView(view,new FrameLayout.LayoutParams(-1,-1));
        top=new LinearLayout(this);top.setGravity(Gravity.CENTER_VERTICAL);top.setBackgroundColor(0xB010151A);
        back=new Button(this);back.setText("Назад");back.setOnClickListener(v->finishWithProgress());top.addView(back);
        status=new TextView(this);status.setTextColor(Color.WHITE);status.setText("Media3 · подключение");status.setPadding(12,0,12,0);top.addView(status,new LinearLayout.LayoutParams(0,-2,1));
        retry=new Button(this);retry.setText("Повторить");retry.setVisibility(View.GONE);retry.setOnClickListener(v->{release();initialize();});top.addView(retry);
        webFallback=new Button(this);webFallback.setText("Веб-плеер");webFallback.setVisibility(View.GONE);
        webFallback.setOnClickListener(v->finishPlayback(true));top.addView(webFallback);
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
    private void updateOverlay(){
        if(top==null)return;
        boolean showBack=PlayerOverlayPolicy.showBack(tv,controllerVisible,failed);
        boolean restoreFocus=!showBack&&back.hasFocus();
        back.setVisibility(showBack?View.VISIBLE:View.GONE);
        top.setVisibility(PlayerOverlayPolicy.showTop(tv,controllerVisible,failed,status.getVisibility()==View.VISIBLE)?View.VISIBLE:View.GONE);
        if(restoreFocus)view.requestFocus();
    }
    private void initialize(){
        if(player!=null || stream==null)return;
        failed=false;retry.setVisibility(View.GONE);webFallback.setVisibility(View.GONE);status.setVisibility(View.VISIBLE);status.setText(builtIn?"Media3 · встроенный MP4":StreamPolicy.validate(stream)!=null?"Media3 · локальный TorrServer":"Media3 · HTTPS");updateOverlay();
        androidx.media3.datasource.DataSource.Factory data = builtIn ?
            new DefaultDataSource.Factory(this) : () -> new ScopedMediaDataSource(stream);
        player=new ExoPlayer.Builder(this).setSeekBackIncrementMs(5000).setSeekForwardIncrementMs(5000)
            .setMediaSourceFactory(new DefaultMediaSourceFactory(data)).build();
        view.setPlayer(player);
        player.addListener(new Player.Listener(){
            @Override public void onPlaybackStateChanged(int state){
                if(failed)return;
                if(state==Player.STATE_READY){ready=true;checkpoint(false);if(deliberate)writeJournal(true);status.setVisibility(View.INVISIBLE);retry.setVisibility(View.GONE);}
                else if(state==Player.STATE_BUFFERING){status.setVisibility(View.VISIBLE);status.setText("Media3 · подготовка видео…");}
                else if(state==Player.STATE_ENDED){ended=true;checkpoint(false);writeJournal(true);status.setVisibility(View.VISIBLE);status.setText("Просмотр завершён");}
                updateOverlay();
            }
            @Override public void onTracksChanged(Tracks tracks){view.setShowSubtitleButton(tracks.isTypeSupported(C.TRACK_TYPE_TEXT));}
            @Override public void onIsPlayingChanged(boolean playing){if(!playing){checkpoint(false);writeJournal(true);}}
            @Override public void onPositionDiscontinuity(Player.PositionInfo oldPosition, Player.PositionInfo newPosition,int reason){
                if(reason==Player.DISCONTINUITY_REASON_SEEK){ended=false;deliberate=true;checkpoint(true);writeJournal(true);}
            }
            @Override public void onPlayerError(PlaybackException error){
                checkpoint(false);writeJournal(true);failed=true;status.setVisibility(View.VISIBLE);status.setText("Ошибка Media3: "+error.getErrorCodeName()+" ("+error.errorCode+")"+(error.getCause()==null?"":" · "+error.getCause().getClass().getSimpleName()));retry.setVisibility(View.VISIBLE);if(getIntent().getBooleanExtra("nativeOffer",false))webFallback.setVisibility(View.VISIBLE);updateOverlay();retry.requestFocus();
            }
        });
        MediaItem.Builder media=new MediaItem.Builder().setUri(stream).setMediaMetadata(new MediaMetadata.Builder().setTitle(mediaTitle).setSubtitle(mediaLabel).build());
        if("hls".equals(format))media.setMimeType(MimeTypes.APPLICATION_M3U8);
        else if("mp4".equals(format))media.setMimeType(MimeTypes.VIDEO_MP4);
        else if("webm".equals(format))media.setMimeType(MimeTypes.VIDEO_WEBM);
        player.setMediaItem(media.build(),position);player.setPlayWhenReady(playWhenReady);player.prepare();view.showController();handler.post(tick);
    }
    private void release(){
        handler.removeCallbacks(tick);
        if(player!=null){checkpoint(false);playWhenReady=player.getPlayWhenReady();view.setPlayer(null);player.release();player=null;}
    }
    private void checkpoint(boolean deliberateSeek){
        if(!ready||player==null||failed)return;
        long duration=player.getDuration(), time=player.getCurrentPosition();
        if(duration<=0||time<0)return;
        lastDuration=duration;
        if(time>0||deliberateSeek||position==0)position=Math.min(time,duration);
    }
    private void writeJournal(boolean force){
        long clock=android.os.SystemClock.elapsedRealtime();
        if(!ready||journalTarget==null||lastDuration<=0||(!force&&clock-lastJournalWrite<5000))return;
        journaled=playbackJournal.record(journalSession,journalTarget,position,lastDuration,ended,deliberate);
        if(journaled)lastJournalWrite=clock;
    }
    private void finishWithProgress(){finishPlayback(false);}
    private void finishPlayback(boolean fallback){
        checkpoint(false);
        writeJournal(true);
        Intent result=new Intent().putExtra("positionMs",position).putExtra("durationMs",lastDuration)
            .putExtra("ready",ready).putExtra("ended",ended).putExtra("journaled",journaled).putExtra("fallback",fallback);
        setResult(RESULT_OK,result);
        finish();
    }
    @Override public void onBackPressed(){finishWithProgress();}
    @Override protected void onStart(){super.onStart();initialize();}
    @Override protected void onPause(){checkpoint(false);writeJournal(true);super.onPause();}
    @Override protected void onStop(){release();super.onStop();}
    @Override protected void onSaveInstanceState(Bundle out){super.onSaveInstanceState(out);checkpoint(false);out.putLong("position",position);out.putBoolean("playWhenReady",player==null?playWhenReady:player.getPlayWhenReady());out.putBoolean("ready",ready);out.putBoolean("ended",ended);out.putLong("duration",lastDuration);out.putBoolean("deliberate",deliberate);out.putBoolean("journaled",journaled);}
    @Override protected void onDestroy(){release();super.onDestroy();}
}
