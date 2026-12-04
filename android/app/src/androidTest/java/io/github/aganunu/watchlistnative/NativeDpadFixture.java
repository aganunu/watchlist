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
    private NativeDpadFixture() {}

    static void run(Instrumentation test, String torrent) {
        if(torrent!=null&&!OPEN_MP4.equals(torrent)&&StreamPolicy.validate(torrent)==null)throw new IllegalArgumentException("Expected a validated local TorrServer or fixed open movie fixture.");
        Intent launch=new Intent(test.getTargetContext(),PlayerActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            .putExtra("builtIn",torrent==null).putExtra("stream",torrent).putExtra("format","mp4").putExtra("tv",true).putExtra("positionMs",5000L)
            .putExtra("title",OPEN_MP4.equals(torrent)?"Big Buck Bunny (CC BY 3.0)":"Synthetic D-pad fixture");
        PlayerActivity activity=(PlayerActivity)test.startActivitySync(launch);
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
            AtomicLong step=new AtomicLong();
            test.runOnMainSync(()->{step.set(view.getPlayer().getSeekForwardIncrement());view.hideController();});
            if(step.get()!=5000)throw new AssertionError("Fresh profile should use five seconds");
            until(test,"controls hidden before seek",()->controlsHidden(view));
            test.sendKeyDownUpSync(KeyEvent.KEYCODE_DPAD_RIGHT);
            until(test,"right seeks forward",()->Math.abs(view.getPlayer().getCurrentPosition()-start-step.get())<120);
            test.sendKeyDownUpSync(KeyEvent.KEYCODE_DPAD_LEFT);
            until(test,"left seeks backward",()->Math.abs(view.getPlayer().getCurrentPosition()-start)<120);
            test.runOnMainSync(()->playing.set(view.getPlayer().getPlayWhenReady()));
            if(playing.get())throw new AssertionError("Seek must preserve paused state");
            test.sendKeyDownUpSync(KeyEvent.KEYCODE_BACK);
            until(test,"Back closes player",activity::isFinishing);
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
