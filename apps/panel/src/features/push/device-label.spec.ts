import { i18next } from "@/lib/i18n"
import { describe, expect, it } from "vitest"
import { deviceLabel } from "./device-label"

const IPHONE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"
const IPHONE_CHROME =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1"
const ANDROID_CHROME =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
const ANDROID_SAMSUNG =
  "Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36"
const MAC_CHROME =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
const MAC_SAFARI =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15"
const WINDOWS_EDGE =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0"
const LINUX_FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0"

describe("deviceLabel", () => {
  it.each([
    [IPHONE_SAFARI, "iPhone · Safari"],
    [IPHONE_CHROME, "iPhone · Chrome"],
    [ANDROID_CHROME, "Android · Chrome"],
    [ANDROID_SAMSUNG, "Android · Samsung Internet"],
    [MAC_CHROME, "Mac · Chrome"],
    [MAC_SAFARI, "Mac · Safari"],
    [WINDOWS_EDGE, "Windows · Edge"],
    [LINUX_FIREFOX, "Linux · Firefox"],
  ])("names %s", (agent, label) => {
    expect(deviceLabel(agent)).toBe(label)
  })

  it("knows an iPad in desktop mode by its touch points", () => {
    expect(deviceLabel(MAC_SAFARI, 5)).toBe("iPad · Safari")
  })

  it("says something plain for what it does not know, in the panel's language", () => {
    const t = (key: string) => `<${key}>`
    expect(deviceLabel("curl/8.0", 0, t)).toBe(
      "<settings.notifications.push.unknownDevice.system> · <settings.notifications.push.unknownDevice.browser>"
    )
    for (const lng of ["tr", "en"]) {
      const fixed = i18next.getFixedT(lng)
      expect(deviceLabel("curl/8.0", 0, fixed)).toBe(
        lng === "tr" ? "Cihaz · Tarayıcı" : "Device · Browser"
      )
    }
  })
})
