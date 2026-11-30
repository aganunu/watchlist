package io.github.aganunu.watchlistnative;

/** TV playback never needs an independent Back button except for errors. */
public final class PlayerOverlayPolicy {
    private PlayerOverlayPolicy() {}
    public static boolean showBack(boolean tv, boolean controllerVisible, boolean failed) {
        return failed || (!tv && controllerVisible);
    }
    public static boolean showTop(boolean tv, boolean controllerVisible, boolean failed, boolean statusVisible) {
        return showBack(tv, controllerVisible, failed) || statusVisible;
    }
}
