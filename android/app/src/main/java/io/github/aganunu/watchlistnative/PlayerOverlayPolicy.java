package io.github.aganunu.watchlistnative;

/** TV playback never needs an independent Back button except for errors. */
public final class PlayerOverlayPolicy {
    private PlayerOverlayPolicy() {}
    public static boolean focusStallActions(boolean tv, boolean stalled, boolean alreadyVisible, boolean controllerVisible) {
        return tv && stalled && !alreadyVisible && !controllerVisible;
    }
    public static boolean useTransportKeys(boolean tv, boolean controllerVisible, boolean actionsFocused) {
        return tv && !controllerVisible && !actionsFocused;
    }
    public static boolean showBack(boolean tv, boolean controllerVisible, boolean failed) {
        return failed || (!tv && controllerVisible);
    }
    public static boolean showTop(boolean tv, boolean controllerVisible, boolean failed, boolean statusVisible) {
        return showBack(tv, controllerVisible, failed) || statusVisible;
    }
}
