#!/usr/bin/env node
/*
 * 被動監聽區網內拓竹印表機的 SSDP 廣播。
 *
 * 不對印表機送出任何封包，只是聽它自己的廣播，所以完全安全。
 * 可以查到：IP、序號、機型代碼、韌體版本、連線模式、以及最重要的「綁定狀態」。
 *
 * 用法:  node ssdp-discover.js [監聽秒數]
 *
 * 若跑完沒收到任何東西，通常是 Windows 防火牆擋掉 UDP 入站，
 * 或電腦與印表機不在同一個網段／VLAN。
 */

const dgram = require('dgram');

const SECONDS = Number(process.argv[2]) || 35;
const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
const seen = new Map();

const FIELDS = [
  ['USN', '序號'],
  ['DevModel.bambu.com', '機型代碼'],
  ['DevName.bambu.com', '裝置名稱'],
  ['DevVersion.bambu.com', '韌體版本'],
  ['DevConnect.bambu.com', '連線模式'],
  ['DevBind.bambu.com', '綁定狀態'],
  ['DevSignal.bambu.com', 'Wi-Fi 訊號'],
];

sock.on('error', (e) => {
  console.error('socket 錯誤: ' + e.message);
  try { sock.close(); } catch {}
  process.exit(1);
});

sock.on('message', (msg, rinfo) => {
  const text = msg.toString();
  if (!/bambulab-com:device:3dprinter/i.test(text)) return;

  const get = (k) => {
    const m = text.match(new RegExp('^' + k.replace(/\./g, '\\.') + ':\\s*(.+)$', 'im'));
    return m ? m[1].trim() : '';
  };
  const sn = get('USN') || rinfo.address;
  if (seen.has(sn)) return;
  seen.set(sn, true);

  console.log('找到印表機  ' + rinfo.address);
  for (const [key, label] of FIELDS) {
    const v = get(key);
    if (v) console.log('  ' + label.padEnd(10, '　') + ' ' + v);
  }

  const bind = get('DevBind.bambu.com');
  if (bind === 'free') {
    console.log('\n  ** 綁定狀態是 free，代表這台機器沒有綁定任何帳號。');
    console.log('     Bambu Studio 在未登入時抓不到韌體清單，「韌體更新」頁會是空白的。');
    console.log('     這跟你人在哪個國家無關，改用 SD 卡離線升級即可繞過。');
  }
  console.log('');
});

sock.bind(2021, () => {
  try { sock.addMembership('239.255.255.250'); }
  catch (e) { console.error('加入群播群組失敗: ' + e.message); }
  console.log(`監聽 udp/2021 的拓竹 SSDP 廣播，${SECONDS} 秒...\n`);
});

setTimeout(() => {
  if (seen.size === 0) {
    console.log('沒有收到任何廣播。可能原因：');
    console.log('  - Windows 防火牆擋掉 UDP 入站（試著暫時允許 node.exe）');
    console.log('  - 電腦與印表機不在同一網段／VLAN');
    console.log('  - 印表機關機或未連上 Wi-Fi');
  } else {
    console.log(`共找到 ${seen.size} 台。`);
  }
  try { sock.close(); } catch {}
}, SECONDS * 1000);
