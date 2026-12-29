import AppIntents

@available(iOS 27.0, *)
@AppEnum(schema: .audio.playbackAttributes)
enum AssistantPlaybackAttribute: String {
  case shuffle
  case `repeat`

  static let caseDisplayRepresentations: [Self: DisplayRepresentation] = [
    .shuffle: "Shuffle",
    .repeat: "Repeat",
  ]
}

@available(iOS 27.0, *)
@AppEnum(schema: .audio.queueInsertionLocation)
enum AssistantQueueInsertionLocation: String {
  case next
  case tail

  static let caseDisplayRepresentations: [Self: DisplayRepresentation] = [
    .next: "Next",
    .tail: "End of Queue",
  ]
}

@available(iOS 27.0, *)
@AppEntity(schema: .audio.warmupAudioQueueResult)
struct AssistantWarmupAudioQueueResult: Identifiable {
  let id: String

  static var defaultQuery = AssistantWarmupAudioQueueResultQuery()
  static var typeDisplayRepresentation = TypeDisplayRepresentation(name: "Prepared Queue")

  var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(title: "Prepared audiobook queue")
  }
}

@available(iOS 27.0, *)
struct AssistantWarmupAudioQueueResultQuery: EntityQuery, EntityStringQuery {
  func entities(for identifiers: [String]) async throws -> [AssistantWarmupAudioQueueResult] {
    identifiers.map(AssistantWarmupAudioQueueResult.init)
  }

  func entities(matching string: String) async throws -> [AssistantWarmupAudioQueueResult] {
    []
  }

  func suggestedEntities() async throws -> [AssistantWarmupAudioQueueResult] {
    []
  }
}

// Starting audio is its own confirmation, so success returns no dialog: Siri would
// otherwise talk over the book. Failures throw so Siri still says what went wrong.
@available(iOS 27.0, *)
@AppIntent(schema: .audio.playAudio)
struct PlayAudioSchemaIntent: AudioPlaybackIntent {
  var audioEntity: AssistantAudioEntity
  var playbackAttributes: Set<AssistantPlaybackAttribute>
  var warmupAudioQueueResult: AssistantWarmupAudioQueueResult?
  var queueLocation: AssistantQueueInsertionLocation?

  static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }

  func perform() async throws -> some IntentResult {
    let audiobook: AssistantAudioAudiobookEntity
    switch audioEntity {
    case .audiobook(let value):
      audiobook = value
    }

    if audiobook.shouldResume {
      let outcome = await AssistantActionDispatcher.shared.perform(
        AssistantActionRequest(kind: .resume)
      )
      if case .failure(let code, _) = outcome, code == "signInRequired" {
        try await continueInForeground("Open LAABS Audio to choose a session.")
      }
      return try AssistantIntentSupport.finishPlaybackCommand(outcome)
    }

    guard let row = AssistantCatalogReader.shared.book(byID: audiobook.id) else {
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
      try await continueInForeground("Open LAABS Audio to choose a session.")
      throw AssistantSpokenFailure(AssistantIntentSupport.failureMessage(code: "signInRequired"))
    case .cannotStream:
      throw AssistantSpokenFailure(AssistantIntentSupport.failureMessage(code: "cannotStream"))
    }
  }
}
