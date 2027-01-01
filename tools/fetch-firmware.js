#!/usr/bin/env node
/*
 * 從拓竹官方 CDN 下載 P1 系列離線升級包，並驗證下載結果是合法 ZIP。
 *
 * 用法:
 *   node fetch-firmware.js                 # 列出所有可用版本
 *   node fetch-firmware.js 01.09.01.00     # 下載指定版本到目前目錄
 *   node fetch-firmware.js 01.09.01.00 D:\ # 下載到指定目錄（例如直接寫進 SD 卡）
 *
 * 環境變數:
 *   BAMBU_CDN   改用全球站 CDN 請設成 public-cdn.bblmw.com（預設中國站 .cn）
 *
 * 注意: 下載後不要解壓縮、不要改檔名，直接放到 SD 卡根目錄。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const CDN = process.env.BAMBU_CDN || 'public-cdn.bblmw.cn';

// 建置雜湊與時間戳無法自行推算，取自官方下載頁。
// 裝置路徑 C11 / 平台代號 p003 為整個 P1 系列共用。
// hash 為 null 表示官方已發布、但下載連結還沒從官方頁抄進來，不可以自己推。
const FIRMWARE = {
  '01.11.00.00': { hash: null, ts: null, note: '最新，下載連結待補' },
  '01.10.00.00': { hash: '1e3106476a', ts: '20260330090748', note: '' },
  '01.09.01.00': { hash: '03755a3d8c', ts: '20260114204616', note: '跳板固件' },
  '01.09.00.00': { hash: 'f84b5fd835', ts: '20250825110848', note: '' },
  '01.08.02.00': { hash: 'e750866b34', ts: '20250529155803', note: '' },
  '01.08.01.00': { hash: '1aaa9dbd35', ts: '20250519172933', note: '' },
  '01.08.00.00': { hash: '45ea644d25', ts: '20250429165233', note: '' },
  '01.07.00.00': { hash: '3b63468a6f', ts: '20241210145014', note: '' },
};

const version = process.argv[2];
const outDir = process.argv[3] || process.cwd();

if (!version) {
  console.log('可用版本:\n');
  for (const [v, f] of Object.entries(FIRMWARE)) {
    console.log(`  ${v}${f.note ? '   (' + f.note + ')' : ''}`);
  }
  console.log('\n升級路徑規則: 韌體低於 01.09.01.00 時，必須先升到跳板固件 01.09.01.00，才能再升更高版本。');
  console.log('\n用法: node fetch-firmware.js <版本> [輸出目錄]');
  process.exit(0);
}

const fw = FIRMWARE[version];
if (!fw) {
  console.error(`未知版本 "${version}"。可用: ${Object.keys(FIRMWARE).join(', ')}`);
  process.exit(2);
}

if (!fw.hash) {
  console.error(`${version} 的下載連結尚未收錄，請到官方頁下載離線包:`);
  console.error('  https://bambulab.cn/zh-cn/support/firmware-download/p1');
  process.exit(2);
}

const name = `offline-ota-p003_v${version}-${fw.ts}.zip`;
const url = `https://${CDN}/upgrade/device/offline/C11/${version}/${fw.hash}/${name}`;
const dest = path.join(outDir, name);

(async () => {
  console.log(`下載 ${version}`);
  console.log(`  來源 ${url}`);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!res.ok) {
      console.error(`  失敗: HTTP ${res.status}`);
      process.exit(1);
    }
    const buf = Buffer.from(await res.arrayBuffer());

    const magic = buf.slice(0, 4).toString('hex');
    if (magic !== '504b0304') {
      console.error(`  失敗: 檔頭是 ${magic}，不是合法 ZIP（504b0304）。可能被中間設備攔截或改寫。`);
      process.exit(1);
    }

    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(dest, buf);

    console.log(`  大小 ${buf.length.toLocaleString()} bytes`);
    console.log(`  SHA256 ${crypto.createHash('sha256').update(buf).digest('hex')}`);
    console.log(`  檔頭 ${magic} (合法 ZIP)`);
    console.log(`\n已存到 ${dest}`);
    console.log('\n接下來:');
    console.log('  1. 在印表機螢幕上安全退出 SD 卡 (Settings -> SD Card -> Eject)，P1 不支援熱插拔');
    console.log('  2. 把這個 zip 放到 SD 卡根目錄，不要解壓縮、不要改檔名');
    console.log('  3. 卡插回印表機，Settings -> Firmware -> Update Offline -> 選版本');
    console.log('  4. 等 10-20 分鐘，不要斷電');
  } catch (e) {
    console.error('  失敗: ' + e.message);
    process.exit(1);
  }
})();
