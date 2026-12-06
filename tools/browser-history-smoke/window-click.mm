// Test-only AppKit input. Resolve the window by its own process-local number,
// then let the window hit-test its native child views at the requested point.
#import <AppKit/AppKit.h>
#import <ScreenCaptureKit/ScreenCaptureKit.h>
#import <objc/runtime.h>
#include <limits.h>
#include <unistd.h>
#include <node_api.h>
#include <cmath>
#include <initializer_list>

static napi_value Click(napi_env env, napi_callback_info info) {
  size_t argc = 5;
  napi_value args[5];
  bool rightClick = false, exactWindow = false;
  int32_t number = 0;
  double x = 0, y = 0;
  if (napi_get_cb_info(env, info, &argc, args, nullptr, nullptr) != napi_ok || (argc < 3 || argc > 5) ||
      (argc >= 4 && napi_get_value_bool(env, args[3], &rightClick) != napi_ok) ||
      (argc == 5 && napi_get_value_bool(env, args[4], &exactWindow) != napi_ok) ||
      napi_get_value_int32(env, args[0], &number) != napi_ok ||
      napi_get_value_double(env, args[1], &x) != napi_ok ||
      napi_get_value_double(env, args[2], &y) != napi_ok || !std::isfinite(x) || !std::isfinite(y)) {
    napi_throw_type_error(env, nullptr, "Expected window number and two coordinates");
    return nullptr;
  }
  NSWindow *window = [NSApp windowWithWindowNumber:number];
  NSView *content = window.contentView;
  const NSPoint client = NSMakePoint(x, content.isFlipped ? y : NSHeight(content.bounds) - y);
  if (!window || !window.isVisible || !content || !NSPointInRect(client, content.bounds)) {
    napi_throw_range_error(env, nullptr, "Point outside the visible fixture window");
    return nullptr;
  }
  const NSPoint screen = [window convertPointToScreen:[content convertPoint:client toView:nil]];
  const NSInteger hitNumber = [NSWindow windowNumberAtPoint:screen belowWindowWithWindowNumber:0];
  NSWindow *hit = [NSApp windowWithWindowNumber:hitNumber];
  // Window Server supplies the frontmost surface. Never post to another app or
  // even another workspace of this fixture when it covers the requested point.
  if (!hit || (hit != window && (exactWindow || hit.parentWindow != window))) {
    napi_throw_range_error(env, "FIXTURE_WINDOW_OCCLUDED", "The requested fixture window is not frontmost at this point");
    return nullptr;
  }
  const NSPoint location = [hit convertPointFromScreen:screen];
  for (const auto type : {rightClick ? NSEventTypeRightMouseDown : NSEventTypeLeftMouseDown,
                          rightClick ? NSEventTypeRightMouseUp : NSEventTypeLeftMouseUp}) {
    NSEvent *event = [NSEvent mouseEventWithType:type location:location modifierFlags:0
      timestamp:NSProcessInfo.processInfo.systemUptime windowNumber:hitNumber context:nil
      eventNumber:0 clickCount:1 pressure:type == NSEventTypeLeftMouseDown ? 1 : 0];
    [NSApp postEvent:event atStart:NO];
  }
  napi_value result;
  napi_create_int32(env, (int32_t)hitNumber, &result);
  return result;
}

