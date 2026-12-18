// Load only in Electron's main process inside the outer signed Belka .app.
#import <Foundation/Foundation.h>
#import <SystemExtensions/SystemExtensions.h>
#include <node_api.h>
#include <atomic>
#include <string>
#include "CameraIdentity.h"

namespace {
std::atomic<bool> closing{false};
NSDictionary *snapshot() {
    NSBundle *host = NSBundle.mainBundle;
    NSString *hostID = host.bundleIdentifier ?: @"";
    NSURL *location = [host.bundleURL URLByAppendingPathComponent:
        [NSString stringWithFormat:@"Contents/Library/SystemExtensions/%@.systemextension", @BELKA_EXTENSION_ID]];
    NSBundle *extension = [NSBundle bundleWithURL:location];
    BOOL embedded = [extension.bundleIdentifier isEqualToString:@BELKA_EXTENSION_ID];
    NSString *path = host.bundleURL.URLByStandardizingPath.path;
    NSString *userApplications = [NSHomeDirectory() stringByAppendingPathComponent:@"Applications/"];
    BOOL applications = [path hasPrefix:@"/Applications/"] || [path hasPrefix:userApplications];
    BOOL expected = [hostID isEqualToString:@BELKA_HOST_ID] && [path hasSuffix:@".app"];
    return @{@"platform": @"darwin", @"state": !expected ? @"unsupported-host" : (embedded ? @"component-present" : @"component-missing"),
        @"hostBundleID": hostID, @"teamID": @BELKA_TEAM_ID, @"extensionBundleID": @BELKA_EXTENSION_ID, @"cameraName": @BELKA_CAMERA_NAME,
        @"extensionEmbedded": @(embedded), @"hostInApplications": @(applications),
        @"activationState": @"unknown", @"requiresSystemApproval": @YES};
}
void valueToJS(napi_env env, NSDictionary *dictionary, napi_value *value) {
    NSData *data = [NSJSONSerialization dataWithJSONObject:dictionary options:0 error:nil];
    const char *text = data ? static_cast<const char *>(data.bytes) : "{}";
    size_t length = data ? data.length : 2;
    napi_value jsonText, global, json, parser;
    napi_create_string_utf8(env, text, length, &jsonText);
    napi_get_global(env, &global); napi_get_named_property(env, global, "JSON", &json);
    napi_get_named_property(env, json, "parse", &parser);
    napi_call_function(env, json, parser, 1, &jsonText, value);
}
void deliver(napi_env env, napi_value callback, void *, void *raw) {
    std::string *message = static_cast<std::string *>(raw);
    if (env && callback) {
        napi_value jsonText, global, json, parser, value, ignored;
        napi_create_string_utf8(env, message->data(), message->size(), &jsonText);
        napi_get_global(env, &global); napi_get_named_property(env, global, "JSON", &json);
        napi_get_named_property(env, json, "parse", &parser);
        if (napi_call_function(env, json, parser, 1, &jsonText, &value) == napi_ok)
            napi_call_function(env, global, callback, 1, &value, &ignored);
    }
    delete message;
}
}

@interface BelkaExtensionRequest : NSObject <OSSystemExtensionRequestDelegate>
@property(nonatomic, assign) napi_threadsafe_function callback;
@property(nonatomic, copy) NSString *operation;
@property(nonatomic, copy) NSString *requestID;
@property(nonatomic, assign) BOOL done;
- (void)send:(NSString *)state terminal:(BOOL)terminal error:(NSDictionary *)error;
@end
static BelkaExtensionRequest *activeRequest = nil;

@implementation BelkaExtensionRequest
- (void)send:(NSString *)state terminal:(BOOL)terminal error:(NSDictionary *)error {
    @synchronized(BelkaExtensionRequest.class) {
        if (self.done || closing.load()) return;
        NSMutableDictionary *value = [@{@"state":state, @"terminal":@(terminal), @"operation":self.operation,
            @"requestId":self.requestID} mutableCopy];
        if (error) value[@"error"] = error;
        NSData *data = [NSJSONSerialization dataWithJSONObject:value options:0 error:nil];
        auto *text = new std::string(static_cast<const char *>(data.bytes), data.length);
        if (napi_call_threadsafe_function(self.callback, text, napi_tsfn_nonblocking) != napi_ok) delete text;
        if (terminal) {
            self.done = YES;
            napi_release_threadsafe_function(self.callback, napi_tsfn_release);
            self.callback = nullptr;
            if (activeRequest == self) activeRequest = nil;
        }
    }
}
- (void)requestNeedsUserApproval:(OSSystemExtensionRequest *)request {
    [self send:@"waiting-user-approval" terminal:NO error:nil];
}
- (void)request:(OSSystemExtensionRequest *)request didFailWithError:(NSError *)error {
    [self send:@"error" terminal:YES error:@{@"code":@"activation-failed", @"domain":error.domain,
        @"nativeCode":@(error.code), @"message":@"macOS did not complete the requested Belka camera extension operation."}];
}
- (void)request:(OSSystemExtensionRequest *)request didFinishWithResult:(OSSystemExtensionRequestResult)result {
    [self send:result == OSSystemExtensionRequestCompleted ? @"completed" : @"reboot-required" terminal:YES error:nil];
}
- (OSSystemExtensionReplacementAction)request:(OSSystemExtensionRequest *)request
    actionForReplacingExtension:(OSSystemExtensionProperties *)existing
    withExtension:(OSSystemExtensionProperties *)extension {
    // Automatic upgrades are permitted; never silently replace a newer installed extension with an older one.
    return [extension.bundleVersion compare:existing.bundleVersion options:NSNumericSearch] == NSOrderedDescending
        ? OSSystemExtensionReplacementActionReplace : OSSystemExtensionReplacementActionCancel;
}
@end

