package br.com.renan.posta

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.File

/**
 * Notificações de email novo com botões (app aberto ou fechado). O Rust monta a lista (`notify_actions::plan`) e a
 * manda em JSON: pelo `SyncWorker` com o app fechado e por JNI (`notify_actions::android::show`) com o app vivo.
 *
 * - Toque no corpo: abre o app na mensagem (ou na Entrada da conta, se agrupa vários), como antes (`NotificationOpen`).
 * - "Marcar como lida", "Arquivar" e "Marcar todas como lidas": `NotificationActionReceiver` → `NotificationActionWorker`
 *   → `nativeAction` no Rust, sem abrir o app. A notificação some na hora.
 * - "Responder": abre o app já na resposta.
 */
object MailNotifier {
  private const val TAG = "RenanMailNotify"
  const val CHANNEL = "posta_novas"
  private const val ERROR_ID = 4102

  // Segundo índice do requestCode: cada botão de cada notificação precisa do seu PendingIntent (o Android compara
  // Intents sem os extras; com o mesmo requestCode, o FLAG_UPDATE_CURRENT trocaria o destino de outra notificação).
  private const val OPEN = 0
  private const val REPLY = 1
  private const val READ = 2
  private const val ARCHIVE = 3

  @JvmStatic
  fun show(ctx: Context, json: String) {
    // Sem a permissão POST_NOTIFICATIONS (Android 13+) ou com notificações bloqueadas, não há o que mostrar.
    if (!NotificationManagerCompat.from(ctx).areNotificationsEnabled()) return
    val notes = try {
      JSONArray(json)
    } catch (e: JSONException) {
      Log.w(TAG, "lista de notificações inválida", e)
      return
    }
    val manager = channel(ctx)
    for (i in 0 until notes.length()) {
      try {
        post(ctx, manager, notes.getJSONObject(i))
      } catch (e: JSONException) {
        Log.w(TAG, "notificação inválida", e)
      }
    }
  }

  /** Aviso de falha de uma ação (ex.: conta sem pasta de Arquivo); tocar abre o app. */
  fun showError(ctx: Context, text: String) {
    if (!NotificationManagerCompat.from(ctx).areNotificationsEnabled()) return
    val open = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)?.apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    val notification = NotificationCompat.Builder(ctx, CHANNEL)
      .setSmallIcon(R.drawable.ic_stat_posta)
      .setContentTitle("RenanMail")
      .setContentText(text)
      .setStyle(NotificationCompat.BigTextStyle().bigText(text))
      .setContentIntent(PendingIntent.getActivity(ctx, ERROR_ID, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
      .setAutoCancel(true)
      .build()
    channel(ctx).notify(ERROR_ID, notification)
  }

  private fun channel(ctx: Context): NotificationManager {
    val manager = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      manager.createNotificationChannel(NotificationChannel(CHANNEL, "Novas mensagens", NotificationManager.IMPORTANCE_DEFAULT))
    }
    return manager
  }

  private fun post(ctx: Context, manager: NotificationManager, note: JSONObject) {
    val nid = note.getInt("nid")
    val open = note.getJSONObject("open")
    val act = note.getJSONObject("act")
    val account = open.getString("account")
    val folder = open.optString("folder", "inbox")
    val id = if (open.has("id")) open.getLong("id") else null
    val ids = act.getJSONArray("ids").toString()
    val builder = NotificationCompat.Builder(ctx, CHANNEL)
      .setSmallIcon(R.drawable.ic_stat_posta)
      .setContentTitle(note.optString("title"))
      .setContentText(note.optString("body"))
      .setContentIntent(openIntent(ctx, nid, account, folder, id, false))
      .setAutoCancel(true)
    if (note.optBoolean("group")) {
      builder.addAction(0, "Marcar todas como lidas", actionIntent(ctx, nid, READ, "read", act.getString("account"), ids))
    } else {
      builder.addAction(0, "Marcar como lida", actionIntent(ctx, nid, READ, "read", act.getString("account"), ids))
      builder.addAction(0, "Arquivar", actionIntent(ctx, nid, ARCHIVE, "archive", act.getString("account"), ids))
      if (id != null) builder.addAction(0, "Responder", openIntent(ctx, nid, account, folder, id, true))
    }
    manager.notify(nid, builder.build())
  }

