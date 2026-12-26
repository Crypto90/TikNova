package com.vacuumadventure.game;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInstaller;
import android.os.Build;
import android.util.Log;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/**
 * A newer version of the game: fetched from where it is published, compared with the checksum that is named there, and handed to Android. Android takes it
 * only if it is signed with the same key as this one, and asks the player first. What a newer version is, the page decides (static/js/alone/versions.js).
 */
final class Updates extends BroadcastReceiver {
    private static final String FROM = "https://github.com/Crypto90/VacuumAdventure/releases/download/", SAID = "com.vacuumadventure.game.UPDATE", LOG = "VacuumAdventure";
    private static final long MOST = 800L * 1024 * 1024;
    private final Activity app;
    private final Pads.Page page;
    private Intent question;                                      // Android wants to ask the player, who is looking at something else
    private boolean front = true;

    Updates(Activity app, Pads.Page page) {
        this.app = app;
        this.page = page;
        IntentFilter words = new IntentFilter(SAID);
        if (Build.VERSION.SDK_INT >= 33) app.registerReceiver(this, words, Context.RECEIVER_NOT_EXPORTED);
        else listen(words);
    }

    /** Before Android 13 there was no word for "only from this app". The answer is still addressed to it alone, and nothing but a question of Android's is taken from it. */
    @SuppressWarnings("UnspecifiedRegisterReceiverFlag")
    private void listen(IntentFilter words) {
        app.registerReceiver(this, words);
    }

    void end() {
        app.unregisterReceiver(this);
    }

    void front(boolean here) {
        front = here;
        if (here && question != null) ask(question);
    }

    /** Takes as long as the download. When it is back, Android has the package. */
    void install(String address, long size, String wanted) throws IOException {
        if (!address.startsWith(FROM) || size <= 0 || size > MOST || !wanted.matches("[0-9a-f]{64}")) throw new IOException("this is not an update");
        PackageInstaller installer = app.getPackageManager().getPackageInstaller();
        for (PackageInstaller.SessionInfo old : installer.getMySessions()) forget(installer, old.getSessionId());      // the player has closed the game in the middle of one
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(app.getPackageName());
        params.setSize(size);
        int number = installer.createSession(params);
        boolean handed = false;
        try (PackageInstaller.Session session = installer.openSession(number)) {
            if (!fetch(address, size, session).equals(wanted)) throw new IOException("damaged");
            Intent answer = new Intent(SAID).setPackage(app.getPackageName());
            int open = Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0;      // Android writes its question into it
            session.commit(PendingIntent.getBroadcast(app, number, answer, PendingIntent.FLAG_UPDATE_CURRENT | open).getIntentSender());
            handed = true;
        } finally {
            if (!handed) forget(installer, number);
        }
    }

    private static void forget(PackageInstaller installer, int number) {
        try {
            installer.abandonSession(number);
        } catch (RuntimeException error) {
            Log.i(LOG, "it is gone already: " + error);
        }
    }

    private String fetch(String address, long size, PackageInstaller.Session session) throws IOException {
        HttpURLConnection line = (HttpURLConnection) new URL(address).openConnection();      // follows to where GitHub keeps its files, and never from a secure line to another
        line.setConnectTimeout(15000);
        line.setReadTimeout(30000);
        line.setRequestProperty("User-Agent", "VacuumAdventure/" + BuildConfig.VERSION);
        try {
            if (line.getResponseCode() != 200) throw new IOException("answered with " + line.getResponseCode());
            MessageDigest sum = MessageDigest.getInstance("SHA-256");
            long done = 0;
            int told = -1;
            try (InputStream from = line.getInputStream(); OutputStream to = session.openWrite("game", 0, size)) {
                byte[] part = new byte[1 << 16];
                for (int n; (n = from.read(part)) > 0; ) {
                    done += n;
                    if (done > size) throw new IOException("damaged");
                    to.write(part, 0, n);
                    sum.update(part, 0, n);
                    int percent = (int) (done * 100 / size);
                    if (percent != told) page.hear("version_part", told = percent);
                }
                session.fsync(to);
            }
            if (done != size) throw new IOException("it broke off");
            StringBuilder text = new StringBuilder();
            for (byte one : sum.digest()) text.append(Character.forDigit(one >> 4 & 15, 16)).append(Character.forDigit(one & 15, 16));
            return text.toString();
        } catch (NoSuchAlgorithmException never) {
            throw new IllegalStateException(never);
        } finally {
            line.disconnect();
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onReceive(Context context, Intent said) {
        int status = said.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent wanted = Build.VERSION.SDK_INT >= 33 ? said.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class) : said.getParcelableExtra(Intent.EXTRA_INTENT);
            if (front) ask(wanted);
            else question = wanted;
        } else if (status != PackageInstaller.STATUS_SUCCESS) {      // after a success nobody is here any more to hear of it
            Log.w(LOG, "no update: " + status + " " + said.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
            tell(status == PackageInstaller.STATUS_FAILURE_ABORTED ? "declined" : status == PackageInstaller.STATUS_FAILURE_CONFLICT || status == PackageInstaller.STATUS_FAILURE_INCOMPATIBLE ? "other"
                : status == PackageInstaller.STATUS_FAILURE_STORAGE ? "full" : "failed");
        }
    }

    private void ask(Intent wanted) {
        question = null;
        try {
            app.startActivity(wanted);
        } catch (RuntimeException error) {
            Log.w(LOG, "the question could not be shown", error);
            tell("failed");
        }
    }

    private void tell(String why) {
        page.hear("version_ended", "\"" + why + "\"");
    }
}
