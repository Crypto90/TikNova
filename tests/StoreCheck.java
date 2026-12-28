package com.vacuumadventure.game;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/** The part of the Android shell that keeps things (mobile/android/), tried on a computer. Run by tests/test_phone.py with an empty folder. */
public final class StoreCheck {
    private static int failed;

    private interface Try {
        void run() throws IOException;
    }

    private static void check(String what, boolean fine) {
        if (!fine) failed++;
        System.out.println((fine ? "ok   " : "FAIL ") + what);
    }

    private static boolean refused(Try what) {
        try {
            what.run();
            return false;
        } catch (IOException error) {
            return true;
        }
    }

    private static byte[] pack(String... files) throws IOException {
        ByteArrayOutputStream all = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(all)) {
            for (int n = 0; n < files.length; n += 2) {
                zip.putNextEntry(new ZipEntry(files[n]));
                zip.write(files[n + 1].getBytes(StandardCharsets.UTF_8));
                zip.closeEntry();
            }
        }
        return all.toByteArray();
    }

    private static String read(File file) throws IOException {
        return new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8);
    }

    /** A line on which one sign comes every few milliseconds, and never the last one. */
    private static final class Slow extends InputStream {
        volatile boolean begun, ends;

        @Override
        public int read() throws IOException {
            try {
                Thread.sleep(5);
            } catch (InterruptedException error) {
                throw new IOException(error);
            }
            if (ends) return -1;
            begun = true;
            return 'x';
        }

        @Override
        public int read(byte[] to, int at, int many) throws IOException {
            int one = read();
            if (one < 0) return -1;
            to[at] = (byte) one;
            return 1;
        }
    }

    public static void main(String[] given) throws Exception {
        File files = new File(given[0], "files"), cache = new File(given[0], "cache");
        check("the folders", files.mkdirs() && cache.mkdirs());
        Store store = new Store(files, cache);
        check("at first there is nothing", store.texts().isEmpty() && store.levels().isEmpty() && store.file("moon/js/home_moon.js") == null);

        store.keep("home", "{\"a\": 1}");
        store.keep("home", "{\"name\": \"Müller 小さい 🦊\"}");
        store.keep("ui", "");
        check("what was kept last is there, letter for letter", new Store(files, cache).texts().toString().equals("{home={\"name\": \"Müller 小さい 🦊\"}, ui=}"));
        for (String name : new String[] {"../out", "a/b", "", "Home", "a.b", null}) check("not a name: " + name, refused(() -> store.keep(name, "x")));
        Files.write(new File(files, "kept/later.json.tmp").toPath(), new byte[] {1});
        check("what was broken off while it was written is not read", store.texts().size() == 2);

        byte[] raw = pack("js/home_moon.js", "first", "look/moon/dust.webp", "picture");
        Store.Pulled got = store.pull(new ByteArrayInputStream(raw), raw.length);
        check("a file is put aside, with its size", got.size == raw.length && got.sha256.length() == 64);
        check("and with the sum everybody else gets", store.pull(new ByteArrayInputStream("abc".getBytes(StandardCharsets.UTF_8)), 9).sha256.equals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"));
        check("what is too large is not read to its end, and shows it", store.pull(new ByteArrayInputStream(new byte[900_000]), 1000).size > 1000 && new File(cache, "aside.zip").length() < 200_000);
        store.pull(new ByteArrayInputStream(raw), raw.length);
        check("the names and the sizes", store.names().toString().equals("{js/home_moon.js=5, look/moon/dust.webp=7}"));
        check("a new level", !store.unpack("moon", "about the first") && read(store.file("moon/js/home_moon.js")).equals("first") && store.levels().toString().equals("{moon=about the first}"));
        check("the file from the shop is gone then", !new File(cache, "aside.zip").exists());

        store.pull(new ByteArrayInputStream(pack("js/home_moon.js", "second")), 9999);
        check("a newer one takes its place, with nothing left of the old one", store.unpack("moon", "about the second") && read(store.file("moon/js/home_moon.js")).equals("second") && store.file("moon/look/moon/dust.webp") == null);
        store.pull(new ByteArrayInputStream(pack("js/home_moon.js", "third", "../../kept/home.json", "bad")), 9999);
        check("nothing gets out of its folder", refused(() -> store.unpack("moon", "about the third")) && store.texts().get("home").contains("Müller"));
        check("and then the old level stays", read(store.file("moon/js/home_moon.js")).equals("second") && store.levels().get("moon").equals("about the second"));
        store.pull(new ByteArrayInputStream(new byte[] {80, 75, 3, 4, 9, 9}), 9999);
        check("what is not a pack", refused(() -> store.unpack("moon", "x")) || read(store.file("moon/js/home_moon.js")).equals("second"));
        check("nor is that a level", refused(() -> store.unpack("../moon", "x")) && refused(() -> store.unpack("", "x")));
        check("a file outside is not given away", store.file("../kept/home.json") == null && store.file("moon/../../kept/home.json") == null && store.file("moon") == null && store.file("") == null);

        check("a download that was broken off", new File(files, "packs/pirate.new/js").mkdirs() && new File(files, "packs/market").mkdirs());
        check("is cleared away at the next start", new Store(files, cache).levels().toString().equals("{moon=about the second}") && new File(files, "packs").list().length == 1);

        long since = System.nanoTime();
        check("an answer that is never done is given up", refused(() -> Store.all(new Slow(), 1_000_000, 100)) && System.nanoTime() - since < 5_000_000_000L);
        check("and one that is too long", refused(() -> Store.all(new ByteArrayInputStream(new byte[70_000]), 69_999, 60_000)) && Store.all(new ByteArrayInputStream(new byte[70_000]), 70_000, 60_000).length == 70_000);
        Slow line = new Slow();
        Thread loads = new Thread(() -> refused(() -> store.pull(line, 1_000_000))), keeps = new Thread(() -> refused(() -> store.keep("home", "during a download")));
        loads.setDaemon(true);
        keeps.setDaemon(true);
        loads.start();
        while (!line.begun) Thread.sleep(1);
        keeps.start();
        keeps.join(3000);
        check("what the page keeps does not wait for a level that is loaded", loads.isAlive() && read(new File(files, "kept/home.json")).equals("during a download"));
        line.ends = true;
        loads.join(3000);
        check("which arrives all the same", !loads.isAlive() && new File(cache, "aside.zip").length() > 0);

        store.drop();
        check("given back: the levels are gone, the rest stays", store.levels().isEmpty() && store.texts().size() == 2);
        System.out.println(failed == 0 ? "all fine" : failed + " failed");
        System.exit(failed == 0 ? 0 : 1);
    }
}
