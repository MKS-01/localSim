#import "SimBridge.h"

#import <dlfcn.h>
#import <mach/mach.h>
#import <objc/message.h>

// The private calls used, declared by hand. Checked against Xcode 27.1.
@interface NSObject (LSPrivate)
+ (id)sharedServiceContextForDeveloperDir:(NSString *)dir error:(NSError **)error;
- (id)defaultDeviceSetWithError:(NSError **)error;
- (NSArray *)devices;
- (NSUUID *)UDID;
- (id)io;
- (NSArray *)ioPorts;
- (id)descriptor;
- (unsigned short)displayClass;
- (IOSurface *)framebufferSurface;
- (id)screenProperties;
- (mach_port_t)lookup:(NSString *)name error:(NSError **)error;
- (void)registerCallbackWithUUID:(NSUUID *)uuid
        ioSurfacesChangeCallback:(void (^)(IOSurface *, IOSurface *))callback;
- (void)registerCallbackWithUUID:(NSUUID *)uuid
        damageRectanglesCallback:(void (^)(NSArray *))callback;
- (instancetype)initWithDevice:(id)device error:(NSError **)error;
- (void)sendWithMessage:(void *)message
           freeWhenDone:(BOOL)free
        completionQueue:(dispatch_queue_t)queue
             completion:(void (^)(NSError *))completion;
@end

// Argument order read from SimulatorKit's code. NULL means the event was dropped: a drag
// within 16 ms of the last one.
typedef void *(*TouchMessage)(CGPoint *one, CGPoint *two, uint32_t target, NSUInteger eventType,
                              uint64_t edge, CGSize size);
typedef void *(*ButtonMessage)(uint32_t button, uint32_t direction, uint32_t target);
typedef void *(*KeyMessage)(uint32_t usage, uint32_t direction);

static const uint32_t kTargetScreen = 0x32;
static const uint32_t kTargetButtons = 0x33;
static const uint32_t kButtonHome = 0x0;
static const uint32_t kDown = 1;
static const uint32_t kUp = 2;

static NSError *fail(NSString *text) {
    return [NSError errorWithDomain:@"lsim" code:1 userInfo:@{NSLocalizedDescriptionKey : text}];
}

@implementation LSSimulator {
    id _device;
    id _display;
    id _hid;
    dispatch_queue_t _hidQueue;
    TouchMessage _touch;
    ButtonMessage _button;
    KeyMessage _key;
}

+ (instancetype)openUDID:(NSString *)udid developerDir:(NSString *)dir error:(NSError **)error {
    NSString *kit = [[dir stringByDeletingLastPathComponent]
        stringByAppendingPathComponent:@"SharedFrameworks/SimulatorKit.framework/SimulatorKit"];
    void *core = dlopen(
        "/Library/Developer/PrivateFrameworks/CoreSimulator.framework/CoreSimulator", RTLD_NOW);
    void *sk = dlopen(kit.fileSystemRepresentation, RTLD_NOW);
    if (!core || !sk) {
        if (error) *error = fail(@"Xcode's simulator frameworks did not load");
        return nil;
    }
    Class context = NSClassFromString(@"SimServiceContext");
    if (![context respondsToSelector:@selector(sharedServiceContextForDeveloperDir:error:)]) {
        if (error) *error = fail(@"this Xcode's CoreSimulator is not one lsim-helper knows");
        return nil;
    }
    id set = [[context sharedServiceContextForDeveloperDir:dir error:error]
        defaultDeviceSetWithError:error];
    if (!set) return nil;

    LSSimulator *me = [LSSimulator new];
    for (id device in [set devices]) {
        if ([[[device UDID] UUIDString] isEqualToString:udid]) me->_device = device;
    }
    if (!me->_device) {
        if (error) *error = fail(@"no such simulator");
        return nil;
    }
    for (id port in [[me->_device io] ioPorts]) {
        id d = [port descriptor];
        if (![d respondsToSelector:@selector(framebufferSurface)]) continue;
        if (![d respondsToSelector:@selector(state)]) continue;
        id state = ((id(*)(id, SEL))objc_msgSend)(d, @selector(state));
        // Class 0 is the built-in screen; the others are external displays and CarPlay.
        if ([state respondsToSelector:@selector(displayClass)] && [state displayClass] == 0) {
            me->_display = d;
            break;
        }
    }
    if (!me->_display) {
        if (error) *error = fail(@"the simulator has no screen yet");
        return nil;
    }

    me->_touch = (TouchMessage)dlsym(sk, "IndigoHIDMessageForMouseNSEvent");
    me->_button = (ButtonMessage)dlsym(sk, "IndigoHIDMessageForButton");
    me->_key = (KeyMessage)dlsym(sk, "IndigoHIDMessageForKeyboardArbitrary");
    Class client = NSClassFromString(@"SimulatorKit.SimDeviceLegacyHIDClient");
    if (!me->_touch || !me->_button || !me->_key || !client) {
        if (error) *error = fail(@"this Xcode's SimulatorKit is not one lsim-helper knows");
        return nil;
    }
    me->_hid = [[client alloc] initWithDevice:me->_device error:error];
    if (!me->_hid) return nil;
    me->_hidQueue = dispatch_queue_create("lsim.hid", DISPATCH_QUEUE_SERIAL);
    return me;
}

