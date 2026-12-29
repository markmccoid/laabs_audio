const { withAppDelegate } = require("expo/config-plugins");

/**
 * Lets iOS wake the app when queued book downloads finish in the background.
 *
 * iOS hands the AppDelegate the session identifier and a completion handler. The
 * session itself lives in `src/native/book-downloader/BookDownloader.swift`, which
 * is compiled into the app target. Sessions of other libraries go on to Expo.
 *
 * `ios/` is gitignored (CNG), so any change here needs `npx expo run:ios`.
 */

const CALL = "BookDownloadSession.handleBackgroundEvents(";

const withBackgroundDownloads = (config) =>
  withAppDelegate(config, (config) => {
    const { contents, language } = config.modResults;
    if (language !== "swift") {
      throw new Error(`with-background-downloads expected a Swift AppDelegate, got "${language}".`);
    }
    if (contents.includes(CALL)) return config;

    const anchor = "  public override func application(";
    if (!contents.includes(anchor)) {
      throw new Error("with-background-downloads could not find where to add its method in AppDelegate.swift.");
    }
    // A function replacement: the text must not be read as a replacement pattern.
    config.modResults.contents = contents.replace(
      anchor,
      () =>
        [
          "  // Added by ./plugins/with-background-downloads.",
          "  public override func application(",
          "    _ application: UIApplication,",
          "    handleEventsForBackgroundURLSession identifier: String,",
          "    completionHandler: @escaping () -> Void",
          "  ) {",
          `    if ${CALL}`,
          "      identifier: identifier, completionHandler: completionHandler) { return }",
          "    super.application(",
          "      application,",
          "      handleEventsForBackgroundURLSession: identifier,",
          "      completionHandler: completionHandler)",
          "  }",
          "",
          anchor,
        ].join("\n"),
    );
    return config;
  });

module.exports = withBackgroundDownloads;
