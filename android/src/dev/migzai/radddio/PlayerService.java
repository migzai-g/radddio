package dev.migzai.radddio;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.util.Base64;

/** Serviço em primeiro plano: impede o Android de matar o app e mostra os controles. */
public class PlayerService extends Service {
    static final String UPDATE = "update";
    private static final String CHANNEL = "radddio";
    private static final int IMMUTABLE = 0x04000000; // PendingIntent.FLAG_IMMUTABLE

    private MediaSession session;
    private PowerManager.WakeLock wake;

    // fone desconectado: pausa em vez de tocar no alto-falante
    private final BroadcastReceiver noisy = new BroadcastReceiver() {
        @Override
        public void onReceive(Context c, Intent i) {
            MainActivity.command("pause()");
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        session = new MediaSession(this, CHANNEL);
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { MainActivity.command("play()"); }
            @Override public void onPause() { MainActivity.command("pause()"); }
            @Override public void onSkipToNext() { MainActivity.command("next()"); }
            @Override public void onSkipToPrevious() { MainActivity.command("prev()"); }
            @Override public void onSeekTo(long ms) { MainActivity.command("seek(" + (ms / 1000.0) + ")"); }
        });
        session.setActive(true);
        wake = ((PowerManager) getSystemService(POWER_SERVICE))
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "radddio:tocando");
        wake.setReferenceCounted(false);
        registerReceiver(noisy, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY));
        createChannel();
    }

    // NotificationChannel é do Android 8; o android.jar usado na compilação é anterior
    private void createChannel() {
        if (Build.VERSION.SDK_INT < 26) return;
        try {
            Class<?> type = Class.forName("android.app.NotificationChannel");
            Object channel = type.getConstructor(String.class, CharSequence.class, int.class)
                .newInstance(CHANNEL, "tocando agora", 2 /* baixa: sem som */);
            NotificationManager.class.getMethod("createNotificationChannel", type)
                .invoke(getSystemService(NOTIFICATION_SERVICE), channel);
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }

    private PendingIntent action(String name) {
        Intent i = new Intent(this, PlayerService.class).setAction(name);
        return PendingIntent.getService(this, name.hashCode(), i, IMMUTABLE);
    }

    @Override
    public int onStartCommand(Intent i, int flags, int startId) {
        if (i == null) return START_NOT_STICKY;
        if (!UPDATE.equals(i.getAction())) {
            MainActivity.command(i.getAction() + "()");
            return START_NOT_STICKY;
        }
        String title = i.getStringExtra("title");
        String artist = i.getStringExtra("artist");
        boolean playing = i.getBooleanExtra("playing", false);
        Bitmap cover = null;
        String data = i.getStringExtra("cover");
        if (data != null && data.indexOf(',') > 0) {
            byte[] raw = Base64.decode(data.substring(data.indexOf(',') + 1), Base64.DEFAULT);
            cover = BitmapFactory.decodeByteArray(raw, 0, raw.length);
        }

        session.setMetadata(new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
            .putString(MediaMetadata.METADATA_KEY_ALBUM, i.getStringExtra("album"))
            .putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, cover)
            .putLong(MediaMetadata.METADATA_KEY_DURATION, i.getLongExtra("duration", 0))
            .build());
        session.setPlaybackState(new PlaybackState.Builder()
            .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE
                | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_SEEK_TO)
            .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                i.getLongExtra("position", 0), playing ? 1f : 0f)
            .build());

        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        Notification.Builder b = new Notification.Builder(this)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle(title)
            .setContentText(artist)
            .setLargeIcon(cover)
            .setContentIntent(PendingIntent.getActivity(this, 0, open, IMMUTABLE))
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setShowWhen(false)
            .setOnlyAlertOnce(true)
            .addAction(android.R.drawable.ic_media_previous, "anterior", action("prev"))
            .addAction(playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                playing ? "pausar" : "tocar", action(playing ? "pause" : "play"))
            .addAction(android.R.drawable.ic_media_next, "próxima", action("next"))
            .setStyle(new Notification.MediaStyle()
                .setMediaSession(session.getSessionToken())
                .setShowActionsInCompactView(0, 1, 2));
        if (Build.VERSION.SDK_INT >= 26) {
            try {
                Notification.Builder.class.getMethod("setChannelId", String.class).invoke(b, CHANNEL);
            } catch (Exception e) {
                throw new RuntimeException(e);
            }
        }
        startForeground(1, b.build());

        if (playing) wake.acquire(6 * 60 * 60 * 1000L);
        else if (wake.isHeld()) wake.release();
        return START_NOT_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent root) {
        stopSelf();
    }

    @Override
    public void onDestroy() {
        unregisterReceiver(noisy);
        if (wake.isHeld()) wake.release();
        session.release();
        stopForeground(true);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent i) {
        return null;
    }
}
