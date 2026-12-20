import io.github.aganunu.watchlistnative.PlayerOverlayPolicy;
public final class PlayerOverlayPolicyTest {
    private static int count;
    private static void check(String label, boolean actual, boolean expected){
        if(actual!=expected)throw new AssertionError(label);
        count++;System.out.println("PASS "+label);
    }
    public static void main(String[] args){
        for(boolean controller:new boolean[]{false,true}){
            for(boolean status:new boolean[]{false,true}){
                String s=" controller="+controller+" status="+status;
                check("TV normal Back always hidden"+s,PlayerOverlayPolicy.showBack(true,controller,false),false);
                check("TV normal bar only for status"+s,PlayerOverlayPolicy.showTop(true,controller,false,status),status);
                check("TV error Back always visible"+s,PlayerOverlayPolicy.showBack(true,controller,true),true);
                check("TV error bar always visible"+s,PlayerOverlayPolicy.showTop(true,controller,true,status),true);
                check("non-TV normal Back follows controller"+s,PlayerOverlayPolicy.showBack(false,controller,false),controller);
                check("non-TV normal bar follows controller or status"+s,PlayerOverlayPolicy.showTop(false,controller,false,status),controller||status);
                check("non-TV error Back"+s,PlayerOverlayPolicy.showBack(false,controller,true),true);
                check("non-TV error bar"+s,PlayerOverlayPolicy.showTop(false,controller,true,status),true);
            }
        }
        check("focus actions on the first stalled TV tick",PlayerOverlayPolicy.focusStallActions(true,true,false,false),true);
        check("do not steal focus every tick",PlayerOverlayPolicy.focusStallActions(true,true,true,false),false);
        check("leave visible player controls alone",PlayerOverlayPolicy.focusStallActions(true,true,false,true),false);
        check("no automatic touch focus",PlayerOverlayPolicy.focusStallActions(false,true,false,false),false);
        check("no focus on a moving buffer",PlayerOverlayPolicy.focusStallActions(true,false,false,false),false);
        check("OK and arrows activate the focused action",PlayerOverlayPolicy.useTransportKeys(true,false,true),false);
        check("keep TV transport shortcuts during playback",PlayerOverlayPolicy.useTransportKeys(true,false,false),true);
        check("respect visible Media3 controls",PlayerOverlayPolicy.useTransportKeys(true,true,false),false);
        System.out.println("RESULT: "+count+" checks passed");
    }
}