// ScreenCaptureKit only receives windows belonging to this fixture. Its
// current-process query does not request permission to read the user's desktop.
static napi_value Capture(napi_env env, napi_callback_info info) {
  size_t argc = 3;
  napi_value args[3];
  int32_t parentId = 0, popupId = 0;
  char filePath[PATH_MAX] = {};
  size_t length;
  if (napi_get_cb_info(env, info, &argc, args, nullptr, nullptr) != napi_ok || argc != 3 ||
      napi_get_value_int32(env, args[0], &parentId) != napi_ok ||
      napi_get_value_int32(env, args[1], &popupId) != napi_ok ||
      napi_get_value_string_utf8(env, args[2], filePath, sizeof(filePath), &length) != napi_ok) {
    napi_throw_type_error(env, nullptr, "Expected parent, popup and PNG path");
    return nullptr;
  }
  NSWindow *parent = [NSApp windowWithWindowNumber:parentId];
  if (!parent || (popupId && [NSApp windowWithWindowNumber:popupId].parentWindow != parent)) {
    napi_throw_range_error(env, nullptr, "Capture requires the fixture's own window and attached child");
    return nullptr;
  }
  if (@available(macOS 14.4, *)) {
    NSString *path = [NSString stringWithUTF8String:filePath];
    void (^fail)(NSString *) = ^(NSString *message) {
      [message writeToFile:[path stringByAppendingString:@".error"] atomically:YES encoding:NSUTF8StringEncoding error:nil];
    };
    [SCShareableContent getCurrentProcessShareableContentWithCompletionHandler:^(SCShareableContent *content, NSError *error) {
      if (error) { fail(error.localizedDescription); return; }
      SCWindow *source = nil;
      NSMutableArray<SCWindow *> *windows = [NSMutableArray array];
      for (SCWindow *window in content.windows) {
        if (window.owningApplication.processID != getpid()) continue;
        if (window.windowID == (CGWindowID)parentId) source = window;
        if (window.windowID == (CGWindowID)parentId || (popupId && window.windowID == (CGWindowID)popupId))
          [windows addObject:window];
      }
      if (!source || windows.count != (popupId ? 2 : 1)) { fail(@"Fixture windows unavailable"); return; }
      SCDisplay *display = nil;
      for (SCDisplay *candidate in content.displays) {
        if (CGRectContainsPoint(candidate.frame, CGPointMake(CGRectGetMidX(source.frame),CGRectGetMidY(source.frame)))) {
          display = candidate; break;
        }
      }
      if (!display) { fail(@"Fixture display unavailable"); return; }
      SCContentFilter *filter = [[SCContentFilter alloc] initWithDisplay:display includingWindows:windows];
      SCStreamConfiguration *config = [[SCStreamConfiguration alloc] init];
      config.showsCursor = NO;
      config.ignoreShadowsDisplay = YES;
      config.includeChildWindows = NO;
      config.sourceRect = CGRectOffset(source.frame,-display.frame.origin.x,-display.frame.origin.y);
      config.width = (size_t)round(source.frame.size.width * 2);
      config.height = (size_t)round(source.frame.size.height * 2);
      [SCScreenshotManager captureImageWithFilter:filter configuration:config completionHandler:^(CGImageRef image, NSError *error) {
        if (!image || error) { fail(error.localizedDescription ?: @"Empty fixture image"); return; }
        NSBitmapImageRep *bitmap = [[NSBitmapImageRep alloc] initWithCGImage:image];
        NSData *png = [bitmap representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
        if (![png writeToFile:path atomically:YES]) fail(@"Could not write fixture image");
      }];
    }];
  } else {
    napi_throw_error(env, nullptr, "Window-scoped fixture screenshots require macOS 14.4 or newer");
    return nullptr;
  }
  napi_value result;
  napi_get_undefined(env, &result);
  return result;
}

// Redirect only this isolated Electron process to a private test pasteboard.
// Both Chromium's editing commands and the test use real native pasteboard APIs.
static NSPasteboard *privateBoard;
static napi_value PrivateClipboard(napi_env env, napi_callback_info info) {
  size_t argc=1; napi_value args[1], result;
  napi_get_cb_info(env, info, &argc, args, nullptr, nullptr);
  if (!privateBoard) {
    privateBoard=[NSPasteboard pasteboardWithUniqueName];
    Method method=class_getClassMethod(NSPasteboard.class,@selector(generalPasteboard));
    method_setImplementation(method,imp_implementationWithBlock(^NSPasteboard *(id receiver){ return privateBoard; }));
  }
  if (argc) {
    char value[4096]; size_t length;
    if (napi_get_value_string_utf8(env,args[0],value,sizeof(value),&length)!=napi_ok) {
      napi_throw_type_error(env,nullptr,"Expected text"); return nullptr;
    }
    [privateBoard clearContents];
    [privateBoard setString:[NSString stringWithUTF8String:value] forType:NSPasteboardTypeString];
  }
  NSString *current=[privateBoard stringForType:NSPasteboardTypeString] ?: @"";
  napi_create_string_utf8(env,current.UTF8String,NAPI_AUTO_LENGTH,&result);
  return result;
}

// Select an item only from this process's next matching native edit menu.
static napi_value ChooseMenu(napi_env env, napi_callback_info info) {
  char label[128]; size_t argc=1, length; napi_value args[1], result;
  napi_get_cb_info(env,info,&argc,args,nullptr,nullptr);
  if (argc != 1 || napi_get_value_string_utf8(env,args[0],label,sizeof(label),&length)!=napi_ok) {
    napi_throw_type_error(env,nullptr,"Expected edit menu label"); return nullptr;
  }
  NSString *name=[NSString stringWithUTF8String:label];
  __block id observer;
  observer=[NSNotificationCenter.defaultCenter addObserverForName:NSMenuDidBeginTrackingNotification
    object:nil queue:nil usingBlock:^(NSNotification *note) {
      NSMenu *menu=note.object;
      const NSInteger index=[menu indexOfItemWithTitle:name];
      if (index<0 || ![menu itemAtIndex:index].enabled) return;
      [NSNotificationCenter.defaultCenter removeObserver:observer];
      observer=nil;
      CFRunLoopPerformBlock(CFRunLoopGetMain(),(__bridge CFStringRef)NSEventTrackingRunLoopMode,^{
        [menu performActionForItemAtIndex:index];
        [menu cancelTracking];
      });
      CFRunLoopWakeUp(CFRunLoopGetMain());
    }];
  napi_get_undefined(env,&result); return result;
}

static napi_value Init(napi_env env, napi_value exports) {
  napi_value click;
  napi_create_function(env, "click", NAPI_AUTO_LENGTH, Click, nullptr, &click);
  napi_set_named_property(env, exports, "click", click);
  napi_value capture;
  napi_create_function(env, "capture", NAPI_AUTO_LENGTH, Capture, nullptr, &capture);
  napi_set_named_property(env, exports, "capture", capture);
  napi_value pasteboard, menu;
  napi_create_function(env,"privateClipboard",NAPI_AUTO_LENGTH,PrivateClipboard,nullptr,&pasteboard);
  napi_set_named_property(env,exports,"privateClipboard",pasteboard);
  napi_create_function(env,"chooseMenu",NAPI_AUTO_LENGTH,ChooseMenu,nullptr,&menu);
  napi_set_named_property(env,exports,"chooseMenu",menu);
  return exports;
}
NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
