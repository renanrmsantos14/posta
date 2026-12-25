package br.com.renan.posta

import android.content.Intent
import android.os.Bundle
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.app.NotificationManagerCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject

class MainActivity : TauriActivity() {
  private var webView: WebView? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    Log.i(UiLog.TAG, "activity: onCreate (estado salvo: ${savedInstanceState != null})")
    NotificationOpen.contextRef = applicationContext
    enableEdgeToEdge()
    // O tao registra o ndk-context aqui dentro; o Worker não pode registrar o dele ao mesmo tempo (assert derruba o app).
    synchronized(SyncWorker.CONTEXT_LOCK) { super.onCreate(savedInstanceState) }
    Log.i(UiLog.TAG, "activity: onCreate fim")
    SyncWorker.schedule(applicationContext)
    // O Voltar padrão (AppPlugin do Tauri), sem histórico na WebView, encerra a Activity; reabrir recria Activity e
    // WebView num processo em que o núcleo Rust já roda, o caminho da tela branca/presa e da abertura lenta.
    // Sem histórico, o Voltar só manda o app para o fundo, como o Início. Registrado depois: roda antes do AppPlugin.
    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        val wv = webView
        if (wv != null && wv.canGoBack()) wv.goBack() else moveTaskToBack(true)
      }
    })
    // Girar a tela recria a Activity com o mesmo Intent: só o toque novo (sem estado salvo) abre o email.
    if (savedInstanceState == null) NotificationOpen.take(intent)
  }

  /** O toque numa notificação com o app já aberto (singleTask) chega aqui. */
  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    if (NotificationOpen.take(intent)) {
      webView?.post { webView?.evaluateJavascript("window.dispatchEvent(new Event('renanmail-open'))", null) }
    }
  }

  /** Ponte `window.RenanMailNative`: a UI busca o pedido de abertura ao carregar (cobre o app iniciado pela notificação). */
  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    this.webView = webView
    webView.addJavascriptInterface(NotificationOpen, "RenanMailNative")
    webView.addJavascriptInterface(SafeArea, "RenanMailInsets")
    webView.addJavascriptInterface(UiLog, "RenanMailLog")
    Log.i(UiLog.TAG, "activity: WebView criada")
    // Edge-to-edge: a WebView do Android devolve 0 em env(safe-area-inset-*), então a UI recebe as barras do sistema
    // (e o teclado, embaixo) em px CSS por `window.RenanMailInsets.get()` e pelo evento "renanmail-insets".
    ViewCompat.setOnApplyWindowInsetsListener(webView) { view, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
      val d = view.resources.displayMetrics.density
      SafeArea.json = JSONObject()
        .put("top", bars.top / d).put("right", bars.right / d)
        .put("bottom", maxOf(bars.bottom, ime.bottom) / d).put("left", bars.left / d)
        .toString()
      view.post { (view as WebView).evaluateJavascript("window.dispatchEvent(new Event('renanmail-insets'))", null) }
      insets
    }
  }

  override fun onStart() {
    super.onStart()
    SyncWorker.appVisible = true
    Log.i(UiLog.TAG, "activity: onStart")
  }

  override fun onStop() {
    SyncWorker.appVisible = false
    Log.i(UiLog.TAG, "activity: onStop")
    super.onStop()
  }

  override fun onDestroy() {
    Log.i(UiLog.TAG, "activity: onDestroy (mudança de configuração: $isChangingConfigurations)")
    super.onDestroy()
  }
}

/** Etapas da abertura vindas da UI (`window.RenanMailLog.log`), no logcat com a tag "RenanMailUI". */
object UiLog {
  const val TAG = "RenanMailUI"

  @JavascriptInterface
  fun log(msg: String) {
    Log.i(TAG, msg)
  }
}

/** Margens das barras do sistema (e do teclado, em `bottom`) em px CSS; lidas pela UI (`src/safeArea.ts`). */
object SafeArea {
  @Volatile var json: String = ""

  @JavascriptInterface
  fun get(): String = json
}

/** Destino do toque numa notificação de email novo: conta, pasta e, se for um só email, o id local. */
object NotificationOpen {
  private const val ACCOUNT = "posta_open_account"
  private const val FOLDER = "posta_open_folder"
  private const val ID = "posta_open_id"

  @Volatile private var pending: String? = null

  private const val REPLY = "posta_open_reply"

  /** Grava o destino no Intent da notificação; `id` nulo abre só a pasta; `reply` abre já na resposta. */
  fun put(intent: Intent, account: String, folder: String, id: Long?, reply: Boolean = false) {
    intent.putExtra(ACCOUNT, account).putExtra(FOLDER, folder)
    if (id != null) intent.putExtra(ID, id)
    if (reply) intent.putExtra(REPLY, true)
  }

  /** Guarda o destino do Intent (e o consome, para a Activity recriada não reabrir). True se havia um. */
  fun take(intent: Intent?): Boolean {
    cancelSource(intent)
    val account = intent?.getStringExtra(ACCOUNT)?.takeIf { it.isNotEmpty() } ?: return false
    val json = JSONObject().put("account", account).put("folder", intent.getStringExtra(FOLDER) ?: "inbox")
    if (intent.hasExtra(ID)) json.put("id", intent.getLongExtra(ID, 0))
    if (intent.getBooleanExtra(REPLY, false)) json.put("reply", true)
    for (key in listOf(ACCOUNT, FOLDER, ID, REPLY)) intent.removeExtra(key)
    pending = json.toString()
    return true
  }

  /** O botão "Responder" não fecha a notificação sozinho (só o toque no corpo tem auto-cancel): fecha aqui. */
  private fun cancelSource(intent: Intent?) {
    val nid = intent?.getIntExtra(NotificationActionReceiver.NID, -1) ?: -1
    if (nid < 0) return
    intent?.removeExtra(NotificationActionReceiver.NID)
    contextRef?.let { NotificationManagerCompat.from(it).cancel(nid) }
  }

  /** Contexto da aplicação para cancelar a notificação; gravado pela Activity. */
  @Volatile var contextRef: android.content.Context? = null

  /** Chamado pela UI (`window.RenanMailNative.takePending()`): o JSON do destino, uma vez; vazio se não há. */
  @JavascriptInterface
  fun takePending(): String = pending.also { pending = null } ?: ""
}