  private fun openIntent(ctx: Context, nid: Int, account: String, folder: String, id: Long?, reply: Boolean): PendingIntent {
    val intent = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)!!.apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
      NotificationOpen.put(this, account, folder, id, reply)
      // A Activity cancela a notificação ao abrir pelo "Responder" (botão de ação não tem auto-cancel).
      putExtra(NotificationActionReceiver.NID, nid)
    }
    val code = (nid shl 2) or (if (reply) REPLY else OPEN)
    return PendingIntent.getActivity(ctx, code, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }

  private fun actionIntent(ctx: Context, nid: Int, code: Int, kind: String, account: String, ids: String): PendingIntent {
    val intent = Intent(ctx, NotificationActionReceiver::class.java)
      .putExtra(NotificationActionReceiver.NID, nid)
      .putExtra(NotificationActionReceiver.KIND, kind)
      .putExtra(NotificationActionReceiver.ACCOUNT, account)
      .putExtra(NotificationActionReceiver.IDS, ids)
    return PendingIntent.getBroadcast(ctx, (nid shl 2) or code, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }
}

/** Botão "Marcar como lida"/"Arquivar": some com a notificação e passa a ação ao WorkManager (sem limite de 10 s do receiver). */
class NotificationActionReceiver : BroadcastReceiver() {
  override fun onReceive(ctx: Context, intent: Intent) {
    NotificationManagerCompat.from(ctx).cancel(intent.getIntExtra(NID, 0))
    val req = try {
      JSONObject()
        .put("kind", intent.getStringExtra(KIND) ?: return)
        .put("account", intent.getStringExtra(ACCOUNT) ?: return)
        .put("ids", JSONArray(intent.getStringExtra(IDS) ?: return))
    } catch (e: JSONException) {
      return
    }
    val work = OneTimeWorkRequestBuilder<NotificationActionWorker>().setInputData(workDataOf(REQ to req.toString())).build()
    WorkManager.getInstance(ctx).enqueue(work)
  }

  companion object {
    const val NID = "posta_notify_id"
    const val KIND = "posta_action"
    const val ACCOUNT = "posta_action_account"
    const val IDS = "posta_action_ids"
    const val REQ = "req"
  }
}

/**
 * Executa a ação no núcleo Rust (`nativeAction`, em src-tauri/src/notify_actions.rs): com o app vivo, no estado dele
 * (a UI recarrega); fechado, num estado próprio sobre a mesma pasta, como o `SyncWorker`. Sem rede a ação entra na fila
 * offline. Falha (ex.: conta sem pasta de Arquivo) vira um aviso; não repete.
 */
class NotificationActionWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
  private external fun nativeInit(context: Context): String
  private external fun nativeAction(dir: String, req: String): String

  override fun doWork(): Result {
    val req = inputData.getString(NotificationActionReceiver.REQ) ?: return Result.failure()
    val text = try {
      System.loadLibrary("posta_lib")
      val dir = File(applicationContext.dataDir, "br.com.renan.posta")
      // Mesmo lock do SyncWorker e do onCreate da Activity (registro único do ndk-context).
      val init = synchronized(SyncWorker.CONTEXT_LOCK) { nativeInit(applicationContext) }
      if (init.startsWith("ERRO")) init else nativeAction(dir.absolutePath, req)
    } catch (e: Throwable) {
      Log.w(TAG, "falha ao chamar o núcleo Rust", e)
      "ERRO: ${e.message}"
    }
    if (text.startsWith("ERRO")) {
      Log.w(TAG, text)
      MailNotifier.showError(applicationContext, text.removePrefix("ERRO: "))
      return Result.failure()
    }
    return Result.success()
  }

  companion object {
    private const val TAG = "RenanMailNotify"
  }
}
