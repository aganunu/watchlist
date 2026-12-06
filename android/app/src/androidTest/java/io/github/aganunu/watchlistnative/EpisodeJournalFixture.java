package io.github.aganunu.watchlistnative;

import android.content.Context;
import android.content.ContextWrapper;
import android.content.SharedPreferences;
import org.json.JSONArray;
import org.json.JSONObject;

/** Verifies the exact per-episode journal in an isolated preference file. */
final class EpisodeJournalFixture {
    static void run(Context context) throws Exception {
        Context isolated = new ContextWrapper(context) {
            @Override public SharedPreferences getSharedPreferences(String name, int mode) {
                return super.getSharedPreferences("watchlist_instrumentation_episode_journal", mode);
            }
        };
        SharedPreferences scratch = isolated.getSharedPreferences("", Context.MODE_PRIVATE);
        scratch.edit().clear().commit();
        try {
            PlaybackJournal journal = new PlaybackJournal(isolated);
            String owner = "account:fixture", first = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", second = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
            JSONObject episodeOne = record(owner, 1, 1);
            JSONObject episodeTwo = record(owner, 1, 2);
            check(episodeOne != null && episodeTwo != null, "Exact season and episode normalized");
            check(journal.record(first, episodeOne, 31000, 120000, false, false), "First episode committed");
            check(journal.record(second, episodeTwo, 54000, 120000, false, false), "Second episode committed");

            PlaybackJournal opened = new PlaybackJournal(isolated);
            JSONArray rows = opened.pending(owner);
            check(rows.length() == 2, "Both episodes available after reopening the journal");
            check(opened.pending("account:another").length() == 0, "Other account cannot read records");
            check(position(rows, 1) == 31000 && position(rows, 2) == 54000, "Positions isolated by episode");
            check(opened.record(second, episodeTwo, 58000, 120000, false, false), "Updated second episode");
            opened.acknowledge(owner,new JSONArray().put(new JSONObject().put("session",second).put("revision",1)));
            check(position(opened.pending(owner),2) == 58000, "Stale receipt cannot erase newer position");
        } finally {
            scratch.edit().clear().commit();
        }
    }

    private static JSONObject record(String owner, int season, int episode) throws Exception {
        return PlaybackJournal.request(new JSONObject().put("owner",owner).put("startedAt",System.currentTimeMillis())
            .put("target",new JSONObject().put("kind","episode").put("identityKey","tmdb:tv:12345").put("tmdbId",12345)
                .put("seasonNumber",season).put("episodeNumber",episode)));
    }

    private static long position(JSONArray rows, int episode) throws Exception {
        for(int i=0;i<rows.length();i++){
            JSONObject row=rows.getJSONObject(i);
            if(row.getJSONObject("target").getInt("episodeNumber")==episode) return row.getLong("positionMs");
        }
        throw new AssertionError("Episode missing from journal");
    }

    private static void check(boolean passed, String label) {
        if(!passed) throw new AssertionError(label);
    }
}
