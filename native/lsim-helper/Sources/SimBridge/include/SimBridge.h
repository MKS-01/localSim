#import <CoreGraphics/CoreGraphics.h>
#import <Foundation/Foundation.h>
#import <IOSurface/IOSurfaceObjC.h>

NS_ASSUME_NONNULL_BEGIN

typedef NS_ENUM(NSInteger, LSTouchPhase) { LSTouchDown, LSTouchMove, LSTouchUp };

/// One booted simulator's screen and input, through CoreSimulator and SimulatorKit.
/// Both are private: they are loaded at run time and every lookup is checked, so an Xcode
/// that changed them gives an error here, not a crash.
@interface LSSimulator : NSObject

+ (nullable instancetype)openUDID:(NSString *)udid
                     developerDir:(NSString *)developerDir
                            error:(NSError **)error;

/// Calls back on `queue` when the screen changes, and with each new surface it draws into.
- (void)startOnQueue:(dispatch_queue_t)queue
           onSurface:(void (^)(IOSurface *surface))onSurface
            onDamage:(void (^)(void))onDamage;

/// UIInterfaceOrientation of what is on screen (1 portrait … 4), or 0 when unknown.
@property(readonly) NSInteger uiOrientation;

/// x and y are fractions of the panel held in portrait.
- (void)touch:(LSTouchPhase)phase x:(double)x y:(double)y;
/// A USB HID keyboard usage (page 7).
- (void)keyUsage:(uint32_t)usage down:(BOOL)down;
- (void)homeDown:(BOOL)down;
/// UIDeviceOrientation: 1 portrait, 3 landscape left, 4 landscape right.
- (BOOL)setDeviceOrientation:(uint32_t)orientation;

@end

NS_ASSUME_NONNULL_END
