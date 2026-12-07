package io.github.aganunu.watchlistnative;

import android.app.Instrumentation;
import android.content.Intent;
import android.os.SystemClock;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.ui.PlayerView;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;

/** Android TV controller events against the actual Media3 player and the bundled synthetic clip. */
@UnstableApi
final class NativeDpadFixture {
    static final String OPEN_MP4 = "https://media.w3.org/2010/05/bunny/movie.mp4";
    static final String SPRING = "https://upload.wikimedia.org/wikipedia/commons/a/a5/Spring_-_Blender_Open_Movie.webm";
    static final String COSMOS = "https://upload.wikimedia.org/wikipedia/commons/3/36/Cosmos_Laundromat_-_First_Cycle_-_Official_Blender_Foundation_release.webm";
    static final String TEARS = "https://download.blender.org/demo/movies/ToS/tears_of_steel_720p.mov";
    static final String XIPH_TEARS = "https://media.xiph.org/mango/tears_of_steel_1080p.webm";
    static final String SINTEL = "https://download.blender.org/demo/movies/Sintel.2010.1080p.mkv";
    private NativeDpadFixture() {}

    private static PlayerActivity open(Instrumentation test,String source,long position) {
        String format=SPRING.equals(source)||COSMOS.equals(source)||XIPH_TEARS.equals(source)?"webm":TEARS.equals(source)||SINTEL.equals(source)?"auto":"mp4";
        Intent launch=new Intent(test.getTargetContext(),PlayerActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            .putExtra("builtIn",source==null).putExtra("stream",source).putExtra("format",format)
            .putExtra("tv",true).putExtra("positionMs",position).putExtra("title","Physical Media3 fixture");
        return (PlayerActivity)test.startActivitySync(launch);
    }

    static void run(Instrumentation test, String source) {
        if(source!=null&&!OPEN_MP4.equals(source)&&!SPRING.equals(source)&&!COSMOS.equals(source)&&
            !TEARS.equals(source)&&!XIPH_TEARS.equals(source)&&!SINTEL.equals(source)&&StreamPolicy.validate(source)==null&&StreamPolicy.embeddedPath(source)==null)throw new IllegalArgumentException("Expected a validated TorrServer or fixed open movie fixture.");
        PlayerActivity activity=open(test,source,5000L);
        long checkpoint;
        try{
            AtomicBoolean playing=new AtomicBoolean(false);
            test.runOnMainSync(()->{
                PlayerView view=findView(activity.getWindow().getDecorView());
                if(view==null||view.getPlayer()==null)throw new AssertionError("Native player missing");
            });
            until(test,"ready and focused",()->activity.hasWindowFocus()&&findView(activity.getWindow().getDecorView()).getPlayer().isPlaying());
            PlayerView[] holder=new PlayerView[1];
            test.runOnMainSync(()->{
                holder[0]=findView(activity.getWindow().getDecorView());
                holder[0].hideController();
            });
            PlayerView view=holder[0];
            until(test,"controls hidden before center",()->controlsHidden(view));
            test.sendKeyDownUpSync(KeyEvent.KEYCODE_DPAD_CENTER);
            until(test,"center pauses",()->!view.getPlayer().getPlayWhenReady()&&view.isControllerFullyVisible());
            long start=position(test,view);
            AtomicLong step=new AtomicLong(),duration=new AtomicLong();
            test.runOnMainSync(()->{
                step.set(view.getPlayer().getSeekForwardIncrement());
                duration.set(view.getPlayer().getDuration());
                view.hideController();
            });
            if(step.get()<=0||duration.get()<6000)throw new AssertionError("Valid seek settings and duration");
            until(test,"controls hidden before seek",()->controlsHidden(view));
            long forward=Math.min(duration.get(),start+step.get());
            test.sendKeyDownUpSync(KeyEvent.KEYCODE_DPAD_RIGHT);
            until(test,"right seeks forward",()->Math.abs(view.getPlayer().getCurrentPosition()-forward)<140);
            long previous=Math.max(0,forward-step.get());
            test.sendKeyDownUpSync(KeyEvent.KEYCODE_DPAD_LEFT);
            until(test,"left seeks backward",()->Math.abs(view.getPlayer().getCurrentPosition()-previous)<140);
            test.runOnMainSync(()->{playing.set(view.getPlayer().getPlayWhenReady());view.getPlayer().seekTo(5000L);});
            if(playing.get())throw new AssertionError("Seek must preserve paused state");
            until(test,"stable checkpoint",()->Math.abs(view.getPlayer().getCurrentPosition()-5000)<140);
            checkpoint=position(test,view);
            test.sendKeyDownUpSync(KeyEvent.KEYCODE_BACK);
            until(test,"Back destroys the previous player",activity::isDestroyed);
        }finally{
            test.runOnMainSync(activity::finish);
        }
        PlayerActivity reopened=open(test,source,checkpoint);
        try{
            until(test,"reopened at checkpoint",()->{
                PlayerView view=findView(reopened.getWindow().getDecorView());
                if(view==null||view.getPlayer()==null||!view.getPlayer().isPlaying())return false;
                long current=view.getPlayer().getCurrentPosition();
                return current>=checkpoint-120&&current<checkpoint+2000;
            });
            test.sendKeyDownUpSync(KeyEvent.KEYCODE_BACK);
            until(test,"Back closes reopened player",reopened::isFinishing);
        }finally{
            test.runOnMainSync(reopened::finish);
        }
    }

    // Observe real playback for five minutes without seeking or restarting the player.
    static void runSoak(Instrumentation test,String source) {
        final long runMs=300_000L;
        PlayerActivity activity=open(test,source,0);
        try {
            PlayerView[] holder=new PlayerView[1];
            test.runOnMainSync(()->holder[0]=findView(activity.getWindow().getDecorView()));
            PlayerView view=holder[0];
            if(view==null)throw new AssertionError("Native player missing");
            until(test,"ready for sustained playback",()->view.getPlayer()!=null&&view.getPlayer().isPlaying());
            long start=SystemClock.elapsedRealtime(),lastAdvance=start,lastPosition=position(test,view);
            while(SystemClock.elapsedRealtime()-start<runMs){
                SystemClock.sleep(1000);
                long now=SystemClock.elapsedRealtime(),current=position(test,view);
                if(current>lastPosition){
                    lastAdvance=now;
                    lastPosition=current;
                }
                if(now-lastAdvance>10_000)throw new AssertionError("Sustained playback stalled for more than 10 seconds");
            }
            if(lastPosition<280_000)throw new AssertionError("Sustained playback did not reach 280 seconds");
            test.sendKeyDownUpSync(KeyEvent.KEYCODE_BACK);
            until(test,"Back closes sustained player",activity::isDestroyed);
        }finally{
            test.runOnMainSync(activity::finish);
        }
    }

    private static boolean controlsHidden(PlayerView view) {
        View controls=view.findViewById(androidx.media3.ui.R.id.exo_controller);
        return controls!=null&&controls.getVisibility()!=View.VISIBLE;
    }

    private static long position(Instrumentation test,PlayerView view) {
        AtomicLong result=new AtomicLong();
        test.runOnMainSync(()->result.set(view.getPlayer().getCurrentPosition()));
        return result.get();
    }

    private static void until(Instrumentation test,String stage,java.util.function.BooleanSupplier check) {
        long deadline=SystemClock.elapsedRealtime()+8000;
        AtomicBoolean met=new AtomicBoolean();
        do {
            test.runOnMainSync(()->met.set(check.getAsBoolean()));
            if(met.get())return;
            SystemClock.sleep(80);
        }while(SystemClock.elapsedRealtime()<deadline);
        throw new AssertionError("Native remote stage timed out: "+stage);
    }

    private static PlayerView findView(View view) {
        if(view instanceof PlayerView)return (PlayerView)view;
        if(view instanceof ViewGroup){
            ViewGroup group=(ViewGroup)view;
            for(int i=0;i<group.getChildCount();i++){
                PlayerView result=findView(group.getChildAt(i));
                if(result!=null)return result;
            }
        }
        return null;
    }
}