- (void)startOnQueue:(dispatch_queue_t)queue
           onSurface:(void (^)(IOSurface *))onSurface
            onDamage:(void (^)(void))onDamage {
    [_display registerCallbackWithUUID:[NSUUID UUID]
              ioSurfacesChangeCallback:^(IOSurface *surface, IOSurface *masked) {
                  if (surface) dispatch_async(queue, ^{ onSurface(surface); });
              }];
    [_display registerCallbackWithUUID:[NSUUID UUID]
              damageRectanglesCallback:^(NSArray *rects) {
                  dispatch_async(queue, onDamage);
              }];
    IOSurface *now = [_display framebufferSurface];
    if (now) dispatch_async(queue, ^{ onSurface(now); });
}

- (NSInteger)uiOrientation {
    if (![_display respondsToSelector:@selector(screenProperties)]) return 0;
    id props = [_display screenProperties];
    SEL sel = NSSelectorFromString(@"uiOrientation");
    if (![props respondsToSelector:sel]) return 0;
    return ((unsigned int (*)(id, SEL))objc_msgSend)(props, sel);
}

- (void)send:(void *)message {
    if (!message) return;
    [_hid sendWithMessage:message
             freeWhenDone:YES
          completionQueue:_hidQueue
               completion:^(NSError *error) {
                   if (error) fprintf(stderr, "input was not delivered\n");
               }];
}

- (void)touch:(LSTouchPhase)phase x:(double)x y:(double)y {
    static const NSUInteger types[] = {1, 6, 2};  // NSEventType left mouse down, dragged, up
    CGPoint p = CGPointMake(x, y);
    [self send:_touch(&p, NULL, kTargetScreen, types[phase], 0, CGSizeMake(1, 1))];
}

- (void)keyUsage:(uint32_t)usage down:(BOOL)down {
    [self send:_key(usage, down ? kDown : kUp)];
}

- (void)homeDown:(BOOL)down {
    [self send:_button(kButtonHome, down ? kDown : kUp, kTargetButtons)];
}

- (BOOL)setDeviceOrientation:(uint32_t)orientation {
    // A GSEvent to SpringBoard's workspace port: what Simulator.app's Rotate menu sends.
    if (![_device respondsToSelector:@selector(lookup:error:)]) return NO;
    mach_port_t port = [_device lookup:@"PurpleWorkspacePort" error:nil];
    if (port == MACH_PORT_NULL) return NO;
    _Alignas(8) uint8_t buf[112] = {0};
    mach_msg_header_t *h = (mach_msg_header_t *)buf;
    h->msgh_bits = MACH_MSGH_BITS(MACH_MSG_TYPE_COPY_SEND, 0);
    h->msgh_size = 108;
    h->msgh_remote_port = port;
    h->msgh_id = 0x7B;
    *(uint32_t *)(buf + 0x18) = 50 | 0x20000;  // device orientation changed, sent by the host
    *(uint32_t *)(buf + 0x48) = 4;             // bytes of record data that follow
    *(uint32_t *)(buf + 0x4C) = orientation;
    kern_return_t kr = mach_msg(h, MACH_SEND_MSG | MACH_SEND_TIMEOUT, h->msgh_size, 0,
                                MACH_PORT_NULL, 500, MACH_PORT_NULL);
    mach_port_deallocate(mach_task_self(), port);
    return kr == KERN_SUCCESS;
}

@end
