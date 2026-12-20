import io.github.aganunu.watchlistnative.NativePlaybackPolicy;
public final class NativePlaybackPolicyTest {
    private static int count=0;
    private static void check(boolean ok,String name){if(!ok)throw new AssertionError(name);count++;System.out.println("PASS: "+name);}
    public static void main(String[] args){
        check(NativePlaybackPolicy.offerTorrentChoice(true,true,false,true,false),"switch failed torrent");
        check(NativePlaybackPolicy.offerTorrentChoice(true,true,false,false,true),"switch stalled torrent");
        check(!NativePlaybackPolicy.offerTorrentChoice(true,true,false,false,false),"playing torrent is undisturbed");
        check(!NativePlaybackPolicy.offerTorrentChoice(true,false,false,true,false),"ordinary URL has no torrent action");
        check(!NativePlaybackPolicy.offerTorrentChoice(false,true,false,true,false),"no return to absent picker");
        check(!NativePlaybackPolicy.offerTorrentChoice(true,true,true,false,true),"completion has priority");
        for(int v:new int[]{480,720,1080,2160})check(NativePlaybackPolicy.qualityCap(v)==v,"supported quality cap "+v);
        for(int v:new int[]{-1,0,1,999,Integer.MAX_VALUE})check(NativePlaybackPolicy.maxHeight(v)==Integer.MAX_VALUE,"invalid or auto cap "+v);
        check(NativePlaybackPolicy.maxHeight(720)==720,"bounded preference");
        long sleep=NativePlaybackPolicy.sleepDeadline(2000,15);
        check(sleep==902000&&!NativePlaybackPolicy.sleepExpired(sleep,sleep-1),"sleep timer uses a monotonic deadline");
        check(NativePlaybackPolicy.sleepExpired(sleep,sleep),"sleep expiry occurs exactly at deadline");
        check(NativePlaybackPolicy.sleepDeadline(2000,0)==0&&!NativePlaybackPolicy.sleepExpired(0,2000),"sleep timer can be cancelled");
        check(NativePlaybackPolicy.sleepDeadline(2000,1)==0,"unrecognised timer duration ignored");
        check(NativePlaybackPolicy.seekRepeatMultiplier(399,400)==0,"brief hold cannot repeat");
        check(NativePlaybackPolicy.seekRepeatMultiplier(3000,399)==0,"repeat requests are throttled");
        check(NativePlaybackPolicy.seekRepeatMultiplier(400,400)==1,"repeat starts at the configured step");
        check(NativePlaybackPolicy.seekRepeatMultiplier(1200,400)==2,"hold accelerates after 1.2 seconds");
        check(NativePlaybackPolicy.seekRepeatMultiplier(60000,400)==4,"hold acceleration is capped");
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
        check(NativePlaybackPolicy.retryAfterMs("12",0)==12000,"rate limit delay in seconds");
        check(NativePlaybackPolicy.retryAfterMs("Thu, 01 Jan 1970 00:01:00 GMT",10000)==50000,"rate limit HTTP date");
        check(NativePlaybackPolicy.retryAfterMs("Thu, 01 Jan 1970 00:01:00 GMT garbage",0)==-1,"malformed retry date rejected");
        check(NativePlaybackPolicy.retryAfterMs("99999999999999999999",0)==Long.MAX_VALUE,"retry delay overflow cannot bypass limit");
        NativePlaybackPolicy.RetryBudget budget=new NativePlaybackPolicy.RetryBudget();
        check(budget.reserve(6000)==6000&&budget.reserve(-1)==4000&&budget.reserve(1)==-1,"bounded per player");
        check(new NativePlaybackPolicy.RetryBudget().reserve(21000)==-1,"long delay remains manual");
        check(NativePlaybackPolicy.rateLimitDelayMs(0,8000)==8000,"retry respects server delay");
        check(NativePlaybackPolicy.rateLimitDelayMs(1,-1)==4000,"second retry uses backoff");
        check(NativePlaybackPolicy.rateLimitDelayMs(2,0)==-1,"no third rate limit retry");
        check(NativePlaybackPolicy.rateLimitDelayMs(0,21000)==-1,"long server delay never shortened");
        check(NativePlaybackPolicy.remainingWallSeconds(20_000,80_000,1.5f)==40,"finishing estimate respects playback speed");
        check(NativePlaybackPolicy.remainingWallSeconds(20_000,-1,1f)==-1,"no finish estimate without duration");
        check(NativePlaybackPolicy.remainingWallSeconds(80_001,80_000,1f)==0,"finish estimate cannot be negative");
        check(NativePlaybackPolicy.seekStepSeconds(0)==5,"invalid device step falls back to five seconds");
        check(NativePlaybackPolicy.seekStepSeconds(15)==15,"supported device seek step");
        check(NativePlaybackPolicy.validRange("bytes 100-199/200",100),"valid exact range");
        check(NativePlaybackPolicy.segmentEnd(false,10000,30000,20000,120000)==30000,"intro active in its exact window");
        check(NativePlaybackPolicy.segmentEnd(false,10000,30000,30000,120000)==-1,"intro no longer active at its end");
        check(NativePlaybackPolicy.segmentEnd(true,60000,90000,70000,120000)==-1,"mid-film marker is not credits");
        check(NativePlaybackPolicy.segmentEnd(true,100000,120000,110000,120000)==120000,"credits can end at EOF");
        check(NativePlaybackPolicy.partialRange("bytes 199-199/200",199,100,1).length==1,"clipped final range");
        check(NativePlaybackPolicy.partialRange("bytes 20-30/200",20,10,11)==null,"response exceeds requested length");
        check(NativePlaybackPolicy.partialRange("bytes 20-30/200",20,11,10)==null,"body length disagrees with range");
        check(NativePlaybackPolicy.partialRange("bytes 20-30/200",20,-1,-1).length==11,"range bounds chunked response");
        NativePlaybackPolicy.ResourceLength known=new NativePlaybackPolicy.ResourceLength();
        check(known.matches(-1)&&known.matches(200)&&known.matches(200)&&!known.matches(199),"resource size change detected across reads");
        NativePlaybackPolicy.ResourceLength file=new NativePlaybackPolicy.ResourceLength();
        check(!file.pastEnd(4293002134L),"unknown size permits a normal request");
        check(file.matches(258111777)&&!file.pastEnd(258111777)&&file.pastEnd(4293002134L),"Xiaomi stale offset blocked, EOF allowed");
        NativePlaybackPolicy.SeekOpen seek=new NativePlaybackPolicy.SeekOpen(true,256806435,258111777);
        check(2L*seek.timeout(120000)<120000&&seek.retry(false)&&!seek.retry(false),"single bounded retry on same open");
        check(!new NativePlaybackPolicy.SeekOpen(true,48,258111777).retry(true),"Back interrupts retry");
        for (NativePlaybackPolicy.SeekOpen ordinary : new NativePlaybackPolicy.SeekOpen[]{
            new NativePlaybackPolicy.SeekOpen(false,48,258111777),new NativePlaybackPolicy.SeekOpen(true,0,258111777),
            new NativePlaybackPolicy.SeekOpen(true,48,-1),new NativePlaybackPolicy.SeekOpen(true,48,48)})
            check(!ordinary.retry(false)&&ordinary.timeout(30000)==30000&&ordinary.timeoutKind().equals("timeout"),"other opens unchanged");
        check(NativePlaybackPolicy.stopTransportRetry(seek.timeoutKind(),0)&&NativePlaybackPolicy.stopTransportRetry("http",416)
            &&NativePlaybackPolicy.stopTransportRetry("range",0)
            &&!NativePlaybackPolicy.stopTransportRetry("network",0),"no stale extractor retry after failed seek");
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
