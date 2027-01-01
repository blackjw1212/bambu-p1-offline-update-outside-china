#!/usr/bin/env node
/*
 * 拓竹 P1 系列本機 MQTT 工具（零相依，只用 Node 內建模組）
 *
 * 這是「做法 B」的工具，只有在印表機螢幕上沒有 Update Offline 時才需要用。
 * 優先使用 SD 卡離線升級，那是原廠流程，風險最低。
 *
 * 用法:
 *   node bambu-mqtt.js version                    # 唯讀：查各模組韌體版本
 *   node bambu-mqtt.js status                     # 唯讀：查 upgrade_state
 *   node bambu-mqtt.js history                    # 唯讀：查印表機認得的可用韌體
 *   node bambu-mqtt.js upgrade 01.07.00.00 --confirm   # 寫入：觸發 OTA 升級
 *
 * 環境變數（皆為必填）:
 *   BAMBU_IP    印表機內網 IP
 *   BAMBU_SN    印表機序號（SSDP 的 USN 欄位，或螢幕上的機器資訊）
 *   BAMBU_CODE  螢幕上的 LAN access code
 *
 * 這些值用 tools/ssdp-discover.js 可以查到 IP / SN。
 *
 * 安全性: upgrade 指令一定要加 --confirm 才會送出。
 *         所指向的韌體是官方 CDN 上原廠 GPG 簽名的檔案，印表機會驗簽，
 *         無法藉此刷入自製韌體。
 */

const tls = require('tls');

const IP = process.env.BAMBU_IP || '';
const SN = process.env.BAMBU_SN || '';
const CODE = process.env.BAMBU_CODE || '';

// 裝置路徑 C11 / 平台代號 p003 為整個 P1 系列共用。
// 把網域換成 public-cdn.bblmw.com 即為全球站，內容相同。
const FIRMWARE = {
  '01.07.00.00': { hash: '3b63468a6f', ts: '20241210145014' },
  '01.08.00.00': { hash: '45ea644d25', ts: '20250429165233' },
  '01.08.01.00': { hash: '1aaa9dbd35', ts: '20250519172933' },
  '01.08.02.00': { hash: 'e750866b34', ts: '20250529155803' },
  '01.09.00.00': { hash: 'f84b5fd835', ts: '20250825110848' },
  '01.09.01.00': { hash: '03755a3d8c', ts: '20260114204616' },
  '01.10.00.00': { hash: '1e3106476a', ts: '20260330090748' },
  '01.11.00.00': { hash: '39da8ad376', ts: '20261214061040' },
};
const CDN = process.env.BAMBU_CDN || 'public-cdn.bblmw.cn';
const otaUrl = (v) =>
  `https://${CDN}/upgrade/device/C11/${v}/product/${FIRMWARE[v].hash}` +
  `/ota-p003_v${v}-${FIRMWARE[v].ts}.json.sig`;

// ---------- 最小 MQTT 3.1.1 實作 ----------
const encLen = (n) => { const o = []; do { let b = n % 128; n = Math.floor(n / 128); if (n > 0) b |= 128; o.push(b); } while (n > 0); return Buffer.from(o); };
const encStr = (s) => { const b = Buffer.from(s, 'utf8'); const l = Buffer.alloc(2); l.writeUInt16BE(b.length); return Buffer.concat([l, b]); };
const pkt = (type, flags, payload) => Buffer.concat([Buffer.from([(type << 4) | flags]), encLen(payload.length), payload]);

const connectPacket = (user, pass) => pkt(1, 0, Buffer.concat([
  encStr('MQTT'), Buffer.from([0x04, 0xC2]), Buffer.from([0x00, 0x3C]),
  encStr('bambu-cli-' + Date.now()), encStr(user), encStr(pass),
]));
const subscribePacket = (topic, id) => pkt(8, 2, Buffer.concat([Buffer.from([id >> 8, id & 0xFF]), encStr(topic), Buffer.from([0x00])]));
const publishPacket = (topic, payload) => pkt(3, 0, Buffer.concat([encStr(topic), Buffer.from(payload, 'utf8')]));

function parse(buf) {
  const out = []; let i = 0;
  while (i < buf.length) {
    const type = buf[i] >> 4;
    let mult = 1, len = 0, j = i + 1, b;
    do {
      if (j >= buf.length) return { msgs: out, rest: buf.slice(i) };
      b = buf[j++]; len += (b & 127) * mult; mult *= 128;
    } while (b & 128);
    if (j + len > buf.length) return { msgs: out, rest: buf.slice(i) };
    out.push({ type, body: buf.slice(j, j + len) });
    i = j + len;
  }
  return { msgs: out, rest: Buffer.alloc(0) };
}

// ---------- 主流程 ----------
const [, , action, arg] = process.argv;
const confirmed = process.argv.includes('--confirm');

const missing = [];
if (!IP) missing.push('BAMBU_IP');
if (!SN) missing.push('BAMBU_SN');
if (!CODE) missing.push('BAMBU_CODE');
if (missing.length) {
  console.error('缺少環境變數: ' + missing.join(', '));
  console.error('IP 與 SN 可用 tools/ssdp-discover.js 查詢，access code 在印表機螢幕上。');
  process.exit(2);
}
if (!action) {
  console.error('需要動作: version | status | history | upgrade <版本> --confirm');
  process.exit(2);
}

