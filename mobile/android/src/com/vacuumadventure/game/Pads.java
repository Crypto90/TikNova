package com.vacuumadventure.game;

import android.content.Context;
import android.hardware.input.InputManager;
import android.os.Build;
import android.os.CombinedVibration;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.view.Choreographer;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.TreeSet;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Controllers. The page hears of them as it does on a computer (tiknova/pads.py): which ones are there, and what is held on the one
 * that was touched last. How something feels the page says as well; here it only reaches the motors, each of them on its own.
 */
final class Pads implements InputManager.InputDeviceListener, Choreographer.FrameCallback {
    interface Page {
        void hear(String name, Object data);
    }

    private static final int FEEL_MS = 220;                       // the page says it again every 120 ms as long as something is felt
    private final InputManager manager;
    private final Page page;
    private final Map<Integer, Hands> all = new TreeMap<>();
    private int used = -1;
    private boolean waiting, shaking;

    /** What is held on one controller. */
    private static final class Hands {
        final float[] axes = new float[6];                        // left stick, right stick, left trigger, right trigger
        final TreeSet<String> keys = new TreeSet<>(), cross = new TreeSet<>();
        boolean analog;                                           // its triggers say how far they are pulled
    }

    Pads(Context context, Page page) {
        this.page = page;
        manager = (InputManager) context.getSystemService(Context.INPUT_SERVICE);
        manager.registerInputDeviceListener(this, new Handler(Looper.getMainLooper()));
        for (int id : manager.getInputDeviceIds()) meet(id);
    }

    void end() {
        manager.unregisterInputDeviceListener(this);
        feel(new double[4]);
    }

    // ── Which ones are there ──

    private static boolean isPad(InputDevice device) {            // a remote control has a cross, too, but no buttons to play with
        return device != null && !device.isVirtual() && (device.supportsSource(InputDevice.SOURCE_GAMEPAD) || device.supportsSource(InputDevice.SOURCE_JOYSTICK)) && device.hasKeys(KeyEvent.KEYCODE_BUTTON_A)[0];
    }

    private void meet(int id) {
        InputDevice device = manager.getInputDevice(id);
        if (!isPad(device)) {
            all.remove(id);
            return;
        }
        Hands hands = all.containsKey(id) ? all.get(id) : new Hands();
        hands.analog = has(device, MotionEvent.AXIS_LTRIGGER) || has(device, MotionEvent.AXIS_BRAKE);
        all.put(id, hands);
    }

    private static boolean has(InputDevice device, int axis) {
        return device.getMotionRange(axis, InputDevice.SOURCE_JOYSTICK) != null;
    }

    /** Say which ones there are: whenever that changes, and to a page that has just begun. */
    void tell() {
        try {
            JSONArray pads = new JSONArray();
            for (int id : all.keySet()) {
                InputDevice device = manager.getInputDevice(id);
                if (device == null) continue;
                JSONObject one = new JSONObject().put("id", String.valueOf(id)).put("name", device.getName()).put("about", String.format(Locale.ROOT, "%04x:%04x", device.getVendorId(), device.getProductId())).put("shakes", motors(device) > 0);
                if (Build.VERSION.SDK_INT >= 31 && device.getBatteryState().isPresent()) {
                    float left = device.getBatteryState().getCapacity();
                    if (!Float.isNaN(left)) one.put("battery", Math.round(left * 100));
                }
                pads.put(one);
            }
            page.hear("pads", new JSONObject().put("pads", pads).put("used", all.containsKey(used) ? String.valueOf(used) : JSONObject.NULL));
            now();
        } catch (JSONException error) {
            throw new IllegalStateException(error);
        }
    }

    @Override
    public void onInputDeviceAdded(int id) {
        changed(id);
    }

    @Override
    public void onInputDeviceChanged(int id) {
        changed(id);
    }

    @Override
    public void onInputDeviceRemoved(int id) {
        if (all.remove(id) != null) tell();
    }

    private void changed(int id) {
        boolean before = all.containsKey(id);
        meet(id);
        if (before || all.containsKey(id)) tell();
    }

    // ── What is held ──

    private static String name(int key) {
        switch (key) {
            case KeyEvent.KEYCODE_BUTTON_A: return "south";
            case KeyEvent.KEYCODE_BUTTON_B: return "east";
            case KeyEvent.KEYCODE_BUTTON_X: return "west";
            case KeyEvent.KEYCODE_BUTTON_Y: return "north";
            case KeyEvent.KEYCODE_BUTTON_L1: return "shoulder_left";
            case KeyEvent.KEYCODE_BUTTON_R1: return "shoulder_right";
            case KeyEvent.KEYCODE_BUTTON_L2: return "trigger_left";
            case KeyEvent.KEYCODE_BUTTON_R2: return "trigger_right";
            case KeyEvent.KEYCODE_BUTTON_SELECT: return "back";
            case KeyEvent.KEYCODE_BUTTON_START: return "start";
            case KeyEvent.KEYCODE_BUTTON_THUMBL: return "stick_left";
            case KeyEvent.KEYCODE_BUTTON_THUMBR: return "stick_right";
            case KeyEvent.KEYCODE_DPAD_UP: return "up";
            case KeyEvent.KEYCODE_DPAD_DOWN: return "down";
            case KeyEvent.KEYCODE_DPAD_LEFT: return "left";
            case KeyEvent.KEYCODE_DPAD_RIGHT: return "right";
            default: return null;
        }
    }

