import AppIntents
import CoreSpotlight
import Foundation

enum AssistantSpotlightIndexer {
  @available(iOS 18.0, *)
  private static let index = CSSearchableIndex(name: "com.markmccoid.laabs-audio.assistant-books")

  static func reindex(userId: String?) async throws {
    guard #available(iOS 18.0, *) else { return }
    let context = AssistantRuntimeContextStore.shared.current()
    guard let userId, userId == context.userId else {
      try await clear()
      return
    }

    let rows = AssistantCatalogReader.shared.all()
    // Clears both types, so upgrading to iOS 27 does not leave each book listed twice.
    try await clear()
    guard !rows.isEmpty else { return }
    if #available(iOS 27.0, *) {
      try await index.indexAppEntities(rows.map { AssistantAudioAudiobookEntity(row: $0) })
    } else {
      try await index.indexAppEntities(rows.map { AssistantBookEntity(row: $0) })
    }
  }

  @available(iOS 27.0, *)
  static func reindexAudiobooks(identifiers: [String]) async throws {
    // Match against the same Active Library slice reindex() uses; anything outside it
    // should not be in the index.
    let wanted = Set(identifiers)
    let found = AssistantCatalogReader.shared.all().filter { wanted.contains($0.id) }
    let missing = wanted.subtracting(found.map(\.id))
    if !missing.isEmpty {
      try await index.deleteAppEntities(
        identifiedBy: Array(missing),
        ofType: AssistantAudioAudiobookEntity.self
      )
    }
    if !found.isEmpty {
      try await index.indexAppEntities(found.map { AssistantAudioAudiobookEntity(row: $0) })
    }
  }

  static func clear() async throws {
    guard #available(iOS 18.0, *) else { return }
    try await index.deleteAppEntities(ofType: AssistantBookEntity.self)
    if #available(iOS 27.0, *) {
      try await index.deleteAppEntities(ofType: AssistantAudioAudiobookEntity.self)
    }
  }
}