static napi_value status(napi_env env, napi_callback_info) {
    @autoreleasepool { napi_value result; valueToJS(env, snapshot(), &result); return result; }
}
static napi_value request(napi_env env, napi_callback_info info) {
    @autoreleasepool {
        size_t argc = 2; napi_value argv[2];
        napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
        napi_valuetype operationType, callbackType;
        if (argc != 2 || napi_typeof(env, argv[0], &operationType) != napi_ok || operationType != napi_string ||
            napi_typeof(env, argv[1], &callbackType) != napi_ok || callbackType != napi_function) {
            napi_throw_type_error(env, "invalid-operation", "request requires an operation and one-object callback"); return nullptr;
        }
        char operation[16]{}; size_t length = 0;
        napi_get_value_string_utf8(env, argv[0], operation, sizeof(operation), &length);
        NSString *action = [NSString stringWithUTF8String:operation];
        if (![action isEqualToString:@"activate"] && ![action isEqualToString:@"deactivate"]) {
            napi_throw_error(env, "invalid-operation", "Only activate or deactivate is supported"); return nullptr;
        }
        NSDictionary *state = snapshot();
        if ([state[@"state"] isEqual:@"unsupported-host"] || ![state[@"hostInApplications"] boolValue]) {
            napi_throw_error(env, "unsupported-host", "Run the installed outer Belka application from Applications"); return nullptr;
        }
        if (![state[@"extensionEmbedded"] boolValue]) {
            napi_throw_error(env, "component-missing", "The signed Belka camera extension is missing from this app"); return nullptr;
        }
        @synchronized(BelkaExtensionRequest.class) {
            if (activeRequest) { napi_throw_error(env, "request-pending", "An extension request is already pending"); return nullptr; }
            BelkaExtensionRequest *delegate = [BelkaExtensionRequest new];
            delegate.operation = action; delegate.requestID = NSUUID.UUID.UUIDString.lowercaseString;
            napi_value name; napi_create_string_utf8(env, "BelkaCameraExtensionRequest", NAPI_AUTO_LENGTH, &name);
            napi_threadsafe_function callback = nullptr;
            if (napi_create_threadsafe_function(env, argv[1], nullptr, name, 8, 1, nullptr, nullptr, nullptr,
                    deliver, &callback) != napi_ok) {
                napi_throw_error(env, "bridge-failed", "Cannot create extension callback"); return nullptr;
            }
            delegate.callback = callback;
            activeRequest = delegate;
            dispatch_async(dispatch_get_main_queue(), ^{
                if (closing.load() || delegate.done) return;
                OSSystemExtensionRequest *native = [action isEqualToString:@"activate"]
                    ? [OSSystemExtensionRequest activationRequestForExtension:@BELKA_EXTENSION_ID queue:dispatch_get_main_queue()]
                    : [OSSystemExtensionRequest deactivationRequestForExtension:@BELKA_EXTENSION_ID queue:dispatch_get_main_queue()];
                native.delegate = delegate;
                [OSSystemExtensionManager.sharedManager submitRequest:native];
            });
            napi_value result;
            valueToJS(env, @{@"requestId":delegate.requestID, @"operation":action, @"accepted":@YES}, &result);
            return result;
        }
    }
}
static void cleanup(void *) {
    closing.store(true);
    @synchronized(BelkaExtensionRequest.class) {
        if (activeRequest && !activeRequest.done) {
            activeRequest.done = YES;
            napi_release_threadsafe_function(activeRequest.callback, napi_tsfn_abort);
            activeRequest.callback = nullptr;
        }
        activeRequest = nil;
    }
}
static napi_value initialize(napi_env env, napi_value exports) {
    napi_property_descriptor properties[] = {
        {"status", nullptr, status, nullptr, nullptr, nullptr, napi_default, nullptr},
        {"request", nullptr, request, nullptr, nullptr, nullptr, napi_default, nullptr},
    };
    napi_define_properties(env, exports, 2, properties);
    napi_add_env_cleanup_hook(env, cleanup, nullptr);
    return exports;
}
NAPI_MODULE(NODE_GYP_MODULE_NAME, initialize)
