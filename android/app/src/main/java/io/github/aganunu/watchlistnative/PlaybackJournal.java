package io.github.aganunu.watchlistnative;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** App-private delivery queue for identities, clocks and bounded display metadata. */
final class PlaybackJournal {
    private static final int LIMIT = 48;
    private static final long MAX_AGE = 7L * 24 * 60 * 60 * 1000;
    private static final long MAX_DURATION = 7L * 24 * 60 * 60 * 1000;
    private final SharedPreferences store;

    PlaybackJournal(Context context) {
        store = context.getSharedPreferences("native_playback_checkpoints_v1", Context.MODE_PRIVATE);
    }

    static boolean isOwner(String owner) {
        return owner != null && owner.matches("local|account:[a-zA-Z0-9-]{1,80}");
    }

    private static void copyDisplayText(JSONObject from, JSONObject to, String key) throws JSONException {
        Object raw=from.opt(key);
        if (!(raw instanceof String)) return;
        String value=((String) raw).trim();
        if (!value.isEmpty() && value.length()<=150 && !value.contains("://") &&
            !value.matches("(?is).*(blob|data|file|content|javascript):.*") &&
            value.codePoints().noneMatch(Character::isISOControl)) to.put(key,value);
    }

    static JSONObject request(JSONObject input) throws JSONException {
        JSONObject target = input.optJSONObject("target");
        String owner = input.optString("owner");
        if (!isOwner(owner) || target == null) return null;
        String kind = target.optString("kind"), identity = target.optString("identityKey");
        String media = "episode".equals(kind) ? "tv" : "movie";
        if (!("episode".equals(kind) || "movie".equals(kind)) || identity.isEmpty() || identity.length() > 700) return null;
        String tmdb = target.optString("tmdbId");
        if (!tmdb.matches("[1-9][0-9]{0,11}")) tmdb = "";
        if (!identity.startsWith("library:") && !identity.equals("tmdb:" + media + ":" + tmdb)) return null;
        if (identity.endsWith(":") || identity.contains("://") || identity.codePoints().anyMatch(Character::isISOControl)) return null;
        JSONObject normalized = new JSONObject().put("kind",kind).put("mediaType",media).put("identityKey",identity);
        if (!tmdb.isEmpty()) normalized.put("tmdbId",tmdb);
        copyDisplayText(target,normalized,"title");
        String year=target.optString("year");
        if (year.matches("[0-9]{4}")) normalized.put("year",year);
        String libraryId=target.optString("libraryId");
        if(!libraryId.isEmpty()&&libraryId.length()<=700&&!libraryId.contains("://")&&
            libraryId.codePoints().noneMatch(Character::isISOControl))normalized.put("libraryId",libraryId);
        if ("episode".equals(kind)) {
            int season = target.optInt("seasonNumber"), episode = target.optInt("episodeNumber");
            if (season < 1 || season > 10000 || episode < 1 || episode > 10000) return null;
            normalized.put("seasonNumber",season).put("episodeNumber",episode);
            copyDisplayText(target,normalized,"episodeTitle");
        }
        return new JSONObject().put("owner",owner).put("target",normalized).put("startedAt",input.optLong("startedAt"));
    }

    private JSONObject row(String value) {
        try { return new JSONObject(value); } catch (JSONException | NullPointerException invalid) { return null; }
    }

    synchronized boolean record(String session, JSONObject request, long position, long duration, boolean ended, boolean deliberate) {
        if (session == null || request == null || !session.matches("[0-9a-f]{32}") ||
            position < 0 || duration <= 0 || duration > MAX_DURATION) return false;
        JSONObject previous = row(store.getString(session,null));
        long now = Math.max(System.currentTimeMillis(), previous == null ? 0 : previous.optLong("recordedAt")+1);
        if (previous != null && previous.optLong("positionMs") == position && previous.optLong("durationMs") == duration &&
            previous.optBoolean("ended") == ended && previous.optBoolean("deliberate") == deliberate) return true;
        try {
            JSONObject value = new JSONObject().put("session",session).put("owner",request.getString("owner"))
                .put("target",request.getJSONObject("target")).put("startedAt",request.optLong("startedAt")).put("positionMs",Math.min(position,duration))
                .put("durationMs",duration).put("ended",ended).put("deliberate",deliberate)
                .put("recordedAt",now).put("revision",previous == null ? 1 : previous.getInt("revision") + 1);
            SharedPreferences.Editor edit = store.edit();
            List<JSONObject> live = live(edit,now);
            live.removeIf(item -> session.equals(item.optString("session")));
            for (int i=0; i <= live.size()-LIMIT; ++i) edit.remove(live.get(i).optString("session"));
            return edit.putString(session,value.toString()).commit();
        } catch (JSONException invalid) { return false; }
    }

    synchronized JSONArray pending(String owner) {
        SharedPreferences.Editor edit = store.edit();
        JSONArray result = new JSONArray();
        for (JSONObject entry : live(edit,System.currentTimeMillis())) {
            if (owner.equals(entry.optString("owner"))) result.put(entry);
        }
        edit.apply();
        return result;
    }

    synchronized void acknowledge(String owner, JSONArray acknowledgments) {
        SharedPreferences.Editor edit = store.edit();
        for (int i=0; i<acknowledgments.length() && i<LIMIT; ++i) {
            JSONObject ack = acknowledgments.optJSONObject(i);
            if (ack == null) continue;
            String session = ack.optString("session");
            JSONObject entry = row(store.getString(session,null));
            if (entry != null && owner.equals(entry.optString("owner")) &&
                ack.optInt("revision",-1) == entry.optInt("revision")) edit.remove(session);
        }
        edit.apply();
    }

    private List<JSONObject> live(SharedPreferences.Editor edit, long now) {
        List<JSONObject> entries = new ArrayList<>();
        store.getAll().forEach((key,value) -> {
            JSONObject entry = value instanceof String ? row((String)value) : null;
            if (entry == null || now - entry.optLong("recordedAt") > MAX_AGE) edit.remove(key);
            else entries.add(entry);
        });
        entries.sort((a,b) -> Long.compare(a.optLong("recordedAt"),b.optLong("recordedAt")));
        return entries;
    }
}
