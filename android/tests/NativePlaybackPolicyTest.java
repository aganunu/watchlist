import io.github.aganunu.watchlistnative.NativePlaybackPolicy;
public final class NativePlaybackPolicyTest {
    private static int count=0;
    private static void check(boolean ok,String name){if(!ok)throw new AssertionError(name);count++;System.out.println("PASS: "+name);}
    public static void main(String[] args){
        for(int v:new int[]{480,720,1080,2160})check(NativePlaybackPolicy.qualityCap(v)==v,"supported quality cap "+v);
        for(int v:new int[]{-1,0,1,999,Integer.MAX_VALUE})check(NativePlaybackPolicy.maxHeight(v)==Integer.MAX_VALUE,"invalid or auto cap "+v);
        check(NativePlaybackPolicy.maxHeight(720)==720,"bounded preference");
        var b=new NativePlaybackPolicy.BufferMonitor();
        check(!b.observe(1000,34000,34000),"initial buffer starts timer");
        check(!b.observe(20999,34000,34000),"before stall threshold");
        check(b.observe(21000,34000,34000),"stall threshold exact");
        check(!b.observe(21001,34000,34500),"real progress clears stall");
        check(!b.observe(30000,34000,34750),"small movement accumulates");
        check(!b.observe(40000,34000,35000),"cumulative movement resets timer");
        check(!b.observe(50000,34500,35000),"position advancement resets timer");
        check(!b.observe(70001,1000,2000),"seek backwards resets timer");
        check(!b.observe(100,1000,2000),"monotonic reset handled");
        b.reset();check(!b.observe(100000,1000,2000),"new attempt starts independently");
        check(b.bufferSeconds(35000,38000)==3,"buffer seconds actual difference");
        check(b.bufferSeconds(35000,-9223372036854775807L)==0,"unknown buffer clamps safely");
        check(NativePlaybackPolicy.errorAdvice("ERROR_CODE_IO_BAD_HTTP_STATUS",true).contains("свежей"),"refreshable HTTP error");
        check(!NativePlaybackPolicy.errorAdvice("ERROR_CODE_IO_BAD_HTTP_STATUS",false).contains("свежей"),"nonrefreshable HTTP error");
        check(NativePlaybackPolicy.errorAdvice("ERROR_CODE_DECODING_FAILED",false).contains("Возможно"),"codec guidance conditional");
        check(NativePlaybackPolicy.errorAdvice("ERROR_CODE_IO_NETWORK_CONNECTION_FAILED",false).contains("сеть"),"network guidance");
        check(!NativePlaybackPolicy.errorAdvice(null,false).isEmpty(),"unknown error safe");
        check(NativePlaybackPolicy.validRange("bytes 100-199/200",100),"valid exact range");
        check(NativePlaybackPolicy.validRange("bytes 100-199/*",100),"unknown range total");
        check(!NativePlaybackPolicy.validRange("bytes 100-99/200",100),"backwards range rejected");
        check(!NativePlaybackPolicy.validRange("bytes 100-200/200",100),"range must fit total");
        check(!NativePlaybackPolicy.validRange("bytes 0-199/200",100),"wrong range start rejected");
        check(!NativePlaybackPolicy.validRange("bytes 100-99999999999999999999/*",100),"overflow rejected");
        check(!NativePlaybackPolicy.validRange(null,0),"missing range rejected");
        check(NativePlaybackPolicy.transportAdvice("http",403,true).contains("403"),"HTTP reason safe and exact");
        check(NativePlaybackPolicy.transportAdvice("range",0,false).contains("диапазон"),"range guidance");
        check(NativePlaybackPolicy.transportAdvice("redirect",302,false).contains("перенаправляет"),"redirect not relaxed");
        check(NativePlaybackPolicy.rangeAtEnd("bytes */1249",1249),"416 at verified end is empty");
        check(!NativePlaybackPolicy.rangeAtEnd("bytes */1249",1250),"416 past end stays a failure");
        check(!NativePlaybackPolicy.rangeAtEnd(null,1249),"416 without matching content length stays a failure");
        check(!NativePlaybackPolicy.rangeAtEnd("bytes */9999999999999999999",1249),"416 saturated invalid content length stays a failure");
        check(NativePlaybackPolicy.unsatisfiedRangeSize("bytes */0")==0,"zero-byte size is diagnostic only");
        check(NativePlaybackPolicy.unsatisfiedRangeSize("bytes */2?token=redacted")==-1,"reject unexpected text in Content-Range");
        check(NativePlaybackPolicy.rangeFailureDetails(9000,-1,88,8000).contains("Content-Range: 8000"),"diagnostic retains only numeric range facts");
        System.out.println("NativePlaybackPolicy: "+count+" checks passed.");
    }
}
