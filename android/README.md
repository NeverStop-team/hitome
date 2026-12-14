# ひとめ Android 0.1.1
Android 10以上。Java + WebView（UIと顔認識をWeb版から再利用）、MediaStoreの写真アクセス権限を使用。Android 14以上では全件・選択した写真・拒否に対応。写真原本のコピーや削除は行わない。AIモデルはビルド時に取得しAPKに同梱、アプリにINTERNET権限はない。分類データはアプリ内IndexedDBに保存し、アクセスできなくなった写真のデータは一覧更新時に削除する。

## Android Studio
リポジトリをcloneし、androidフォルダをOpen。JDK17、Android SDK 35を使用。Gradle 8.11.1でSyncしRun。Gradle wrapperは初版では未同梱。Gradleをインストールしている場合は android 内で gradle wrapper --gradle-version 8.11.1 を実行可能。APKは android/app/build/outputs/apk/debug/app-debug.apk。ビルド時のみネット接続が必要。

## 注意
初版は未実機検証。顔分類は誤る可能性があり、本人確認向けではない。分類はユーザーが開始するForeground Serviceで実行し、通知から中止可能。サービス内の独立WebViewと部分WakeLockを使用。各写真の分類結果を既存DBへ保存する。OSによる終了・強制停止・省電力による制約は残り、画面OFF/バックグラウンドの実機検証は未実施。MediaStoreの対象写真のみ。セキュリティフォルダは対象外。写真の読み込み・プレビューはOSのサムネイルAPIを利用。大量写真での負荷は未検証。
