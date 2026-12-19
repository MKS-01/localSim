import CoreMedia
import CoreVideo
import Foundation
import IOSurface
import VideoToolbox

/// Screen surfaces to H.264, scaled and turned upright on the media engine. Frames are
/// encoded as they come and never queued: a busy encoder skips to the newest picture.
final class Encoder {
    private let box: Int
    private let bitrate: Int
    private let emit: (Packet) -> Void

    private var session: VTCompressionSession?
    private var transfer: VTPixelTransferSession?
    private var rotation: VTPixelRotationSession?
    private var scaled: CVPixelBufferPool?
    private var turned: CVPixelBufferPool?
    private var shape: Shape?
    private var sentConfig = false

    struct Shape: Equatable {
        var width: Int
        var height: Int
        var quarterTurns: Int
    }

    enum Packet {
        case session(width: Int, height: Int)
        case config(Data)
        case frame(Data, key: Bool)
    }

    init(box: Int, bitrate: Int, emit: @escaping (Packet) -> Void) {
        self.box = box
        self.bitrate = bitrate
        self.emit = emit
    }

    /// `quarterTurns` clockwise, applied so the picture is upright.
    func encode(_ source: CVPixelBuffer, quarterTurns: Int) {
        let w = CVPixelBufferGetWidth(source)
        let h = CVPixelBufferGetHeight(source)
        let want = Shape(width: w, height: h, quarterTurns: quarterTurns)
        if want != shape { rebuild(want) }
        guard let session, let transfer, let scaled else { return }

        // Copy first: the simulator keeps drawing into its surface while we encode.
        guard var picture = buffer(from: scaled),
            VTPixelTransferSessionTransferImage(transfer, from: source, to: picture) == noErr
        else { return }
        if let rotation, let turned {
            guard let out = buffer(from: turned),
                VTPixelRotationSessionRotateImage(rotation, picture, out) == noErr
            else { return }
            picture = out
        }
        let now = CMClockGetTime(CMClockGetHostTimeClock())
        VTCompressionSessionEncodeFrame(
            session, imageBuffer: picture, presentationTimeStamp: now, duration: .invalid,
            frameProperties: nil, infoFlagsOut: nil
        ) { [weak self] status, _, sample in
            guard status == noErr, let sample else { return }
            self?.output(sample)
        }
    }

    private func rebuild(_ want: Shape) {
        if let session { VTCompressionSessionInvalidate(session) }
        session = nil
        rotation = nil
        turned = nil
        shape = want
        sentConfig = false

        let scale = min(1, Double(box) / Double(max(want.width, want.height)))
        let even = { (n: Int) in max(2, Int((Double(n) * scale / 2).rounded()) * 2) }
        let w = even(want.width)
        let h = even(want.height)
        let sideways = want.quarterTurns % 2 == 1
        let outW = sideways ? h : w
        let outH = sideways ? w : h

        VTPixelTransferSessionCreate(allocator: nil, pixelTransferSessionOut: &transfer)
        if let transfer {
            VTSessionSetProperty(
                transfer, key: kVTPixelTransferPropertyKey_DestinationYCbCrMatrix,
                value: kCVImageBufferYCbCrMatrix_ITU_R_709_2)
        }
        scaled = pool(w, h)
        if want.quarterTurns != 0 {
            VTPixelRotationSessionCreate(nil, &rotation)
            let turn = [
                kVTRotation_0, kVTRotation_CW90, kVTRotation_180, kVTRotation_CCW90,
            ][want.quarterTurns % 4]
            if let rotation {
                VTSessionSetProperty(
                    rotation, key: kVTPixelRotationPropertyKey_Rotation, value: turn)
            }
            turned = pool(outW, outH)
        }

        var made: VTCompressionSession?
        let spec = [
            kVTVideoEncoderSpecification_RequireHardwareAcceleratedVideoEncoder: true
        ] as CFDictionary
        let status = VTCompressionSessionCreate(
            allocator: nil, width: Int32(outW), height: Int32(outH),
            codecType: kCMVideoCodecType_H264, encoderSpecification: spec,
            imageBufferAttributes: nil, compressedDataAllocator: nil, outputCallback: nil,
            refcon: nil, compressionSessionOut: &made)
        guard status == noErr, let made else { die("the video encoder did not start (\(status))") }
        let props: [CFString: Any] = [
            kVTCompressionPropertyKey_RealTime: true,
            kVTCompressionPropertyKey_PrioritizeEncodingSpeedOverQuality: true,
            kVTCompressionPropertyKey_AllowFrameReordering: false,
            kVTCompressionPropertyKey_ProfileLevel: kVTProfileLevel_H264_ConstrainedBaseline_AutoLevel,
            kVTCompressionPropertyKey_MaxKeyFrameInterval: 60,
            // A still screen sends few frames, so time must bound the wait for a key frame too.
            kVTCompressionPropertyKey_MaxKeyFrameIntervalDuration: 5,
            kVTCompressionPropertyKey_AverageBitRate: bitrate,
            kVTCompressionPropertyKey_ExpectedFrameRate: 60,
        ]
        for (key, value) in props {
            VTSessionSetProperty(made, key: key, value: value as CFTypeRef)
        }
        VTCompressionSessionPrepareToEncodeFrames(made)
        session = made
        emit(.session(width: outW, height: outH))
    }

