#import <AppKit/AppKit.h>
#include <node_api.h>

static const NSUInteger kColorCount = 7;
static const CGFloat kSwatchRadius = 6; // Same 12 pt diameter as FILE_LABEL_SWATCH_SIZE.
static NSString *activeMarker;
static id insertionObserver;

static void StopObserving() {
  if (insertionObserver) {
    [[NSNotificationCenter defaultCenter] removeObserver:insertionObserver];
    insertionObserver = nil;
  }
}

static void Disarm() {
  StopObserving();
  activeMarker = nil;
}

@class OFLabelSwatch;
@interface OFLabelPalette : NSMenu <NSMenuDelegate>
@property(nonatomic, strong) NSMenu *commands;
@property(nonatomic, copy) NSString *marker;
@property(nonatomic, weak) NSMenuItem *focusedItem;
@property(nonatomic, weak) OFLabelSwatch *shownSwatch;
@end

@interface OFLabelSwatch : NSButton
@property(nonatomic, strong) NSColor *color;
@property(nonatomic) BOOL emphasized;
@property(nonatomic) BOOL checked;
@property(nonatomic, strong) NSTrackingArea *hoverArea;
- (void)updatePointerEmphasis;
@end

@implementation OFLabelSwatch
- (NSRect)focusRingMaskBounds { return NSZeroRect; }
- (void)drawFocusRingMask {}

- (NSPoint)swatchCenter {
  // AppKit lays out the palette's hit targets. Align the glyph with the other menu icons.
  return NSMakePoint(10, NSMidY(self.bounds));
}

- (CGFloat)swatchRadius { return self.emphasized ? kSwatchRadius + 1 : kSwatchRadius; }

- (void)updateTrackingAreas {
  [super updateTrackingAreas];
  if (self.hoverArea) [self removeTrackingArea:self.hoverArea];
  self.hoverArea = [[NSTrackingArea alloc] initWithRect:NSZeroRect
      options:NSTrackingInVisibleRect | NSTrackingMouseEnteredAndExited | NSTrackingMouseMoved | NSTrackingActiveAlways
      owner:self userInfo:nil];
  [self addTrackingArea:self.hoverArea];
}

- (void)updatePointerEmphasis {
  OFLabelPalette *palette = (OFLabelPalette *)self.target;
  NSPoint point = [self convertPoint:self.window.mouseLocationOutsideOfEventStream fromView:nil];
  NSPoint center = self.swatchCenter;
  if (self.window && hypot(point.x - center.x, point.y - center.y) <= self.swatchRadius) palette.shownSwatch = self;
  else if (palette.shownSwatch == self) palette.shownSwatch = nil;
}

- (void)mouseEntered:(NSEvent *)event { [self updatePointerEmphasis]; }
- (void)mouseMoved:(NSEvent *)event { [self updatePointerEmphasis]; }
- (void)mouseExited:(NSEvent *)event { [self updatePointerEmphasis]; }

- (void)drawRect:(NSRect)dirtyRect {
  const NSPoint center = self.swatchCenter;
  const CGFloat radius = self.swatchRadius;
  const NSRect circle = NSMakeRect(center.x - radius, center.y - radius, 2 * radius, 2 * radius);
  [self.color setFill];
  [[NSBezierPath bezierPathWithOvalInRect:circle] fill];
  [[self.color blendedColorWithFraction:0.23 ofColor:NSColor.whiteColor] setFill];
  [[NSBezierPath bezierPathWithOvalInRect:NSInsetRect(circle, 1, 1)] fill];

  if (!self.checked && !self.emphasized) return;
  NSBezierPath *mark = [NSBezierPath bezierPath];
  mark.lineWidth = 1.4;
  mark.lineCapStyle = NSLineCapStyleRound;
  mark.lineJoinStyle = NSLineJoinStyleRound;
  if (self.checked && self.emphasized) {
    [mark moveToPoint:NSMakePoint(center.x - 2.4, center.y - 2.4)];
    [mark lineToPoint:NSMakePoint(center.x + 2.4, center.y + 2.4)];
    [mark moveToPoint:NSMakePoint(center.x + 2.4, center.y - 2.4)];
    [mark lineToPoint:NSMakePoint(center.x - 2.4, center.y + 2.4)];
  } else if (self.checked) {
    [mark moveToPoint:NSMakePoint(center.x - 3, center.y)];
    [mark lineToPoint:NSMakePoint(center.x - 1, center.y + 2)];
    [mark lineToPoint:NSMakePoint(center.x + 3, center.y - 2.5)];
  } else {
    [mark moveToPoint:NSMakePoint(center.x - 3, center.y)];
    [mark lineToPoint:NSMakePoint(center.x + 3, center.y)];
    [mark moveToPoint:NSMakePoint(center.x, center.y - 3)];
    [mark lineToPoint:NSMakePoint(center.x, center.y + 3)];
  }
  [NSColor.whiteColor setStroke];
  [mark stroke];
}
@end

