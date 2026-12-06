package io.github.aganunu.watchlistnative;

import android.media.MediaCodecInfo;
import android.media.MediaCodecList;
import java.util.LinkedHashMap;
import java.util.Map;
import org.json.JSONObject;

/** Coarse decoder sizes for local source ranking. Media3 still verifies actual tracks. */
final class DecoderProfile {
    private static String snapshot;

    static synchronized String json() {
        if (snapshot != null) return snapshot;
        Map<String, Integer> heights = new LinkedHashMap<>();
        for (MediaCodecInfo codec : new MediaCodecList(MediaCodecList.REGULAR_CODECS).getCodecInfos()) {
            if (codec.isEncoder()) continue;
            for (String type : codec.getSupportedTypes()) {
                String name;
                switch (type) {
                    case "video/avc": name = "h264"; break;
                    case "video/hevc": name = "hevc"; break;
                    case "video/x-vnd.on2.vp8": name = "vp8"; break;
                    case "video/x-vnd.on2.vp9": name = "vp9"; break;
                    case "video/av01": name = "av1"; break;
                    default: continue;
                }
                try {
                    MediaCodecInfo.VideoCapabilities video = codec.getCapabilitiesForType(type).getVideoCapabilities();
                    if (video == null) continue;
                    for (int height : new int[]{2160,1080,720,480}) {
                        if (video.areSizeAndRateSupported(height * 16 / 9, height, 30)) {
                            heights.merge(name, height, Math::max);
                            break;
                        }
                    }
                } catch (IllegalArgumentException ignored) {}
            }
        }
        // An unknown codec stays unknown. No absence is treated as a hard exclusion.
        snapshot = new JSONObject(heights).toString();
        return snapshot;
    }
}