    private func output(_ sample: CMSampleBuffer) {
        guard let block = CMSampleBufferGetDataBuffer(sample) else { return }
        let attachments =
            CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: false)
            as? [[CFString: Any]]
        let key = !(attachments?.first?[kCMSampleAttachmentKey_NotSync] as? Bool ?? false)
        if key, !sentConfig, let format = CMSampleBufferGetFormatDescription(sample) {
            emit(.config(parameterSets(format)))
            sentConfig = true
        }
        var bytes = Data(count: CMBlockBufferGetDataLength(block))
        bytes.withUnsafeMutableBytes { raw in
            guard let base = raw.baseAddress else { return }
            CMBlockBufferCopyDataBytes(
                block, atOffset: 0, dataLength: raw.count, destination: base)
            // AVCC lengths become Annex-B start codes; both are four bytes, so in place.
            var at = 0
            while at + 4 <= raw.count {
                let size = Int(
                    UInt32(bigEndian: raw.loadUnaligned(fromByteOffset: at, as: UInt32.self)))
                raw.storeBytes(of: UInt32(1).bigEndian, toByteOffset: at, as: UInt32.self)
                at += 4 + size
            }
        }
        emit(.frame(bytes, key: key))
    }

    private func parameterSets(_ format: CMFormatDescription) -> Data {
        var out = Data()
        for i in 0..<2 {
            var p: UnsafePointer<UInt8>?
            var size = 0
            guard
                CMVideoFormatDescriptionGetH264ParameterSetAtIndex(
                    format, parameterSetIndex: i, parameterSetPointerOut: &p,
                    parameterSetSizeOut: &size, parameterSetCountOut: nil,
                    nalUnitHeaderLengthOut: nil) == noErr, let p
            else { continue }
            out.append(contentsOf: [0, 0, 0, 1])
            out.append(p, count: size)
        }
        return out
    }

    private func pool(_ w: Int, _ h: Int) -> CVPixelBufferPool? {
        let attrs = [
            kCVPixelBufferPixelFormatTypeKey: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
            kCVPixelBufferWidthKey: w,
            kCVPixelBufferHeightKey: h,
            kCVPixelBufferIOSurfacePropertiesKey: [:] as CFDictionary,
        ] as CFDictionary
        var pool: CVPixelBufferPool?
        CVPixelBufferPoolCreate(nil, nil, attrs, &pool)
        return pool
    }

    private func buffer(from pool: CVPixelBufferPool) -> CVPixelBuffer? {
        var b: CVPixelBuffer?
        CVPixelBufferPoolCreatePixelBuffer(nil, pool, &b)
        return b
    }
}