@interface OFLabelMenuItem : NSMenuItem
@end

@implementation OFLabelMenuItem
- (BOOL)accessibilityPerformPress {
  return [NSApp sendAction:self.action to:self.target from:self];
}
@end

@implementation OFLabelPalette
- (void)setShownSwatch:(OFLabelSwatch *)swatch {
  if (_shownSwatch == swatch) return;
  _shownSwatch.emphasized = NO;
  _shownSwatch.needsDisplay = YES;
  _shownSwatch = swatch;
  swatch.emphasized = YES;
  swatch.needsDisplay = YES;
}

- (void)choose:(id)sender {
  NSInteger index = [sender tag];
  if (![activeMarker isEqualToString:self.marker] || index < 0 || index >= self.commands.numberOfItems) return;
  NSMenu *commands = self.commands;
  Disarm();
  [self.supermenu cancelTracking];
  [commands performActionForItemAtIndex:index];
}

- (void)menu:(NSMenu *)menu willHighlightItem:(NSMenuItem *)item {
  NSMenuItem *previous = self.focusedItem;
  self.focusedItem = item;
  NSEvent *event = NSApp.currentEvent;
  // AppKit can keep a palette item highlighted after the pointer leaves its cell.
  // Pointer emphasis belongs to the swatch tracking area, keyboard emphasis to the menu.
  if (event.type == NSEventTypeKeyDown) self.shownSwatch = (OFLabelSwatch *)item.view;
  else {
    [(OFLabelSwatch *)previous.view updatePointerEmphasis];
    [(OFLabelSwatch *)item.view updatePointerEmphasis];
  }
  // For a custom item view AppKit navigates the palette, then clears its highlight
  // on keyboard activation. Forward that specific key just as the button forwards a click.
  if (!item && previous && event.type == NSEventTypeKeyDown) {
    NSString *key = event.charactersIgnoringModifiers;
    if ([key isEqualToString:@"\r"] || [key isEqualToString:@"\x03"] || [key isEqualToString:@" "])
      [self choose:previous];
  }
}
@end

// Only a menu built for this exact request can carry the one-use marker. Forward
// selection to its original Electron item to preserve the menu's ownership checks.
API_AVAILABLE(macos(14.0))
static void InstallColors(NSMenuItem *parent, NSString *marker, NSUInteger checkedMask) {
  NSMenu *commands = parent.submenu;
  parent.toolTip = nil;
  if (commands.presentationStyle != NSMenuPresentationStylePalette ||
      commands.numberOfItems != kColorCount) return;
  NSMutableSet<NSString *> *names = [NSMutableSet setWithCapacity:kColorCount];
  for (NSMenuItem *command in commands.itemArray) {
    if (command.submenu || !command.target || !command.action || !command.title.length ||
        [names containsObject:command.title]) return;
    [names addObject:command.title];
  }

  // Keep this semantic color order aligned with FILE_LABEL_PRESETS in the renderer.
  NSArray<NSColor *> *colors = @[NSColor.systemRedColor, NSColor.systemOrangeColor,
      NSColor.systemYellowColor, NSColor.systemGreenColor, NSColor.systemBlueColor,
      NSColor.systemIndigoColor, NSColor.systemPurpleColor];
  OFLabelPalette *palette = [[OFLabelPalette alloc] initWithTitle:commands.title];
  palette.presentationStyle = NSMenuPresentationStylePalette;
  palette.font = [NSFont menuFontOfSize:6.5];
  palette.autoenablesItems = NO;
  palette.delegate = palette;
  palette.commands = commands;
  palette.marker = marker;
  for (NSInteger index = 0; index < (NSInteger)kColorCount; index++) {
    NSMenuItem *command = [commands itemAtIndex:index];
    OFLabelMenuItem *item = [[OFLabelMenuItem alloc] initWithTitle:command.title action:@selector(choose:) keyEquivalent:@""];
    item.tag = index;
    item.target = palette;
    OFLabelSwatch *swatch = [[OFLabelSwatch alloc] initWithFrame:NSMakeRect(0, 0, 24, 30)];
    swatch.bordered = NO;
    swatch.focusRingType = NSFocusRingTypeNone;
    swatch.title = command.title;
    swatch.accessibilityElement = NO; // The menu item exposes the name, checkmark and press action.
    swatch.color = colors[index];
    swatch.checked = (checkedMask & (1u << index)) != 0;
    swatch.tag = index;
    swatch.target = palette;
    swatch.action = @selector(choose:);
    item.state = swatch.checked ? NSControlStateValueOn : NSControlStateValueOff;
    item.view = swatch;
    [palette addItem:item];
  }
  parent.menu.minimumWidth = MAX(parent.menu.minimumWidth, 210);
  parent.submenu = palette;
}

