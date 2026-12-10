# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile

# WorkManager cria o banco Room e os Workers por reflexão; sem isto o R8
# remove os construtores e o app fecha ao abrir (NoSuchMethodException
# em WorkDatabase_Impl.<init>).
-keep class * extends androidx.room.RoomDatabase { <init>(); }
-keep class * extends androidx.work.ListenableWorker {
    <init>(android.content.Context, androidx.work.WorkerParameters);
}
-keep class * extends androidx.work.InputMerger { <init>(); }

# O Rust chama MailNotifier.show por JNI (loadClass + nome do método), que o R8
# não enxerga: sem isto ele renomeia ou remove o método e a notificação com o
# app aberto não aparece (src-tauri/src/notify_actions.rs).
-keep class br.com.renan.posta.MailNotifier {
    public static void show(android.content.Context, java.lang.String);
}