    /** A key of a controller. True if it was one: then nobody else gets to see it. */
    boolean key(KeyEvent event) {
        Hands hands = all.get(event.getDeviceId());
        String name = hands == null ? null : name(event.getKeyCode());
        if (name == null) return false;
        if (event.getAction() == KeyEvent.ACTION_DOWN) hands.keys.add(name); else hands.keys.remove(name);
        use(event.getDeviceId());
        now();                                                    // at once: a short press may be over before the next picture
        return true;
    }

    /** The sticks, the triggers and, on many controllers, the cross. */
    boolean motion(MotionEvent event) {
        Hands hands = all.get(event.getDeviceId());
        if (hands == null || !event.isFromSource(InputDevice.SOURCE_JOYSTICK) || event.getAction() != MotionEvent.ACTION_MOVE) return false;
        InputDevice device = event.getDevice();
        boolean turned = !has(device, MotionEvent.AXIS_Z) && has(device, MotionEvent.AXIS_RX);      // a few have their right stick there
        hands.axes[0] = event.getAxisValue(MotionEvent.AXIS_X);
        hands.axes[1] = event.getAxisValue(MotionEvent.AXIS_Y);
        hands.axes[2] = event.getAxisValue(turned ? MotionEvent.AXIS_RX : MotionEvent.AXIS_Z);
        hands.axes[3] = event.getAxisValue(turned ? MotionEvent.AXIS_RY : MotionEvent.AXIS_RZ);
        hands.axes[4] = Math.max(event.getAxisValue(MotionEvent.AXIS_LTRIGGER), event.getAxisValue(MotionEvent.AXIS_BRAKE));
        hands.axes[5] = Math.max(event.getAxisValue(MotionEvent.AXIS_RTRIGGER), event.getAxisValue(MotionEvent.AXIS_GAS));
        float x = event.getAxisValue(MotionEvent.AXIS_HAT_X), y = event.getAxisValue(MotionEvent.AXIS_HAT_Y);
        hands.cross.clear();
        if (x < -0.5f) hands.cross.add("left");
        if (x > 0.5f) hands.cross.add("right");
        if (y < -0.5f) hands.cross.add("up");
        if (y > 0.5f) hands.cross.add("down");
        boolean moved = !hands.cross.isEmpty();
        for (float axis : hands.axes) moved |= Math.abs(axis) > 0.35f;
        if (moved) use(event.getDeviceId());
        if (event.getDeviceId() == used && !waiting) {            // hundreds come in a second, and the page draws sixty pictures
            waiting = true;
            Choreographer.getInstance().postFrameCallback(this);
        }
        return true;
    }

    @Override
    public void doFrame(long nanos) {
        waiting = false;
        now();
    }

    private void use(int id) {
        if (used == id) return;
        used = id;
        tell();
    }

    /** Another app is in front: whatever is let go there is not heard here. */
    void rest() {
        for (Hands hands : all.values()) {
            hands.keys.clear();
            hands.cross.clear();
            java.util.Arrays.fill(hands.axes, 0);
        }
        feel(new double[4]);
        now();
    }

    private void now() {
        Hands hands = all.get(used);
        try {
            JSONArray axes = new JSONArray(), down = new JSONArray();
            TreeSet<String> held = new TreeSet<>();
            if (hands != null) {
                held.addAll(hands.keys);
                held.addAll(hands.cross);
            }
            for (int n = 0; n < 6; n++) {
                boolean pulled = hands != null && !hands.analog && n > 3 && held.contains(n == 4 ? "trigger_left" : "trigger_right");
                axes.put(hands == null ? 0 : pulled ? 1 : Math.round(hands.axes[n] * 1000) / 1000.0);
            }
            held.remove("trigger_left");
            held.remove("trigger_right");
            for (String name : held) down.put(name);
            page.hear("now", new JSONObject().put("axes", axes).put("down", down));
        } catch (JSONException error) {
            throw new IllegalStateException(error);
        }
    }

    // ── What is felt ──

    @SuppressWarnings("deprecation")                               // the old way, for Android 8 to 11
    private static int motors(InputDevice device) {
        return Build.VERSION.SDK_INT >= 31 ? device.getVibratorManager().getVibratorIds().length : device.getVibrator().hasVibrator() ? 1 : 0;
    }

    private static VibrationEffect hum(double much) {
        return VibrationEffect.createOneShot(FEEL_MS, (int) Math.max(1, Math.min(255, Math.round(much * 255))));
    }

    /** The slow motor in the left hand, the quick one in the right. The triggers have none that Android could reach. */
    @SuppressWarnings("deprecation")
    void feel(double[] much) {
        InputDevice device = used < 0 ? null : manager.getInputDevice(used);
        double left = much[0], right = much[1], most = Math.max(left, right);
        boolean before = shaking;
        shaking = most > 0.01;
        if (device == null || !shaking && !before) return;
        if (Build.VERSION.SDK_INT >= 31) {
            VibratorManager motors = device.getVibratorManager();
            int[] ids = motors.getVibratorIds();
            if (ids.length == 0) return;
            if (!shaking) {
                motors.cancel();
                return;
            }
            CombinedVibration.ParallelCombination both = CombinedVibration.startParallel();
            if (ids.length == 1) both.addVibrator(ids[0], hum(most));
            else {
                if (left > 0.01) both.addVibrator(ids[0], hum(left));
                if (right > 0.01) both.addVibrator(ids[1], hum(right));
            }
            motors.vibrate(both.combine());
        } else {
            Vibrator motor = device.getVibrator();
            if (shaking) motor.vibrate(hum(most)); else motor.cancel();
        }
    }
}
