// transcribe: turns the speech in an audio or video file into text, on this Mac.
//
//   transcribe <file> [locale]      e.g. transcribe meeting.mov en-US
//
// Uses the Mac's own speech recognition (SpeechAnalyzer), so nothing is uploaded.
// The first run for a language may download that language's model (managed by macOS).
// Prints the transcript to stdout; progress and errors go to stderr. Exit code 0 on success.

import AVFoundation
import Foundation
import Speech

func fail(_ message: String) -> Never {
  FileHandle.standardError.write((message + "\n").data(using: .utf8)!)
  exit(1)
}

func note(_ message: String) {
  FileHandle.standardError.write(("progress: " + message + "\n").data(using: .utf8)!)
}

/// Video, or audio the analyzer can't read directly, is first exported to an audio-only file.
func audioOnly(_ input: URL) async throws -> URL {
  let asset = AVURLAsset(url: input)
  let tracks = try await asset.loadTracks(withMediaType: .audio)
  if tracks.isEmpty { fail("This file has no sound to transcribe.") }
  let output = FileManager.default.temporaryDirectory
    .appendingPathComponent("transcribe-\(UUID().uuidString).m4a")
  guard let export = AVAssetExportSession(asset: asset, presetName: AVAssetExportPresetAppleM4A) else {
    fail("Couldn't read the sound in this file.")
  }
  try await export.export(to: output, as: .m4a)
  return output
}

@main
struct Transcribe {
  static func main() async {
    let args = CommandLine.arguments
    guard args.count >= 2 else { fail("usage: transcribe <file> [locale]") }
    let input = URL(fileURLWithPath: args[1])
    guard FileManager.default.fileExists(atPath: input.path) else { fail("File not found: \(input.path)") }
    let wanted = Locale(identifier: args.count >= 3 ? args[2] : "en-US")

    do {
      guard let locale = await SpeechTranscriber.supportedLocale(equivalentTo: wanted) else {
        fail("Speech recognition isn't available for \(wanted.identifier) on this Mac.")
      }
      let transcriber = SpeechTranscriber(locale: locale, preset: .transcription)

      if let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
        note("downloading the speech model for \(locale.identifier)")
        try await request.downloadAndInstall()
      }

      note("reading the sound")
      let audioURL = try await audioOnly(input)
      defer { try? FileManager.default.removeItem(at: audioURL) }
      let file = try AVAudioFile(forReading: audioURL)

      let analyzer = SpeechAnalyzer(modules: [transcriber])
      let collector = Task { () throws -> String in
        var parts: [String] = []
        for try await result in transcriber.results {
          let text = String(result.text.characters).trimmingCharacters(in: .whitespacesAndNewlines)
          if !text.isEmpty { parts.append(text) }
        }
        return parts.joined(separator: " ")
      }

      note("transcribing")
      if let last = try await analyzer.analyzeSequence(from: file) {
        try await analyzer.finalizeAndFinish(through: last)
      } else {
        await analyzer.cancelAndFinishNow()
      }
      let transcript = try await collector.value
      print(transcript)
      exit(0)
    } catch {
      fail("Transcription failed: \(error.localizedDescription)")
    }
  }
}
