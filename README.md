# 大陸版拓竹 P1 系列印表機 — 在中國境外更新韌體

> Updating a **China-domestic (国内版) Bambu Lab P1 printer** from outside mainland China,
> without a `bambulab.cn` account, without cloud binding, and without leaving LAN-only mode.
>
> 繁體中文為主，英文摘要見 [English Summary](#english-summary)。

---

## 這個 repo 解決什麼問題

在中國大陸買的拓竹（Bambu Lab）印表機，帶到台灣／香港／海外之後，常見的狀況是：

- Bambu Studio 的「韌體更新」頁面**一片空白**，什麼版本都抓不到
- 用全球帳號（`bambulab.com`）**無法綁定**大陸版機器，會出現 `IOT Error Region Limited`
- 網路上多數說法是「LAN 模式不能更新韌體」，於是就卡在舊韌體上

**結論先講：這些說法在 P1 系列上並不完全成立。韌體檔案本身完全沒有鎖區，可以從台灣直接下載，並用官方的「離線升級」功能更新，全程不需要任何帳號。**

---

## 關鍵發現

以下每一項都是在一台**大陸版 P1S** 上實測得到的，不是推論。

### 1. 「無法更新」的真正原因通常不是鎖區，是沒有雲端身分

用 SSDP 被動監聽（印表機每隔一段時間會往 `239.255.255.250:1900` 廣播）拿到的實際狀態：

```
NOTIFY * HTTP/1.1
NT: urn:bambulab-com:device:3dprinter:1
USN: 01P00C58200XXXX
DevModel.bambu.com: C12
DevConnect.bambu.com: lan
DevBind.bambu.com: free          <-- 完全未綁定任何帳號
Devseclink.bambu.com: secure
DevVersion.bambu.com: 01.06.30.01
```

`DevBind: free` 代表機器根本沒綁任何帳號。Bambu Studio 在未登入的狀態下拿不到韌體清單，
所以「韌體更新」頁才會是空白的——這跟你人在哪個國家無關。

自己查的方法見 [`tools/ssdp-discover.js`](tools/ssdp-discover.js)。

### 2. 韌體檔案沒有鎖區，中國 CDN 從台灣可直連

實測 HTTP 狀態（台灣一般家用網路，未使用任何代理）：

| 版本 | 中國 CDN 離線包 | 大小 |
|---|---|---|
| `01.10.00.00` | `200 OK` | 4,647,299 bytes |
| `01.09.01.00` | `200 OK` | 4,449,230 bytes |
| `01.07.00.00` | `200 OK` | 3,429,254 bytes |

### 3. 中國版與全球版 P1 韌體是**同一份檔案**

比對 `01.07.00.00` 在兩個站台的下載連結：

```
中國站  https://public-cdn.bblmw.cn/upgrade/device/offline/C11/01.07.00.00/3b63468a6f/offline-ota-p003_v01.07.00.00-20241210145014.zip
全球站  https://public-cdn.bblmw.com/upgrade/device/C11/01.07.00.00/product/3b63468a6f/ota-p003_v01.07.00.00-20241210145014.json.sig
                                                                   ^^^^^^^^^^                              ^^^^^^^^^^^^^^
```

**建置雜湊 `3b63468a6f` 與時間戳 `20241210145014` 完全一致**，差別只在網域（`.cn` / `.com`）
與封裝形式（離線 `.zip` / 線上 `.json.sig`）。

這代表刷「中國站的離線包」到大陸版機器上，用的就是原廠給這台機器的那份韌體。

### 4. 官方文件的 `01.07.00.00` 門檻，在實機上不成立

Bambu 官方 wiki 寫著：

> The P1P/P1S firmware version must be at least `01.07.00.00` to support the offline firmware upgrade function.

但實機上一台 **`01.06.30.01`** 的 P1S，螢幕 `Settings → Firmware` 裡**確實有 `Update Offline` 選項**：

```
Latest version
Printer:  01.06.30.01
AMS1:     00.00.06.40
> Update Offline
```

所以**先別相信文件就放棄，直接去螢幕上看一眼**。這是整件事最關鍵的一步。

### 5. 離線包路徑用 `C11`，不要照 SSDP 回報的 `DevModel` 去組 URL

實測這台 P1S 的 SSDP 回報 `DevModel: C12`，但官方 P1 系列離線包的 CDN 路徑一律是 **`C11`**，
檔名平台代號是 **`p003`**（P1 系列共用）。照 `C12` 去組 URL 會 404。

---

## 做法 A：SD 卡離線升級（推薦，全程官方流程）

**不需要帳號、不需要雲端、不需要退出 LAN-only 模式、沒有變磚以外的額外風險。**

### 先確認

到印表機螢幕 `Settings → Firmware`，看有沒有 **`Update Offline`**。
有 → 往下做。沒有 → 跳到[做法 B](#做法-b-mqtt-觸發線上-ota備援)。

### 升級路徑

官方規則：**韌體低於 `01.09.01.00` 時，必須先離線升級到「跳板固件」`01.09.01.00`，才能再升到更高版本。**

所以要跑兩輪：

```
01.06.30.01  ──►  01.09.01.00 (跳板)  ──►  01.11.00.00 (最新)
```

### 步驟

1. **在螢幕上安全退出 SD 卡**：`Settings → SD Card → Eject → Yes`。
   P1 系列**不支援熱插拔**，直接拔可能損壞卡片。確認後壓一下卡片彈出。

2. 把 SD 卡（**FAT32**）插到電腦，將離線包複製到**卡的根目錄**。
   下載連結見 [`docs/firmware-urls.md`](docs/firmware-urls.md)，或用：

   ```bash
   node tools/fetch-firmware.js 01.09.01.00
   ```

   > **不要解壓縮、不要改檔名。** 官方明確警告改了就會升級失敗。

3. 卡插回印表機。

4. 螢幕：`Settings → Firmware → Update Offline` → 選版本 → 開始。

5. **等 10–20 分鐘，絕對不要斷電。** 完成後自動重開。

6. 確認版本已變成 `01.09.01.00`，然後把卡上的舊 zip 刪掉、換成 `01.11.00.00` 的包，重複一次。
   （選單上只留一個版本，避免選錯。）

7. 升級完官方建議：關機等 5 秒再開，然後跑一次完整校準。

離線包內含**對應版本的 AMS 韌體**，AMS 會一起更新，不需要另外處理。

---

## 做法 B：MQTT 觸發線上 OTA（備援）

只有在螢幕上**沒有** `Update Offline` 時才需要這條路。

原理：印表機的本機 MQTT broker（`8883/TLS`）接受 `upgrade.start` 指令，指向官方 CDN 上
**原廠簽名**的 `.json.sig` 描述檔，印表機會自己去下載安裝。韌體檔本身經過 GPG 簽章，
無法用自製韌體取代，所以這不是破解，只是換一個方式觸發原廠的升級流程。

```bash
export BAMBU_IP=192.168.x.x
export BAMBU_SN=01P00C58200XXXX
export BAMBU_CODE=<螢幕上的 8 位數 LAN access code>

node tools/bambu-mqtt.js version    # 唯讀：查各模組韌體版本
node tools/bambu-mqtt.js status     # 唯讀：查 upgrade_state
node tools/bambu-mqtt.js history    # 唯讀：查印表機認得的可用韌體

node tools/bambu-mqtt.js upgrade 01.07.00.00 --confirm   # 寫入：實際觸發升級
```

腳本零相依（只用 Node 內建模組），`upgrade` 一定要加 `--confirm` 才會送出指令。

### 建議策略

即使走 MQTT，也**不要一次跳到最新版**。建議：

> MQTT 只用一次，推到 `01.07.00.00` → 機器取得離線升級能力 → **之後全部改回做法 A**

這樣把社群方法的暴露面壓到最小，後續每一級都是原廠流程。

### 已知限制（未在本機驗證）

- 有開發者回報拓竹在**較新的 P1 韌體**上收緊了 MQTT 觸發升級這條路，舊韌體成功率較高。
- X1 系列**確定不可行**，升級流程有非 MQTT 的步驟。
- A1 / A1 mini 據回報可行。
- 印表機**必須能連外網**才能從 CDN 下載韌體，完全離線的機器不適用。

來源：[ha-bambulab#566](https://github.com/greghesp/ha-bambulab/issues/566)

---

## 什麼情況下才真的需要 `bambulab.cn` 帳號

只有在你想要**雲端功能本身**時才需要——遠端監控、Bambu Handy App、MakerWorld 一鍵列印。
單純「更新韌體」不需要帳號。

如果你確實要綁定：關閉 LAN-only 模式 → 用中國站的 Bambu Handy 掃機器上的 QR 碼 → 綁定 → OTA。
註冊可能需要中國手機號，且海外 IP 是否會被 region 檢查擋下，本 repo **未驗證**。

---

## 目錄

```
docs/firmware-urls.md     P1 系列全版本下載連結 + URL 推導規則
tools/ssdp-discover.js    被動監聽 SSDP，查機器型號/韌體版本/綁定狀態（零相依）
tools/fetch-firmware.js   下載離線包並驗證是合法 ZIP（零相依）
tools/bambu-mqtt.js       本機 MQTT 工具，唯讀查詢 + 觸發 OTA（零相依）
```

---

## 免責聲明

- 本 repo **不含任何拓竹的韌體檔案**，只提供官方 CDN 的公開連結。
- 所有韌體都是**原廠簽名**的原始檔，沒有修改、沒有破解、沒有繞過簽章驗證。
- 刷韌體有變磚風險。升級過程中斷電、拔卡、斷網都可能讓機器無法開機。
- 跨區更新可能影響保固，請自行評估。
- 本 repo 與 Bambu Lab／拓竹**沒有任何關係**。

---

## English Summary

If you bought a **China-domestic (国内版) Bambu Lab P1 printer** and moved abroad, you have probably hit this:
Bambu Studio's firmware page is blank, and a global `bambulab.com` account cannot bind the printer
(`IOT Error Region Limited`).

**The firmware files themselves are not geo-locked.** Verified from Taiwan, no proxy:

- The China CDN (`public-cdn.bblmw.cn`) serves all P1 offline packages with `HTTP 200`.
- China and global builds are **byte-identical releases** — for `01.07.00.00`, both CDNs use the same
  build hash `3b63468a6f` and timestamp `20241210145014`.
- The real reason updates fail is usually `DevBind: free` — the printer is not bound to *any* account,
  so Studio cannot fetch a firmware list. This is unrelated to your country.

**Recommended path — offline SD card update, no account required:**

1. Check `Settings → Firmware` on the printer for **`Update Offline`**.
   Bambu's wiki claims this needs firmware `>= 01.07.00.00`, but a unit on **`01.06.30.01` had it** — check before giving up.
2. Safely eject the microSD card from the printer menu (P1 series is **not** hot-swappable).
3. Copy the offline `.zip` to the card root. **Do not unzip. Do not rename.**
4. `Settings → Firmware → Update Offline`, pick the version, wait 10–20 min, do not cut power.
5. Firmware below `01.09.01.00` must go through the **stepping-stone build `01.09.01.00`** first.

Note: offline package URLs use device path **`C11`** and platform code **`p003`** for the whole P1 series,
even though a P1S reports `DevModel: C12` over SSDP.

If `Update Offline` is absent, see [做法 B](#做法-b-mqtt-觸發線上-ota備援) for the MQTT approach.

---

## 參考來源

- [P1 firmware update from SD card — Bambu Lab Wiki](https://wiki.bambulab.com/en/p1/manual/P1-firmware-update-from-SD-card)
- [拓竹固件下载 · P1 系列（中國站）](https://bambulab.cn/zh-cn/support/firmware-download/p1)
- [Bambu Lab Region Lock (China) — 官方論壇](https://forum.bambulab.com/t/bambu-lab-region-lock-china/6602)
- [Doridian/OpenBambuAPI — MQTT 協定文件](https://github.com/Doridian/OpenBambuAPI/blob/main/mqtt.md)
- [Support triggering firmware upgrade through MQTT — ha-bambulab#566](https://github.com/greghesp/ha-bambulab/issues/566)
- [How to update Bambu Lab firmware in LAN-only mode — SimplyPrint](https://help.simplyprint.io/en/article/how-to-update-bambu-lab-firmware-in-lan-only-mode-jsw77c/)
