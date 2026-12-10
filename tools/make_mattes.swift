// 사진에서 인물 영역(매트)을 뽑는다. macOS 의 Vision 을 쓰므로 따로 모델을 받을 필요가 없다.
//
//   swift tools/make_mattes.swift <사진 폴더> <출력 폴더>
//
// 사진마다 <이름>-person.png (사람 분할) 와 <이름>-fg.png (앞쪽 물체 분할) 를 원본 크기의 흑백 PNG 로 쓴다.
// 흰색 = 인물. 누끼·깊이 맵은 tools/make_cutouts.py 가 이 매트로 만든다.
import Foundation
import Vision
import CoreImage
import ImageIO
import UniformTypeIdentifiers

let args = CommandLine.arguments
guard args.count == 3 else { print("usage: make_mattes.swift <in dir> <out dir>"); exit(1) }
let inDir = URL(fileURLWithPath: args[1]), outDir = URL(fileURLWithPath: args[2])
try FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)
let ciContext = CIContext()

func writeGray(_ buffer: CVPixelBuffer, width: Int, height: Int, to url: URL) {
    var image = CIImage(cvPixelBuffer: buffer)
    let sx = CGFloat(width) / image.extent.width, sy = CGFloat(height) / image.extent.height
    image = image.transformed(by: CGAffineTransform(scaleX: sx, y: sy))
    guard let cg = ciContext.createCGImage(image, from: CGRect(x: 0, y: 0, width: width, height: height),
                                           format: .L8, colorSpace: CGColorSpace(name: CGColorSpace.linearGray)!),
          let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil) else {
        print("  쓰기 실패: \(url.lastPathComponent)"); return
    }
    CGImageDestinationAddImage(dest, cg, nil)
    CGImageDestinationFinalize(dest)
}

let files = try FileManager.default.contentsOfDirectory(at: inDir, includingPropertiesForKeys: nil)
    .filter { ["jpg", "jpeg", "png", "webp"].contains($0.pathExtension.lowercased()) }
    .sorted { $0.lastPathComponent < $1.lastPathComponent }

for file in files {
    let name = file.deletingPathExtension().lastPathComponent
    guard let src = CGImageSourceCreateWithURL(file as CFURL, nil),
          let cg = CGImageSourceCreateImageAtIndex(src, 0, nil) else { print("\(name): 열 수 없음"); continue }
    let handler = VNImageRequestHandler(cgImage: cg, options: [:])

    let person = VNGeneratePersonSegmentationRequest()
    person.qualityLevel = .accurate
    person.outputPixelFormat = kCVPixelFormatType_OneComponent8
    let fg = VNGenerateForegroundInstanceMaskRequest()
    do {
        try handler.perform([person, fg])
        if let pb = person.results?.first?.pixelBuffer {
            writeGray(pb, width: cg.width, height: cg.height, to: outDir.appendingPathComponent("\(name)-person.png"))
        }
        if let obs = fg.results?.first {
            let pb = try obs.generateScaledMaskForImage(forInstances: obs.allInstances, from: handler)
            writeGray(pb, width: cg.width, height: cg.height, to: outDir.appendingPathComponent("\(name)-fg.png"))
            print("\(name): \(cg.width)x\(cg.height) 사람 매트 + 앞쪽 물체 \(obs.allInstances.count)개")
        } else {
            print("\(name): \(cg.width)x\(cg.height) 사람 매트만 (앞쪽 물체 없음)")
        }
    } catch {
        print("\(name): 실패 \(error.localizedDescription)")
    }
}
