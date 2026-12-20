package io.github.aganunu.watchlistnative;

import java.util.Arrays;

public final class TorrentMp4IndexTest {
    private static int count;
    private static void check(boolean condition, String name) {
        if (!condition) throw new AssertionError(name);
        count++;
    }
    public static void main(String[] args) throws Exception {
        String local = "http://127.0.0.1:8090";
        String path = "/stream/Test.mp4?link="+"a".repeat(40)+"&index=2&play";
        String scope = "local|episode:1:2";
        TorrentMp4Index first = TorrentMp4Index.forTorrent(scope, local+path);
        check(first != null, "validated local MP4");
        check(TorrentMp4Index.forTorrent(null,local+path) == null,"requires profile");
        check(TorrentMp4Index.forTorrent(scope, "https://example.org"+path) == null,"no remote files");
        check(TorrentMp4Index.forTorrent(scope, local+path+"&foo=1") == null,"reject extra params");
        check(TorrentMp4Index.forTorrent(scope, local+path.replace("mp4","mkv")) == null,"MP4 only");
        check(first.capture(0,16,16)==null && first.capture(48,16,65)==null,"terminal ranges only");
        check(first.capture(48,16,-1)==null && first.capture(48,2097153,2097201)==null,"known bounded size");
        byte[] atom = {0,0,0,16,'m','o','o','v',0,0,0,8,'f','r','e','e'};
        byte[] wrong = atom.clone();
        wrong[5]='d';
        first.capture(48,16,64).append(wrong,0,16);
        check(!first.rendered(1),"never retain media bytes");
        wrong=atom.clone();
        wrong[3]=15;
        first.capture(48,16,64).append(wrong,0,16);
        check(!first.rendered(1),"wrong atom size");
        TorrentMp4Index.Capture record=first.capture(48,16,64);
        record.append(atom,0,3);
        record.append(atom,3,9);
        check(!first.rendered(2),"incomplete index");
        record.append(atom,12,4);
        check(first.lookup(48,64,3)==null,"unconfirmed transport cannot prime index");
        check(first.rendered(10),"commit after frame");
        TorrentMp4Index again=TorrentMp4Index.forTorrent(scope,local+path);
        check(Arrays.equals(again.lookup(48,64,11).readAllBytes(),atom),"exact bytes even across fragmented header");
        check(again.lookup(47,64,11)==null && again.lookup(48,-1,11)==null && again.lookup(48,65,11)==null,"live size and offset required");
        check(TorrentMp4Index.forTorrent("new|episode:1:2",local+path).lookup(48,64,11)==null,"profile isolation");
        check(TorrentMp4Index.forTorrent(scope,local+path.replace("index=2","index=3")).lookup(48,64,11)==null,"another file");
        check(TorrentMp4Index.forTorrent(scope,local+path.replace("aa","bb")).lookup(48,64,11)==null,"another release");
        check(TorrentMp4Index.forTorrent(scope,StreamPolicy.ENGINE+path).lookup(48,64,11)==null,"engine isolation");
        check(again.lookup(48,64,300010)==null && again.lookup(48,64,9)==null,"expiry and clock changes");
        again.invalidate();
        check(first.lookup(48,64,12)==null,"error invalidation");
        System.out.println("TorrentMp4Index: "+count+" checks passed.");
    }
}
