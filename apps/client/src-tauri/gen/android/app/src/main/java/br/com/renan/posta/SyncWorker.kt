package br.com.renan.posta

import android.content.Context
import android.util.Log
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.io.File
import java.util.concurrent.TimeUnit

/**
 * Sincroniza a Caixa de entrada com o app fechado (a cada ~15 min, com rede) chamando o núcleo Rust
 * (`nativeSync`, em src-tauri/src/android_sync.rs) e avisa das mensagens novas (`MailNotifier`, com botões). Veja docs/android.md.
 */
class SyncWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
  private external fun nativeInit(context: Context): String
  private external fun nativeSync(dir: String): String

  override fun doWork(): Result {
    // Com o app aberto o IDLE já mantém tudo em dia e notifica.
    if (appVisible) return Result.success()
    val text = try {
      System.loadLibrary("posta_lib")
      // Mesma pasta que o Tauri usa como app_data_dir (identificador do app).
      val dir = File(applicationContext.dataDir, "br.com.renan.posta")
      if (!File(dir, "accounts.json").exists()) return Result.success()
      // O ndk-context é global e único: registrar aqui enquanto a Activity (tao) registra o dela derruba o processo.
      // O mesmo lock cobre o onCreate da Activity; o núcleo registra, cria o cofre e solta o contexto na hora.
      val init = synchronized(CONTEXT_LOCK) { nativeInit(applicationContext) }
      if (init.startsWith("ERRO")) {
        Log.w(TAG, init)
        return Result.retry()
      }
      nativeSync(dir.absolutePath)
    } catch (e: Throwable) {
      Log.w(TAG, "falha ao chamar o núcleo Rust", e)
      return Result.retry()
    }
    if (text.startsWith("ERRO")) {
      Log.w(TAG, text)
      return Result.retry()
    }
    if (text.isNotEmpty()) MailNotifier.show(applicationContext, text)
    return Result.success()
  }

  companion object {
    private const val TAG = "RenanMailSync"
    private const val UNIQUE = "posta-sync"

    /** Serializa o registro do ndk-context entre o Worker e o onCreate da Activity (ver MainActivity). */
    val CONTEXT_LOCK = Any()

    /** MainActivity marca em onStart/onStop; o Worker roda no mesmo processo quando o app está aberto. */
    @Volatile var appVisible = false

    /** Agenda (uma vez, sem duplicar) a sincronização periódica; o mínimo do WorkManager é 15 min. */
    fun schedule(context: Context) {
      val request = PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES)
        .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
        .build()
      WorkManager.getInstance(context).enqueueUniquePeriodicWork(UNIQUE, ExistingPeriodicWorkPolicy.KEEP, request)
    }
  }
}
