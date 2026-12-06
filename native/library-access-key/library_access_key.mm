#import <Foundation/Foundation.h>
#import <LocalAuthentication/LocalAuthentication.h>
#import <Security/Security.h>
#include <node_api.h>

#include <atomic>
#include <memory>
#include <mutex>

namespace {

constexpr size_t kScopeSize = 32;
constexpr size_t kMaxChallengeSize = 2048;
constexpr int64_t kAuthenticationTimeout = 90 * NSEC_PER_SEC;
NSString* const kKeyLabel = @"OmniFlow 资料库访问密钥";
NSString* const kKeyTagPrefix = @"com.loyce.omniflow.library-access.v1.";

struct Authentication {
  LAContext* context = [[LAContext alloc] init];
  std::atomic<bool> cancelled{false};

  void Cancel() {
    cancelled.store(true);
    [context invalidate];
  }
};

struct KeyJob {
  NSData* tag = nil;
  NSData* challenge = nil;
  NSString* reason = @"验证资料库访问权限";
  NSData* output = nil;
  const char* error = nullptr;
  napi_async_work work = nullptr;
  napi_deferred deferred = nullptr;
  std::shared_ptr<Authentication> authentication;
};

// Both reads and creation use the same tag. Creating the key is only allowed
// by the explicit enrollment entry point.
SecKeyRef CopyPrivateKey(NSData* tag, OSStatus* status) {
  NSDictionary* query = @{
    (__bridge id)kSecClass: (__bridge id)kSecClassKey,
    (__bridge id)kSecAttrKeyClass: (__bridge id)kSecAttrKeyClassPrivate,
    (__bridge id)kSecAttrKeyType: (__bridge id)kSecAttrKeyTypeECSECPrimeRandom,
    (__bridge id)kSecAttrApplicationTag: tag,
    (__bridge id)kSecUseDataProtectionKeychain: @NO,
    (__bridge id)kSecReturnRef: @YES,
    (__bridge id)kSecMatchLimit: (__bridge id)kSecMatchLimitOne,
  };
  CFTypeRef value = nullptr;
  *status = SecItemCopyMatching((__bridge CFDictionaryRef)query, &value);
  if (*status == errSecSuccess && value && CFGetTypeID(value) == SecKeyGetTypeID()) {
    return static_cast<SecKeyRef>(const_cast<void*>(value));
  }
  if (value) CFRelease(value);
  if (*status == errSecSuccess) *status = errSecParam;
  return nullptr;
}

SecKeyRef CreatePrivateKey(NSData* tag) {
  // The current application alone is trusted by this ACL. The file-based
  // keychain works with the app's existing non-App-Store signing identity.
  SecAccessRef access = nullptr;
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
  const OSStatus accessStatus = SecAccessCreate((__bridge CFStringRef)kKeyLabel, nullptr, &access);
#pragma clang diagnostic pop
  if (accessStatus != errSecSuccess || !access) return nullptr;
  NSDictionary* attributes = @{
    (__bridge id)kSecAttrKeyType: (__bridge id)kSecAttrKeyTypeECSECPrimeRandom,
    (__bridge id)kSecAttrKeySizeInBits: @256,
    (__bridge id)kSecUseDataProtectionKeychain: @NO,
    (__bridge id)kSecPrivateKeyAttrs: @{
      (__bridge id)kSecAttrIsPermanent: @YES,
      (__bridge id)kSecAttrIsSensitive: @YES,
      (__bridge id)kSecAttrIsExtractable: @NO,
      (__bridge id)kSecAttrApplicationTag: tag,
      (__bridge id)kSecAttrLabel: kKeyLabel,
      (__bridge id)kSecAttrAccess: (__bridge id)access,
      (__bridge id)kSecAttrCanSign: @YES,
      (__bridge id)kSecAttrCanDecrypt: @NO,
      (__bridge id)kSecAttrCanDerive: @NO,
      (__bridge id)kSecAttrCanUnwrap: @NO,
    },
  };
  SecKeyRef key = SecKeyCreateRandomKey((__bridge CFDictionaryRef)attributes, nullptr);
  CFRelease(access);
  return key;
}

void ReadOrCreatePublicKey(KeyJob& job) {
  static std::mutex enrollment;
  std::lock_guard<std::mutex> guard(enrollment);
  OSStatus status = errSecSuccess;
  SecKeyRef privateKey = CopyPrivateKey(job.tag, &status);
  if (!privateKey && status == errSecItemNotFound) privateKey = CreatePrivateKey(job.tag);
  if (!privateKey) {
    job.error = "keychain-unavailable";
    return;
  }
  SecKeyRef publicKey = SecKeyCopyPublicKey(privateKey);
  CFRelease(privateKey);
  if (!publicKey) {
    job.error = "keychain-unavailable";
    return;
  }
  NSData* bytes = CFBridgingRelease(SecKeyCopyExternalRepresentation(publicKey, nullptr));
  CFRelease(publicKey);
  if (bytes.length == 65 && static_cast<const uint8_t*>(bytes.bytes)[0] == 4) {
    job.output = bytes;
  } else {
    job.error = "keychain-unavailable";
  }
}

const char* VerifySystemUser(const std::shared_ptr<Authentication>& authentication, NSString* reason) {
  if (authentication->cancelled.load()) return "authentication-cancelled";
  LAContext* context = authentication->context;
  context.touchIDAuthenticationAllowableReuseDuration = 0;
  if (![context canEvaluatePolicy:LAPolicyDeviceOwnerAuthentication error:nil]) {
    return authentication->cancelled.load() ? "authentication-cancelled" : "authentication-unavailable";
  }
  dispatch_semaphore_t completion = dispatch_semaphore_create(0);
  __block BOOL authenticated = NO;
  __block NSError* error = nil;
  [context evaluatePolicy:LAPolicyDeviceOwnerAuthentication
          localizedReason:reason
                    reply:^(BOOL success, NSError* failure) {
    authenticated = success;
    error = failure;
    dispatch_semaphore_signal(completion);
  }];
  if (dispatch_semaphore_wait(completion, dispatch_time(DISPATCH_TIME_NOW, kAuthenticationTimeout))) {
    authentication->Cancel();
    return "authentication-timeout";
  }
  if (authentication->cancelled.load()) return "authentication-cancelled";
  if (authenticated) return nullptr;
  if ([error.domain isEqualToString:LAErrorDomain] &&
      (error.code == LAErrorUserCancel || error.code == LAErrorSystemCancel || error.code == LAErrorAppCancel)) {
    return "authentication-cancelled";
  }
  return "authentication-failed";
}

void SignChallenge(KeyJob& job) {
  OSStatus status = errSecSuccess;
  SecKeyRef privateKey = CopyPrivateKey(job.tag, &status);
  if (!privateKey) {
    job.error = status == errSecItemNotFound ? "device-key-missing" : "keychain-unavailable";
    return;
  }
  job.error = VerifySystemUser(job.authentication, job.reason);
  if (!job.error && !job.authentication->cancelled.load()) {
    job.output = CFBridgingRelease(SecKeyCreateSignature(privateKey, kSecKeyAlgorithmECDSASignatureMessageX962SHA256,
                                                        (__bridge CFDataRef)job.challenge, nullptr));
    if (!job.output) job.error = "keychain-unavailable";
  }
  [job.authentication->context invalidate];
  CFRelease(privateKey);
}

void Execute(napi_env, void* data) {
  @autoreleasepool {
    auto& job = *static_cast<KeyJob*>(data);
    if (job.authentication) SignChallenge(job);
    else ReadOrCreatePublicKey(job);
  }
}

void Complete(napi_env env, napi_status status, void* data) {
  std::unique_ptr<KeyJob> job(static_cast<KeyJob*>(data));
  const char* error = job->error;
  if (!error && job->authentication && job->authentication->cancelled.load()) error = "authentication-cancelled";
  napi_value value;
  if (!error && status == napi_ok && job->output &&
      napi_create_buffer_copy(env, job->output.length, job->output.bytes, nullptr, &value) == napi_ok) {
    napi_resolve_deferred(env, job->deferred, value);
  } else {
    napi_create_string_utf8(env, error ?: "keychain-unavailable", NAPI_AUTO_LENGTH, &value);
    napi_reject_deferred(env, job->deferred, value);
  }
  napi_delete_async_work(env, job->work);
}

bool Schedule(napi_env env, std::unique_ptr<KeyJob>& job, napi_value* promise) {
  napi_value name;
  if (napi_create_string_utf8(env, "OmniFlow library key", NAPI_AUTO_LENGTH, &name) != napi_ok ||
      napi_create_async_work(env, nullptr, name, Execute, Complete, job.get(), &job->work) != napi_ok) return false;
  if (napi_create_promise(env, &job->deferred, promise) != napi_ok) {
    napi_delete_async_work(env, job->work);
    return false;
  }
  if (napi_queue_async_work(env, job->work) != napi_ok) {
    napi_delete_async_work(env, job->work);
    napi_value error;
    napi_create_string_utf8(env, "keychain-unavailable", NAPI_AUTO_LENGTH, &error);
    napi_reject_deferred(env, job->deferred, error);
  } else {
    job.release();
  }
  return true;
}

NSData* TagFromScope(napi_env env, napi_value scope) {
  void* bytes = nullptr;
  size_t length = 0;
  if (napi_get_buffer_info(env, scope, &bytes, &length) != napi_ok || length != kScopeSize) return nil;
  NSMutableData* tag = [[kKeyTagPrefix dataUsingEncoding:NSUTF8StringEncoding] mutableCopy];
  [tag appendBytes:bytes length:length];
  return tag;
}

napi_value InvalidInput(napi_env env) {
  napi_throw_type_error(env, "invalid-input", "Invalid library key request");
  return nullptr;
}

napi_value Unavailable(napi_env env) {
  napi_throw_error(env, "keychain-unavailable", "Could not start library key request");
  return nullptr;
}

napi_value ReadOrCreate(napi_env env, napi_callback_info info) {
  @autoreleasepool {
    size_t count = 1;
    napi_value scope;
    if (napi_get_cb_info(env, info, &count, &scope, nullptr, nullptr) != napi_ok || count != 1) return InvalidInput(env);
    auto job = std::make_unique<KeyJob>();
    job->tag = TagFromScope(env, scope);
    if (!job->tag) return InvalidInput(env);
    napi_value promise;
    return Schedule(env, job, &promise) ? promise : Unavailable(env);
  }
}

using CancellationHandle = std::weak_ptr<Authentication>;

napi_value CancelAuthentication(napi_env env, napi_callback_info info) {
  void* data = nullptr;
  if (napi_get_cb_info(env, info, nullptr, nullptr, nullptr, &data) == napi_ok) {
    if (auto operation = static_cast<CancellationHandle*>(data)->lock()) operation->Cancel();
  }
  napi_value undefined;
  napi_get_undefined(env, &undefined);
  return undefined;
}

void ReleaseHandle(napi_env, void* data, void*) {
  delete static_cast<CancellationHandle*>(data);
}

napi_value Sign(napi_env env, napi_callback_info info) {
  @autoreleasepool {
    size_t count = 3;
    napi_value args[3];
    if (napi_get_cb_info(env, info, &count, args, nullptr, nullptr) != napi_ok || (count != 2 && count != 3)) return InvalidInput(env);
    auto job = std::make_unique<KeyJob>();
    if (count == 3) {
      char reason[513];
      size_t length = 0;
      if (napi_get_value_string_utf8(env, args[2], nullptr, 0, &length) != napi_ok || length == 0 || length >= sizeof(reason) ||
          napi_get_value_string_utf8(env, args[2], reason, sizeof(reason), &length) != napi_ok) return InvalidInput(env);
      job->reason = [[NSString alloc] initWithBytes:reason length:length encoding:NSUTF8StringEncoding];
      if (!job->reason.length) return InvalidInput(env);
    }
    job->tag = TagFromScope(env, args[0]);
    void* bytes = nullptr;
    size_t length = 0;
    if (!job->tag || napi_get_buffer_info(env, args[1], &bytes, &length) != napi_ok || length < 32 || length > kMaxChallengeSize) {
      return InvalidInput(env);
    }
    job->challenge = [NSData dataWithBytes:bytes length:length];
    job->authentication = std::make_shared<Authentication>();
    auto handle = std::make_unique<CancellationHandle>(job->authentication);
    napi_value result, cancel, promise;
    if (napi_create_object(env, &result) != napi_ok ||
        napi_create_function(env, "cancel", NAPI_AUTO_LENGTH, CancelAuthentication, handle.get(), &cancel) != napi_ok ||
        napi_add_finalizer(env, cancel, handle.get(), ReleaseHandle, nullptr, nullptr) != napi_ok) return Unavailable(env);
    handle.release();
    if (napi_set_named_property(env, result, "cancel", cancel) != napi_ok || !Schedule(env, job, &promise) ||
        napi_set_named_property(env, result, "result", promise) != napi_ok) return Unavailable(env);
    return result;
  }
}

}  // namespace

NAPI_MODULE_INIT() {
  napi_property_descriptor properties[] = {
    { "getOrCreatePublicKey", nullptr, ReadOrCreate, nullptr, nullptr, nullptr, napi_default, nullptr },
    { "signChallenge", nullptr, Sign, nullptr, nullptr, nullptr, napi_default, nullptr },
  };
  napi_define_properties(env, exports, 2, properties);
  return exports;
}
