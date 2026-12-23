package dev.migzai.radddio;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;

/** Casca do app: mostra a interface que o radddio do PC serve e a mantém tocando. */
public class MainActivity extends Activity {
    private static MainActivity current;
    private WebView web;
    private AlertDialog dialog;

    /** Botões da notificação e do fone chegam aqui. */
    static void command(final String js) {
        final MainActivity a = current;
        if (a == null) return;
        a.runOnUiThread(new Runnable() {
            public void run() {
                if (a.web != null) a.web.evaluateJavascript("window.radddio && window.radddio." + js, null);
            }
        });
    }

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        current = this;
        web = new WebView(this) {
            // sem isto o WebView pode parar o áudio quando a tela apaga
            @Override
            protected void onWindowVisibilityChanged(int visibility) {
                super.onWindowVisibilityChanged(View.VISIBLE);
            }
        };
        web.setBackgroundColor(0xff0a0a0a);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        web.addJavascriptInterface(new Bridge(), "RadddioAndroid");
        web.setWebChromeClient(new WebChromeClient()); // habilita confirm() e alert()
        web.setWebViewClient(new WebViewClient() {
            // Android 7+ (o android.jar da compilação é o 6, por isso sem @Override)
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                // só o seu PC abre dentro do app
                return !r.getUrl().toString().startsWith(address() + "/");
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) ask("Não consegui falar com o PC. O radddio está aberto e o Tailscale ligado?");
            }
        });
        setContentView(web);
        if (Build.VERSION.SDK_INT >= 33) {
            requestPermissions(new String[] {"android.permission.POST_NOTIFICATIONS"}, 1);
        }
        if (address().isEmpty()) ask("Endereço do seu PC (o que o tailscale serve mostrou)");
        else web.loadUrl(address() + "/");
    }

    private String address() {
        return getPreferences(Context.MODE_PRIVATE).getString("url", "");
    }

    private void ask(String message) {
        if (isFinishing() || (dialog != null && dialog.isShowing())) return;
        final EditText input = new EditText(this);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setHint("nome-do-pc.sua-rede.ts.net");
        input.setText(address());
        dialog = new AlertDialog.Builder(this)
            .setTitle("radddio")
            .setMessage(message)
            .setView(input)
            .setCancelable(false)
            .setPositiveButton("conectar", new DialogInterface.OnClickListener() {
                public void onClick(DialogInterface d, int w) {
                    String text = input.getText().toString().trim().toLowerCase()
                        .replaceFirst("^https?://", "").replaceFirst("/.*$", "");
                    dialog = null;
                    if (!text.matches("[a-z0-9-]+(\\.[a-z0-9-]+)*\\.ts\\.net")) {
                        ask("O endereço precisa terminar em .ts.net");
                        return;
                    }
                    getPreferences(Context.MODE_PRIVATE).edit().putString("url", "https://" + text).apply();
                    web.loadUrl("https://" + text + "/");
                }
            })
            .show();
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("!!(window.radddio && window.radddio.back())", new ValueCallback<String>() {
            public void onReceiveValue(String used) {
                if (!"true".equals(used)) moveTaskToBack(true); // sai sem parar a música
            }
        });
    }

    @Override
    protected void onDestroy() {
        stopService(new Intent(this, PlayerService.class));
        web.destroy();
        web = null;
        if (current == this) current = null;
        super.onDestroy();
    }

    /** Chamado pelo adapter.js. */
    private class Bridge {
        @JavascriptInterface
        public void update(String title, String artist, String album, String cover,
                           boolean playing, double position, double duration) {
            Intent i = new Intent(MainActivity.this, PlayerService.class)
                .setAction(PlayerService.UPDATE)
                .putExtra("title", title)
                .putExtra("artist", artist)
                .putExtra("album", album)
                .putExtra("cover", cover)
                .putExtra("playing", playing)
                .putExtra("position", (long) (position * 1000))
                .putExtra("duration", (long) (duration * 1000));
            try {
                startService(i);
            } catch (IllegalStateException e) {
                // Android não deixa iniciar serviço em segundo plano; o próximo aviso tenta de novo
            }
        }

        @JavascriptInterface
        public void stop() {
            stopService(new Intent(MainActivity.this, PlayerService.class));
        }
    }
}
