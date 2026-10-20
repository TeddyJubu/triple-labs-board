// Prints the text of a PDF, page by page, using the Mac's PDFKit.
// The project agent uses it for AI providers that can't read PDF files themselves.
//
//   pdftext <file.pdf>
import Foundation
import PDFKit

@main
struct PDFText {
  static func main() {
    let args = CommandLine.arguments
    guard args.count >= 2 else {
      FileHandle.standardError.write("usage: pdftext <file.pdf>\n".data(using: .utf8)!)
      exit(2)
    }
    guard let document = PDFDocument(url: URL(fileURLWithPath: args[1])) else {
      FileHandle.standardError.write("Couldn't open that PDF.\n".data(using: .utf8)!)
      exit(1)
    }
    if document.isLocked {
      FileHandle.standardError.write("This PDF is locked with a password.\n".data(using: .utf8)!)
      exit(1)
    }
    var out = ""
    for index in 0..<document.pageCount {
      guard let page = document.page(at: index), let text = page.string else { continue }
      let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
      if trimmed.isEmpty { continue }
      out += "[Page \(index + 1)]\n\(trimmed)\n\n"
    }
    FileHandle.standardOutput.write(out.data(using: .utf8)!)
  }
}
