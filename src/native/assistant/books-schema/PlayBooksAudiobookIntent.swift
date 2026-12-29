import AppIntents

// Success is silent for the same reason as PlayAudioSchemaIntent: the book starting is
// the confirmation. Failures throw so Siri still says what went wrong.
//
// `.books.playAudiobook` is deprecated in iOS 27 in favor of `.audio.playAudio`. It stays
// for iOS 18–26 and for shortcuts people already saved with it.
@available(iOS 18.0, *)
@AppIntent(schema: .books.playAudiobook)
struct PlayBooksAudiobookIntent: AudioPlaybackIntent, ForegroundContinuableIntent {
  @Parameter(title: "Audiobook")
  var target: AssistantBooksAudiobookEntity

  static var openAppWhenRun = false

  func perform() async throws -> some IntentResult {
    guard let row = AssistantCatalogReader.shared.book(byID: target.id) else {
      throw AssistantSpokenFailure(AssistantIntentSupport.failureMessage(code: "notFound"))
    }

    switch AssistantAccessPolicy.canPlay(row, AssistantRuntimeContextStore.shared.current()) {
    case .allowed:
      return try AssistantIntentSupport.finishPlaybackCommand(
        await AssistantActionDispatcher.shared.perform(
          AssistantActionRequest(kind: .play, libraryItemId: row.libraryItemId)
        )
      )
    case .signInRequired:
      try await requestToContinueInForeground("Open LAABS Audio to choose a session.")
      throw AssistantSpokenFailure(AssistantIntentSupport.failureMessage(code: "signInRequired"))
    case .cannotStream:
      throw AssistantSpokenFailure(AssistantIntentSupport.failureMessage(code: "cannotStream"))
    }
  }
}
