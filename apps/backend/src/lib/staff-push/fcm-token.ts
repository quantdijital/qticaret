/** The longest app registration token taken: FCM's are a couple of hundred characters. */
export const FCM_TOKEN_MAX = 1024

// FCM registration tokens: letters, digits, `-`, `_` and `:` (the instance id's separator)
const FCM_TOKEN = /^[A-Za-z0-9_:-]+$/
const FCM_TOKEN_MIN = 64

/** The phones a store app's token comes from (adr/0094 §9). */
export const FCM_PLATFORMS = ["ios", "android"] as const
export type FcmPlatform = (typeof FCM_PLATFORMS)[number]

/** Whether `value` reads as an FCM registration token: never a URL, never whitespace. */
export function isFcmToken(value: string): boolean {
  return value.length >= FCM_TOKEN_MIN && value.length <= FCM_TOKEN_MAX && FCM_TOKEN.test(value)
}
