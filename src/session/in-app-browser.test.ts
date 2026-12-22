import { describe, expect, it } from "vitest";
import { isInAppBrowser } from "./in-app-browser";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const WEBVIEW =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A.240505.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/125.0.6422.165 Mobile Safari/537.36";

describe("isInAppBrowser", () => {
  it("slipper gjennom de vanlige nettleserne", () => {
    const ordinary = [
      `${IPHONE} Version/18.1 Mobile/15E148 Safari/604.1`,
      `${IPHONE} CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1`,
      `${IPHONE} FxiOS/133.0 Mobile/15E148 Safari/605.1.15`,
      "Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
      "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
      "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36",
      "Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
      "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
      "",
    ];
    for (const userAgent of ordinary) expect(isInAppBrowser(userAgent), userAgent).toBe(false);
  });

  it("kjenner igjen Facebook", () => {
    expect(isInAppBrowser(`${IPHONE} Mobile/21F90 [FBAN/FBIOS;FBAV/470.0.0.31.107;FBDV/iPhone14,5;FBLC/nb_NO]`)).toBe(true);
    expect(isInAppBrowser(`${WEBVIEW} [FB_IAB/FB4A;FBAV/470.0.0.40.84;]`)).toBe(true);
  });

  it("kjenner igjen Messenger", () => {
    expect(isInAppBrowser(`${IPHONE} Mobile/15E148 [FBAN/MessengerForiOS;FBAV/465.0.0.38.107;FBLC/nb_NO]`)).toBe(true);
    expect(isInAppBrowser(`${IPHONE} Mobile/21F90 LightSpeed [FBAN/MessengerLiteForiOS;FBAV/465.0.0.38.107]`)).toBe(true);
    expect(isInAppBrowser(`${WEBVIEW} [FB_IAB/Orca-Android;FBAV/465.0.0.0;]`)).toBe(true);
  });

  it("kjenner igjen Instagram", () => {
    expect(
      isInAppBrowser(`${IPHONE} Mobile/15E148 Instagram 337.0.2.24.101 (iPhone14,5; iOS 18_1; nb_NO; nb; scale=3.00; 1170x2532)`),
    ).toBe(true);
    expect(isInAppBrowser(`${WEBVIEW} Instagram 337.0.0.35.90 Android (34/14; 420dpi; 1080x2400; Google; Pixel 8)`)).toBe(true);
  });

  it("kjenner igjen Snapchat", () => {
    expect(
      isInAppBrowser(`${IPHONE} Version/18.1 Mobile/15E148 Snapchat/12.92.0.46 (like Safari/8618.2.12.10.9, panda)`),
    ).toBe(true);
  });

  it("kjenner igjen TikTok", () => {
    expect(
      isInAppBrowser(
        `${IPHONE} Mobile/15E148 musical_ly_35.3.0 JsSdk/2.0 NetType/WIFI Channel/App Store ByteLocale/nb Region/NO BytedanceWebview/d8a21c6`,
      ),
    ).toBe(true);
    expect(isInAppBrowser(`${WEBVIEW} trill_2023503040 JsSdk/1.0 NetType/WIFI Channel/googleplay AppName/trill`)).toBe(true);
  });

  it("kjenner igjen LinkedIn", () => {
    expect(isInAppBrowser(`${IPHONE} Mobile/15E148 [LinkedInApp]/9.29.8183`)).toBe(true);
  });

  it("kjenner igjen Line", () => {
    expect(isInAppBrowser(`${IPHONE} Mobile/15E148 Safari Line/14.9.0`)).toBe(true);
    expect(isInAppBrowser(`${WEBVIEW} Line/14.9.0/IAB`)).toBe(true);
  });

  it("kjenner igjen en WebView på Android, uansett app", () => {
    expect(isInAppBrowser(WEBVIEW)).toBe(true);
  });

  it("lar seg ikke lure av Linux eller av ord som slutter på line", () => {
    expect(isInAppBrowser("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Outline/1.0 Safari/537.36")).toBe(
      false,
    );
  });
});
