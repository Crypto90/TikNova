package com.vacuumadventure.game;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.TreeMap;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * What stays on the device: the texts the page wants to keep, and the levels that were unpacked. What they mean only the page knows
 * (static/js/alone/phone.js, levels.js). Nothing of Android is used in here, so that tests/test_phone.py can try it on a computer.
 */
final class Store {
    private static final String PACK = "pack.json";
    private static final int MOST_FILES = 1000;
    private static final long MOST_BYTES = 3L * 80 * 1024 * 1024;
    private final File kept, packs, aside;

    /** What a file that was put aside is: its size and its SHA-256. */
    static final class Pulled {
        final long size;
        final String sha256;

        Pulled(long size, String sha256) {
            this.size = size;
            this.sha256 = sha256;
        }
    }

    Store(File files, File cache) throws IOException {
        kept = new File(files, "kept");
        packs = new File(files, "packs");
        aside = new File(cache, "aside.zip");
        if (!(kept.isDirectory() || kept.mkdirs()) || !(packs.isDirectory() || packs.mkdirs())) throw new IOException("no room for the player's data");
    }

    static boolean isName(String name) {
        return name != null && name.matches("[a-z0-9_]{1,40}");
    }

    // ── Texts ──

    synchronized Map<String, String> texts() {
        Map<String, String> all = new TreeMap<>();
        File[] files = kept.listFiles();
        if (files != null) for (File file : files) {
            String name = file.getName();
            if (!name.endsWith(".json")) continue;
            try {
                all.put(name.substring(0, name.length() - 5), text(file));
            } catch (IOException error) { /* what cannot be read is as if it was never kept */ }
        }
        return all;
    }

    /** Never half: it is written beside the old one, and then takes its place. */
    synchronized void keep(String name, String text) throws IOException {
        if (!isName(name)) throw new IOException("not a name: " + name);
        write(new File(kept, name + ".json"), text);
    }

    // ── Levels ──

    synchronized Map<String, String> levels() {
        Map<String, String> all = new TreeMap<>();
        File[] folders = packs.listFiles();
        if (folders != null) for (File folder : folders) {
            if (!isName(folder.getName())) remove(folder);         // left over from a download that was broken off
            else try {
                all.put(folder.getName(), text(new File(folder, PACK)));
            } catch (IOException error) {
                remove(folder);
            }
        }
        return all;
    }

    /** A file of a level that is there, or null. The path is what stands behind /levels/home/ in the address. */
    File file(String path) throws IOException {
        File file = new File(packs, path);
        return inside(packs, file) && file.isFile() ? file : null;
    }

    /** Put what comes from the shop aside. One byte more than allowed is enough to know that it is too much. This can take minutes: only another file has to
     *  wait for it, not what the page wants to keep meanwhile. */
    Pulled pull(InputStream from, long most) throws IOException {
        synchronized (aside) {
            return put(from, most);
        }
    }

    private Pulled put(InputStream from, long most) throws IOException {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            long size = 0;
            try (OutputStream to = new FileOutputStream(aside)) {
                byte[] part = new byte[65536];
                for (int got; size <= most && (got = from.read(part)) >= 0; size += got) {
                    to.write(part, 0, got);
                    digest.update(part, 0, got);
                }
            }
            StringBuilder hex = new StringBuilder();
            for (byte one : digest.digest()) hex.append(String.format("%02x", one));
            return new Pulled(size, hex.toString());
        } catch (NoSuchAlgorithmException error) {
            throw new IOException(error);
        }
    }

    /** What is in the file that was put aside: the names with their sizes, as they really are and not as the file says. */
    synchronized Map<String, Long> names() throws IOException {
        Map<String, Long> all = new LinkedHashMap<>();
        long sum = 0;
        byte[] part = new byte[65536];
        try (ZipInputStream zip = new ZipInputStream(new FileInputStream(aside))) {
            for (ZipEntry entry; (entry = zip.getNextEntry()) != null; ) {
                long size = 0;
                for (int got; (got = zip.read(part)) >= 0; size += got) if (sum + size > MOST_BYTES) throw new IOException("too much");
                sum += size;
                all.put(entry.getName(), size);
                if (all.size() > MOST_FILES) throw new IOException("too many files");
            }
        }
        return Collections.unmodifiableMap(all);
    }

    /** Unpack what was put aside as this level, with a text that says what it is. True if there was one before. */
    synchronized boolean unpack(String level, String text) throws IOException {
        if (!isName(level)) throw new IOException("not a level: " + level);
        File place = new File(packs, level), fresh = new File(packs, level + ".new"), old = new File(packs, level + ".old");
        remove(fresh);
        remove(old);
        long sum = 0;
        byte[] part = new byte[65536];
        try (ZipInputStream zip = new ZipInputStream(new FileInputStream(aside))) {
            for (ZipEntry entry; (entry = zip.getNextEntry()) != null; ) {
                File file = new File(fresh, entry.getName());
                if (entry.isDirectory()) continue;
                if (!inside(fresh, file) || !(file.getParentFile().isDirectory() || file.getParentFile().mkdirs())) throw new IOException("does not belong there: " + entry.getName());
                try (OutputStream to = new FileOutputStream(file)) {
                    for (int got; (got = zip.read(part)) >= 0; sum += got) {
                        if (sum > MOST_BYTES) throw new IOException("too much");
                        to.write(part, 0, got);
                    }
                }
            }
            write(new File(fresh, PACK), text);
        } catch (IOException | RuntimeException error) {
            remove(fresh);
            throw error;
        }
        boolean before = place.isDirectory();
        if (before && !place.renameTo(old)) throw new IOException("the old one does not go");
        if (!fresh.renameTo(place)) {
            if (before && !old.renameTo(place)) throw new IOException("neither the old one nor the new one");
            throw new IOException("the new one does not come");
        }
        remove(old);
        if (!aside.delete()) aside.deleteOnExit();
        return before;
    }

    synchronized void drop() {
        File[] folders = packs.listFiles();
        if (folders != null) for (File folder : folders) remove(folder);
    }

    // ── Files ──

    private static boolean inside(File folder, File file) throws IOException {
        return file.getCanonicalPath().startsWith(folder.getCanonicalPath() + File.separator);
    }

    private static String text(File file) throws IOException {
        try (InputStream from = new FileInputStream(file)) {
            return new String(all(from, Long.MAX_VALUE, Integer.MAX_VALUE), StandardCharsets.UTF_8);
        }
    }

    /** Everything that comes, but no more than so many bytes, and not for longer than so many milliseconds: a server that sends one sign now and then is never done. */
    static byte[] all(InputStream from, long most, long within) throws IOException {
        ByteArrayOutputStream all = new ByteArrayOutputStream();
        long since = System.nanoTime();
        byte[] part = new byte[65536];
        for (int got; (got = from.read(part)) >= 0; ) {
            all.write(part, 0, got);
            if (all.size() > most) throw new IOException("too much");
            if ((System.nanoTime() - since) / 1_000_000 > within) throw new IOException("too slow");
        }
        return all.toByteArray();
    }

    private static void write(File file, String text) throws IOException {
        File beside = new File(file.getPath() + ".tmp");
        try (FileOutputStream to = new FileOutputStream(beside)) {
            to.write(text.getBytes(StandardCharsets.UTF_8));
            to.getFD().sync();
        }
        if (!beside.renameTo(file)) throw new IOException("cannot be written: " + file.getName());
    }

    private static void remove(File what) {
        File[] files = what.listFiles();
        if (files != null) for (File file : files) remove(file);
        what.delete();
    }
}