let request, label;
if (action === 'version') {
  request = { info: { sequence_id: '1', command: 'get_version' } };
  label = 'info.get_version (唯讀)';
} else if (action === 'history') {
  request = { upgrade: { sequence_id: '1', command: 'get_history' } };
  label = 'upgrade.get_history (唯讀)';
} else if (action === 'status') {
  request = { pushing: { sequence_id: '1', command: 'pushall' } };
  label = 'pushing.pushall (唯讀)';
} else if (action === 'upgrade') {
  if (!arg || !FIRMWARE[arg]) {
    console.error('版本需為: ' + Object.keys(FIRMWARE).join(' / '));
    process.exit(2);
  }
  if (!confirmed) {
    console.error('拒絕執行: 這會實際刷寫韌體，過程中斷電可能導致無法開機。');
    console.error('確定要做請加上 --confirm');
    process.exit(3);
  }
  request = { upgrade: { sequence_id: '1', command: 'start', src_id: 1, url: otaUrl(arg), module: 'ota', version: arg } };
  label = 'upgrade.start -> ' + arg;
} else {
  console.error('未知動作: ' + action);
  process.exit(2);
}

console.log(`連線 ${IP}:8883`);
console.log(`指令 ${label}\n`);

const sock = tls.connect({ host: IP, port: 8883, rejectUnauthorized: false }, () => {
  sock.write(connectPacket('bblp', CODE));
});

// active: 送出指令後看過進行中的狀態。印表機可能重送上一次升級留下的 UPGRADE_SUCCESS／UPGRADE_FAIL，
// 沒看過進行中就收到的結果，分不出是不是這次的，一律不採用。
let buf = Buffer.alloc(0), connected = false, sent = false, active = false;
const uncertain = (why) => console.error(`${why}；升級可能仍在進行，請看印表機螢幕確認，不要斷電。`);
const deadline = setTimeout(() => {
  console.log('\n(逾時結束)');
  if (action === 'upgrade') uncertain('沒有等到升級結果');
  sock.destroy();
  process.exit(action === 'upgrade' ? 7 : 0);
}, action === 'upgrade' ? 900000 : 20000);

// CONNECT 宣告 60 秒 keepalive，升級要等 10 分鐘以上，不送 PINGREQ 會被 broker 斷線
const keepalive = setInterval(() => { if (connected) sock.write(pkt(12, 0, Buffer.alloc(0))); }, 30000);

const done = (code) => { clearTimeout(deadline); clearInterval(keepalive); sock.destroy(); process.exit(code); };

sock.on('data', (d) => {
  buf = Buffer.concat([buf, d]);
  const { msgs, rest } = parse(buf);
  buf = rest;

  for (const m of msgs) {
    if (m.type === 2) {                       // CONNACK
      if (m.body[1] !== 0) {
        console.error(`MQTT 連線被拒 (code ${m.body[1]})，access code 可能不正確。`);
        done(4);
      }
      connected = true;
      sock.write(subscribePacket(`device/${SN}/report`, 1));
    } else if (m.type === 9) {                // SUBACK
      if (!sent) {
        sent = true;
        sock.write(publishPacket(`device/${SN}/request`, JSON.stringify(request)));
        console.log('已送出指令，等待回報...\n');
      }
    } else if (m.type === 3) {                // PUBLISH
      const tl = m.body.readUInt16BE(0);
      let j;
      try { j = JSON.parse(m.body.slice(2 + tl).toString('utf8')); } catch { continue; }

      if (j.info && j.info.command === 'get_version') {
        console.log('=== 各模組韌體版本 ===');
        (j.info.module || []).forEach((mm) =>
          console.log(`  ${(mm.name || '').padEnd(8)} hw=${(mm.hw_ver || '-').padEnd(6)} sw=${mm.sw_ver}`));
        done(0);
      }
      if (j.upgrade && j.upgrade.command === 'get_history') {
        console.log('=== 印表機回報的可用韌體 ===');
        console.log(JSON.stringify(j.upgrade, null, 2).slice(0, 4000));
        done(0);
      }
      if (j.upgrade && j.upgrade.command === 'start') {
        console.log(`>> upgrade.start 回應: result=${j.upgrade.result} reason=${j.upgrade.reason || '-'}`);
        if (/^fail/i.test(j.upgrade.result || '')) { uncertain('印表機拒絕了這次的指令'); done(6); }
      }

      const us = j.print && j.print.upgrade_state;
      if (us) {
        console.log(`[升級狀態] status=${us.status} progress=${us.progress}% module=${us.module} ` +
                    `err=${us.err_code} msg=${us.message || '-'} ota_new=${us.ota_new_version_number || '-'}`);
        if (action === 'status') done(0);
        if (us.status === 'UPGRADE_SUCCESS') { if (active) done(0); else uncertain('這可能是上一次的結果，繼續等待'); }
        else if (us.status === 'UPGRADE_FAIL') {
          if (active) { console.error('升級失敗。請先看印表機螢幕確認已停止，再決定是否斷電或重試。'); done(6); }
          uncertain('這可能是上一次的結果，繼續等待');
        } else if (sent && us.status && us.status !== 'IDLE') active = true;
      }
    }
  }
});

sock.on('error', (e) => { console.error('連線錯誤: ' + e.message); if (sent && action === 'upgrade') uncertain('連線中斷'); process.exit(5); });
sock.on('close', () => {
  if (sent && action === 'upgrade') uncertain('連線中斷，沒有等到結果');
  else console.error(connected ? '連線中斷，沒有等到結果。' : '連線已關閉（未完成握手）');
  process.exit(5);
});