static NSString *ReadString(napi_env env, napi_value value, size_t maxBytes) {
  size_t length = 0;
  if (napi_get_value_string_utf8(env, value, NULL, 0, &length) != napi_ok ||
      !length || length > maxBytes) return nil;
  char buffer[129];
  if (napi_get_value_string_utf8(env, value, buffer, sizeof(buffer), &length) != napi_ok) return nil;
  return [[NSString alloc] initWithBytes:buffer length:length encoding:NSUTF8StringEncoding];
}

static bool ArmRequest(napi_env env, napi_callback_info info) {
  if (![NSThread isMainThread]) return false;
  if (@available(macOS 14.0, *)) {
    napi_value args[2];
    size_t count = 2;
    if (napi_get_cb_info(env, info, &count, args, NULL, NULL) != napi_ok || count != 2) return false;
    NSString *marker = ReadString(env, args[0], 128);
    double mask = 0;
    if (![marker hasPrefix:@"omniflow-file-labels-"] ||
        napi_get_value_double(env, args[1], &mask) != napi_ok || !(mask >= 0 && mask < (1u << kColorCount)) ||
        mask != (NSUInteger)mask) return false;
    Disarm();
    activeMarker = marker;
    insertionObserver = [[NSNotificationCenter defaultCenter]
        addObserverForName:NSMenuDidAddItemNotification object:nil queue:nil
                usingBlock:^(NSNotification *note) {
      if (![NSThread isMainThread] || ![note.object isKindOfClass:NSMenu.class]) return;
      NSMenu *menu = note.object;
      NSNumber *index = note.userInfo[@"NSMenuItemIndex"];
      if (![index isKindOfClass:NSNumber.class] || index.unsignedIntegerValue >= (NSUInteger)menu.numberOfItems) return;
      NSMenuItem *item = [menu itemAtIndex:index.integerValue];
      if (![item.toolTip isEqualToString:marker]) return;
      StopObserving();
      InstallColors(item, marker, (NSUInteger)mask);
    }];
    return true;
  }
  return false;
}

static napi_value Arm(napi_env env, napi_callback_info info) {
  napi_value result;
  napi_get_boolean(env, ArmRequest(env, info), &result);
  return result;
}

static napi_value DisarmRequest(napi_env env, napi_callback_info info) {
  napi_value marker;
  size_t count = 1;
  if ([NSThread isMainThread] && napi_get_cb_info(env, info, &count, &marker, NULL, NULL) == napi_ok &&
      count == 1 && [activeMarker isEqualToString:ReadString(env, marker, 128)]) Disarm();
  napi_value result;
  napi_get_undefined(env, &result);
  return result;
}

static void Cleanup(void *) {
  if ([NSThread isMainThread]) Disarm();
}

NAPI_MODULE_INIT() {
  napi_property_descriptor api[] = {
    {"arm", NULL, Arm, NULL, NULL, NULL, napi_default, NULL},
    {"disarm", NULL, DisarmRequest, NULL, NULL, NULL, napi_default, NULL},
  };
  napi_define_properties(env, exports, sizeof(api) / sizeof(api[0]), api);
  napi_add_env_cleanup_hook(env, Cleanup, NULL);
  return exports;
}
