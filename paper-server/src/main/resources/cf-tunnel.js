"use strict";
// Pure-network Cloudflare quick tunnel (no cloudflared / .so binary).
// Usage: node cf-tunnel.js <originPort> <urlFile>
// Forwards https://<random>.trycloudflare.com -> http://127.0.0.1:<originPort>
// Writes the public URL to <urlFile> once registered; logs to stdout.
var net = require("net");
var http = require("http");
var https = require("https");
var cryptoMod = require("crypto");
var fs = require("fs");
function pxLog() { console.log(new Date().toISOString(), Array.prototype.join.call(arguments, " ")); }
function pxPoolAlloc(n) { return Buffer.alloc(n); }
function pxPoolCopy(list, len) { return Buffer.concat(list, len); }
function pxPoolRelease() {}
function pxLowWater(sock) { return sock; }
var pxOriginAgent = new http.Agent({ keepAlive: true, maxSockets: 64 });

// 零依赖零子进程：手写 HPACK + capnp-RPC，扮演 HTTP/2 服务端与 CF 边缘注册，
// 请求回源 127.0.0.1:muxPort；断线自动重连（优先复用凭据保域名，注册被拒才重新申请）。
var pxQuickTunnel = (function () {
  var tls = require("tls"), dns = require("dns");
  var DEBUG = !!process.env.QT_DEBUG;
  function log() { pxLog((qt.kind === "fixed" ? "固定隧道 " : "临时隧道 ") + Array.prototype.join.call(arguments, " ")); }
  function dbg() { if (DEBUG) log.apply(null, arguments); }
/* ============================ 模块一：HPACK ============================ */
const { Decoder, encodeHeaders } = (() => {
// hpack.js —— 最小 HPACK 实现（解码 + 够用的编码），表数据来自 RFC 7541 附录 A/B
"use strict";

const STATIC = [null,
  [":authority", ""], // 1
  [":method", "GET"], // 2
  [":method", "POST"], // 3
  [":path", "/"], // 4
  [":path", "/index.html"], // 5
  [":scheme", "http"], // 6
  [":scheme", "https"], // 7
  [":status", "200"], // 8
  [":status", "204"], // 9
  [":status", "206"], // 10
  [":status", "304"], // 11
  [":status", "400"], // 12
  [":status", "404"], // 13
  [":status", "500"], // 14
  ["accept-charset", ""], // 15
  ["accept-encoding", "gzip, deflate"], // 16
  ["accept-language", ""], // 17
  ["accept-ranges", ""], // 18
  ["accept", ""], // 19
  ["access-control-allow-origin", ""], // 20
  ["age", ""], // 21
  ["allow", ""], // 22
  ["authorization", ""], // 23
  ["cache-control", ""], // 24
  ["content-disposition", ""], // 25
  ["content-encoding", ""], // 26
  ["content-language", ""], // 27
  ["content-length", ""], // 28
  ["content-location", ""], // 29
  ["content-range", ""], // 30
  ["content-type", ""], // 31
  ["cookie", ""], // 32
  ["date", ""], // 33
  ["etag", ""], // 34
  ["expect", ""], // 35
  ["expires", ""], // 36
  ["from", ""], // 37
  ["host", ""], // 38
  ["if-match", ""], // 39
  ["if-modified-since", ""], // 40
  ["if-none-match", ""], // 41
  ["if-range", ""], // 42
  ["if-unmodified-since", ""], // 43
  ["last-modified", ""], // 44
  ["link", ""], // 45
  ["location", ""], // 46
  ["max-forwards", ""], // 47
  ["proxy-authenticate", ""], // 48
  ["proxy-authorization", ""], // 49
  ["range", ""], // 50
  ["referer", ""], // 51
  ["refresh", ""], // 52
  ["retry-after", ""], // 53
  ["server", ""], // 54
  ["set-cookie", ""], // 55
  ["strict-transport-security", ""], // 56
  ["transfer-encoding", ""], // 57
  ["user-agent", ""], // 58
  ["vary", ""], // 59
  ["via", ""], // 60
  ["www-authenticate", ""], // 61
];

// Huffman 表（RFC 7541 附录 B，257 项）
const HCODE = [8184,8388568,268435426,268435427,268435428,268435429,268435430,268435431,268435432,16777194,1073741820,268435433,268435434,1073741821,268435435,268435436,268435437,268435438,268435439,268435440,268435441,268435442,1073741822,268435443,268435444,268435445,268435446,268435447,268435448,268435449,268435450,268435451,20,1016,1017,4090,8185,21,248,2042,1018,1019,249,2043,250,22,23,24,0,1,2,25,26,27,28,29,30,31,92,251,32764,32,4091,1020,8186,33,93,94,95,96,97,98,99,100,101,102,103,104,105,106,107,108,109,110,111,112,113,114,252,115,253,8187,524272,8188,16380,34,32765,3,35,4,36,5,37,38,39,6,116,117,40,41,42,7,43,118,44,8,9,45,119,120,121,122,123,32766,2044,16381,8189,268435452,1048550,4194258,1048551,1048552,4194259,4194260,4194261,8388569,4194262,8388570,8388571,8388572,8388573,8388574,16777195,8388575,16777196,16777197,4194263,8388576,16777198,8388577,8388578,8388579,8388580,2097116,4194264,8388581,4194265,8388582,8388583,16777199,4194266,2097117,1048553,4194267,4194268,8388584,8388585,2097118,8388586,4194269,4194270,16777200,2097119,4194271,8388587,8388588,2097120,2097121,4194272,2097122,8388589,4194273,8388590,8388591,1048554,4194274,4194275,4194276,8388592,4194277,4194278,8388593,67108832,67108833,1048555,524273,4194279,8388594,4194280,33554412,67108834,67108835,67108836,134217694,134217695,67108837,16777201,33554413,524274,2097123,67108838,134217696,134217697,67108839,134217698,16777202,2097124,2097125,67108840,67108841,268435453,134217699,134217700,134217701,1048556,16777203,1048557,2097126,4194281,2097127,2097128,8388595,4194282,4194283,33554414,33554415,16777204,16777205,67108842,8388596,67108843,134217702,67108844,67108845,134217703,134217704,134217705,134217706,134217707,268435454,134217708,134217709,134217710,134217711,134217712,67108846,1073741823];
const HLEN  = [13,23,28,28,28,28,28,28,28,24,30,28,28,30,28,28,28,28,28,28,28,28,30,28,28,28,28,28,28,28,28,28,6,10,10,12,13,6,8,11,10,10,8,11,8,6,6,6,5,5,5,6,6,6,6,6,6,6,7,8,15,6,12,10,13,6,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,8,7,8,13,19,13,14,6,15,5,6,5,6,5,6,6,6,5,7,7,6,6,6,5,6,7,6,5,5,6,7,7,7,7,7,15,11,14,13,28,20,22,20,20,22,22,22,23,22,23,23,23,23,23,24,23,24,24,22,23,24,23,23,23,23,21,22,23,22,23,23,24,22,21,20,22,22,23,23,21,23,22,22,24,21,22,23,23,21,21,22,21,23,22,23,23,20,22,22,22,23,22,22,23,26,26,20,19,22,23,22,25,26,26,26,27,27,26,24,25,19,21,26,27,27,26,27,24,21,21,26,26,28,27,27,27,20,24,20,21,22,21,21,23,22,22,25,25,24,24,26,23,26,27,26,26,27,27,27,27,27,28,27,27,27,27,27,26,30];
const HUF = new Map();          // "len:code" -> symbol
for (let s = 0; s < 257; s++) HUF.set(HLEN[s] + ':' + HCODE[s], s);

function huffDecode(buf) {
  let out = [], code = 0, len = 0;
  for (let i = 0; i < buf.length; i++) {
    for (let b = 7; b >= 0; b--) {
      code = (code << 1) | ((buf[i] >> b) & 1);
      len++;
      const sym = HUF.get(len + ':' + code);
      if (sym !== undefined) {
        if (sym === 256) { code = 0; len = 0; continue; }   // EOS，忽略
        out.push(sym); code = 0; len = 0;
      } else if (len > 30) {
        throw new Error('Huffman 解码失败（无匹配码）');
      }
    }
  }
  return Buffer.from(out);
}

// 读整数（前缀 N 位）
function readInt(buf, pos, prefixBits) {
  const mask = (1 << prefixBits) - 1;
  let val = buf[pos] & mask, shift = 0;
  pos++;
  if (val === mask) {
    let b;
    do {
      if (pos >= buf.length) throw new Error('整数越界');
      b = buf[pos++];
      val += (b & 0x7f) << shift;
      shift += 7;
    } while (b & 0x80);
  }
  return { val, pos };
}
// 读字符串（可能 Huffman）
function readStr(buf, pos) {
  const huff = (buf[pos] & 0x80) !== 0;
  const r = readInt(buf, pos, 7);
  let p = r.pos;
  const raw = buf.slice(p, p + r.val);
  if (raw.length !== r.val) throw new Error('字符串越界');
  p += r.val;
  return { value: huff ? huffDecode(raw) : raw, pos: p };
}

class Decoder {
  constructor(maxSize = 4096) { this.dyn = []; this.maxSize = maxSize; this.size = 0; }
  _add(name, value) {
    const sz = name.length + value.length + 32;
    this.dyn.unshift([name, value]);
    this.size += sz;
    while (this.size > this.maxSize && this.dyn.length) {
      const [n, v] = this.dyn.pop();
      this.size -= n.length + v.length + 32;
    }
  }
  _get(i) {
    if (i === 0) throw new Error('index 0 非法');
    if (i <= 61) { const e = STATIC[i]; return [Buffer.from(e[0]), Buffer.from(e[1])]; }
    const e = this.dyn[i - 62];
    if (!e) throw new Error('动态表越界 index=' + i);
    return e;
  }
  decode(buf) {
    const headers = [];
    let pos = 0;
    while (pos < buf.length) {
      const b = buf[pos];
      if (b & 0x80) {                                  // 1xxxxxxx 索引
        const r = readInt(buf, pos, 7); pos = r.pos;
        const [n, v] = this._get(r.val);
        headers.push([n.toString(), v.toString()]);
      } else if ((b & 0xc0) === 0x40) {                // 01xxxxxx 字面量 + 加入动态表
        const r = readInt(buf, pos, 6); pos = r.pos;
        let name;
        if (r.val) name = this._get(r.val)[0]; else { const s = readStr(buf, pos); name = s.value; pos = s.pos; }
        const s2 = readStr(buf, pos); pos = s2.pos;
        this._add(name, s2.value);
        headers.push([name.toString(), s2.value.toString()]);
      } else if ((b & 0xe0) === 0x20) {                // 001xxxxx 动态表大小更新
        const r = readInt(buf, pos, 5); pos = r.pos;
        this.maxSize = r.val; this.size = this.dyn.reduce((a, [n, v]) => a + n.length + v.length + 32, 0);
      } else {                                         // 0000/0001xxxx 字面量，不索引
        const r = readInt(buf, pos, 4); pos = r.pos;
        let name;
        if (r.val) name = this._get(r.val)[0]; else { const s = readStr(buf, pos); name = s.value; pos = s.pos; }
        const s2 = readStr(buf, pos); pos = s2.pos;
        headers.push([name.toString(), s2.value.toString()]);
      }
    }
    return headers;
  }
}

// ---------- 编码（够用：状态行 + 少量响应头，不用 Huffman） ----------
function encInt(val, prefixBits, firstByteMask) {
  const mask = (1 << prefixBits) - 1;
  if (val < mask) return Buffer.from([firstByteMask | val]);
  const out = [firstByteMask | mask];
  val -= mask;
  while (val >= 0x80) { out.push((val & 0x7f) | 0x80); val >>= 7; }
  out.push(val);
  return Buffer.from(out);
}
function encStr(s) {
  const b = Buffer.from(String(s), 'utf8');
  return Buffer.concat([encInt(b.length, 7, 0x00), b]);
}
const STATIC_INDEX = new Map();   // "name\0value" / "name" -> index
for (let i = 1; i <= 61; i++) {
  const [n, v] = STATIC[i];
  if (!STATIC_INDEX.has(n)) STATIC_INDEX.set(n, i);
  if (v) STATIC_INDEX.set(n + '\0' + v, i);
}
function encHeader(name, value) {
  const lname = String(name).toLowerCase();
  const exact = STATIC_INDEX.get(lname + '\0' + value);
  if (exact) return encInt(exact, 7, 0x80);                       // 索引
  const nameIdx = STATIC_INDEX.get(lname);
  if (nameIdx) return Buffer.concat([encInt(nameIdx, 4, 0x00), encStr(value)]);  // 字面量不索引
  return Buffer.concat([encInt(0, 4, 0x00), encStr(lname), encStr(value)]);
}
function encodeHeaders(headers) {                                  // [[name,value], ...]
  return Buffer.concat(headers.map(([n, v]) => encHeader(n, v)));
}
  return { Decoder, encodeHeaders, huffDecode, STATIC };
})();

/* ============================ 模块二：capnp ============================ */
const { buildRegisterConnection, buildBootstrap, buildFinish, parseMessage } = (() => {
// capnp.js —— 极简 capnp 编码/解码（够用就行，只实现隧道注册需要的部分）
// 字段偏移取自 capnp-rpc 0.20.3 生成代码（rpc_capnp.rs），非猜测：
//   Message{disc:u16@0; ptr0=body}  disc: Unimplemented0 Abort1 Call2 Return3 Finish4 Bootstrap8
//   Bootstrap{questionId:u32@0}
//   Call{questionId:u32@0; ptr0=target; interfaceId:u64@1; methodId:u16@2; ptr1=params}
//   MessageTarget{disc:u16@2; importedCap:u32@0}
//   Payload{ptr0=content; ptr1=capTable}
//   Return{answerId:u32@0; ptr0=results/exception; disc:u16@3}
//   Exception{ptr0=reason Text; type:u16@1}
'use strict';

class Builder {
  constructor() { this.w = []; }
  alloc(words) { const at = this.w.length; for (let i = 0; i < words; i++) this.w.push(Buffer.alloc(8)); return at; }
  w64(at, v) { this.w[at].writeBigUInt64LE(BigInt.asUintN(64, v), 0); }
  u32(at, v) { this.w[at].writeUInt32LE(v >>> 0, 0); }
  u16(at, v) { this.w[at].writeUInt16LE(v & 0xffff, 0); }
  u8(at, byteOff, v) { this.w[at][byteOff] = v & 0xff; }
  bit(at, bitIdx, on) {
    const word = BigInt.asUintN(64, this.w[at].readBigUInt64LE(0));
    const v = on ? (word | (1n << BigInt(bitIdx))) : (word & ~(1n << BigInt(bitIdx)));
    this.w[at].writeBigUInt64LE(BigInt.asUintN(64, v), 0);
  }
  // 结构体指针
  structPtr(at, target, dataWords, ptrWords) {
    const off = target - (at + 1);
    this.w64(at, (BigInt(off & 0x3fffffff) << 2n) | (BigInt(dataWords) << 32n) | (BigInt(ptrWords) << 48n));
  }
  // 列表/文本指针（elemSize: 2=byte 6=指针 7=复合）
  listPtr(at, target, elemSize, count) {
    const off = target - (at + 1);
    this.w64(at, 1n | (BigInt(off & 0x3fffffff) << 2n) | (BigInt(elemSize) << 32n) | (BigInt(count) << 35n));
  }
  bytes(at, buf) { // 从字 at 起按字节写入
    for (let i = 0; i < buf.length; i++) this.w[at + (i >> 3)][i & 7] = buf[i];
  }
  text(at, s) { const b = Buffer.concat([Buffer.from(s, 'utf8'), Buffer.from([0])]); const words = Math.ceil(b.length / 8); const t = this.alloc(words); this.listPtr(at, t, 2, b.length); this.bytes(t, b); return t; }
  data(at, b) { const words = Math.ceil(Math.max(b.length, 1) / 8); const t = this.alloc(words); this.listPtr(at, t, 2, b.length); this.bytes(t, b); return t; }
  finish() {
    const payload = Buffer.concat(this.w);
    const head = Buffer.alloc(8);
    head.writeUInt32LE(0, 0);                       // 段数-1 = 0（单段）
    head.writeUInt32LE(this.w.length, 4);           // 段长（字数）
    return Buffer.concat([head, payload]);
  }
}

class Reader {
  constructor(buf) {
    const segCount = buf.readUInt32LE(0) + 1;
    const sizes = [];
    for (let i = 0; i < segCount; i++) sizes.push(buf.readUInt32LE(4 + i * 4));
    let off = 4 + segCount * 4;
    off = Math.ceil(off / 8) * 8;
    this.seg = buf.slice(off, off + sizes[0] * 8);
  }
  word(at) { return this.seg.slice(at * 8, at * 8 + 8); }
  ok(at) { return at >= 0 && (at + 1) * 8 <= this.seg.length; }
  ptrWord(at) {
    if (at < 0 || (at + 1) * 8 > this.seg.length) return 0n;   // 越界当 null
    return this.word(at).readBigUInt64LE(0);
  }
  structPtr(at) {
    const v = this.ptrWord(at);
    if (v === 0n || (v & 3n) !== 0n) return null;              // 0=struct 1=list 2=far 3=cap
    let off = Number((v >> 2n) & 0x3fffffffn);
    if (off >= 0x20000000) off -= 0x40000000;
    return { target: at + 1 + off, dataWords: Number((v >> 32n) & 0xffffn), ptrWords: Number((v >> 48n) & 0xffffn) };
  }
  listPtr(at) {
    const v = this.ptrWord(at);
    if (v === 0n || (v & 3n) !== 1n) return null;
    let off = Number((v >> 2n) & 0x3fffffffn);
    if (off >= 0x20000000) off -= 0x40000000;
    return { target: at + 1 + off, elemSize: Number((v >> 32n) & 7n), count: Number((v >> 35n) & 0x1fffffffn) };
  }
  u16(at) { return this.ok(at) ? this.word(at).readUInt16LE(0) : 0; }
  u16off(at, byteOff) { return this.ok(at) ? this.word(at).readUInt16LE(byteOff) : 0; }
  u32(at) { return this.ok(at) ? this.word(at).readUInt32LE(0) : 0; }
  bytes(at, len) { const b = Buffer.alloc(len); for (let i = 0; i < len; i++) { b[i] = this.ok(at + (i >> 3)) ? this.word(at + (i >> 3))[i & 7] : 0; } return b; }
  text(at) { const l = this.listPtr(at); if (!l || l.count < 1) return ''; return this.bytes(l.target, l.count - 1).toString('utf8'); }
  data(at) { const l = this.listPtr(at); if (!l) return Buffer.alloc(0); return this.bytes(l.target, l.count); }
}

// ---------- 组 registerConnection 调用 ----------
const TUNNELRPC_ID = 0xf71695ec7fe85497n;   // interface RegistrationServer
const METHOD_REGISTER_CONNECTION = 0;        // registerConnection @0

function buildRegisterConnection({ accountTag, tunnelSecret, tunnelId, clientId, arch, version, connIndex = 0, questionId = 2 }) {
  const b = new Builder();
  const root = b.alloc(1);                 // w0: 根指针
  const msg = b.alloc(2);                  // Message: dw1(判别式) pw1(ptr0)
  b.structPtr(root, msg, 1, 1);
  b.u16(msg, 2);                           // disc = 2 → Call
  const call = b.alloc(5);                 // Call: dw3 pw2
  b.structPtr(msg + 1, call, 3, 2);
  b.u32(call + 0, questionId);             // questionId
  b.w64(call + 1, TUNNELRPC_ID);           // interfaceId
  b.u16(call + 2, METHOD_REGISTER_CONNECTION); // methodId
  const target = b.alloc(1);               // MessageTarget: dw1 pw0
  b.structPtr(call + 3, target, 1, 0);
  b.u32(target, 0);                        // importedCap = 0（第一个导入的 cap = bootstrap）
  b.u16(target, 0);                        // 判别式 0 = importedCap（写在 byte0..2，与 u32 重叠，均为 0）
  const payload = b.alloc(2);              // Payload: dw0 pw2
  b.structPtr(call + 4, payload, 0, 2);

  // registerConnection$params: dw1(connIndex:u8@0) pw3(auth, tunnelId, options)
  const params = b.alloc(4);
  b.structPtr(payload + 0, params, 1, 3);
  b.u8(params, 0, connIndex);

  const auth = b.alloc(2);                 // TunnelAuth: dw0 pw2
  b.structPtr(params + 1, auth, 0, 2);
  b.text(auth + 0, accountTag);            // accountTag:Text
  b.data(auth + 1, tunnelSecret);          // tunnelSecret:Data

  b.data(params + 2, Buffer.from(tunnelId, 'utf8')); // tunnelId:Data

  const opts = b.alloc(3);                 // ConnectionOptions: dw1 pw2
  b.structPtr(params + 3, opts, 1, 2);
  b.bit(opts, 0, true);                    // replaceExisting = true
  const client = b.alloc(4);               // ClientInfo: dw0 pw4
  b.structPtr(opts + 1, client, 0, 4);
  b.data(client + 0, clientId);            // clientId:Data
  /* features 留空（null 视为空列表） */
  b.text(client + 2, version);             // version:Text
  b.text(client + 3, arch);                // arch:Text
  b.data(opts + 2, Buffer.from([127, 0, 0, 1])); // originLocalIp
  return b.finish();
}

// ---------- 解析 Return ----------
// 关键：capnp 结构体的指针槽从「结构体起点 + dataWords」开始
function parseMessage(buf) {
  const r = new Reader(buf);
  const root = r.structPtr(0);
  if (!root) return { kind: 'null' };
  const disc = r.u16(root.target);
  const out = { disc, kind: ['unimplemented', 'abort', 'call', 'return', 'finish', 'resolve', 'release', 'obsoleteSave', 'bootstrap'][disc] || ('#' + disc) };
  const body = r.structPtr(root.target + root.dataWords);   // Message.ptr0
  if (!body) return out;

  if (disc === 1) {                       // abort → Exception
    out.reason = r.text(body.target + body.dataWords);
    return out;
  }
  if (disc === 3) {                       // return
    out.answerId = r.u32(body.target);
    out.which = ['results', 'exception', 'canceled', 'resultsSentElsewhere', 'takeFromOtherQuestion', 'acceptFromThirdParty'][r.u16off(body.target, 6)];
    const p0 = body.target + body.dataWords;
    if (out.which === 'results') {
      const payload = r.structPtr(p0);                    // Return.ptr0 → Payload
      if (payload) {
        const results = r.structPtr(payload.target + payload.dataWords);  // Payload.ptr0 → results 结构体
        if (results) {
          const cr = r.structPtr(results.target + results.dataWords);     // results.ptr0 → ConnectionResponse
          if (cr) {
            const which = r.u16(cr.target);               // 0=error 1=connectionDetails
            out.connectionResponse = which === 0 ? 'error' : 'connectionDetails';
            const inner = r.structPtr(cr.target + cr.dataWords);
            if (inner) {
              if (which === 1) {                          // ConnectionDetails{uuid:Data@0; locationName:Text@1}
                out.uuid = r.data(inner.target + inner.dataWords + 0).toString('hex');
                out.location = r.text(inner.target + inner.dataWords + 1);
              } else {
                out.error = r.text(inner.target + inner.dataWords + 0);
              }
            }
          }
        }
      }
    } else if (out.which === 'exception') {
      const ex = r.structPtr(p0);                          // Return.ptr0 → Exception
      if (ex) out.reason = r.text(ex.target + ex.dataWords);
      if (!out.reason) {
        const runs = buf.toString('latin1').match(/[\x20-\x7e]{8,}/g) || [];
        out.reason = runs.join(' | ');
      }
    }
    return out;
  }
  return out;
}

// ---------- 组 Bootstrap（拿到边缘的 bootstrap 能力，才能用 importedCap 0） ----------
function buildBootstrap(questionId) {
  const b = new Builder();
  const root = b.alloc(1);
  const msg = b.alloc(2);
  b.structPtr(root, msg, 1, 1);
  b.u16(msg, 8);                 // disc = 8 → Bootstrap
  const boot = b.alloc(2);       // Bootstrap{questionId:u32@0; deprecatedObjectId:AnyPointer@1}
  b.structPtr(msg + 1, boot, 1, 1);
  b.u32(boot, questionId);
  return b.finish();
}

// ---------- 组 Finish（释放 question） ----------
function buildFinish(questionId) {
  const b = new Builder();
  const root = b.alloc(1);
  const msg = b.alloc(2);
  b.structPtr(root, msg, 1, 1);
  b.u16(msg, 4);                 // disc = 4 → Finish
  const fin = b.alloc(1);        // Finish{dw1 pw0}
  b.structPtr(msg + 1, fin, 1, 0);
  b.u32(fin, questionId);
  b.bit(fin, 1, true);           // releaseResultCaps = true
  return b.finish();
}
  return { Builder, Reader, buildRegisterConnection, parseMessage, buildFinish, buildBootstrap };
})();

  // ---- 隧道主程序：申请 -> 边缘发现 -> TLS(SNI h2.cftunnel.com) -> 扮演 HTTP/2 服务端
  //      -> 控制流 capnp-RPC(Bootstrap + registerConnection) -> 请求回源 127.0.0.1:muxPort ----
  var PREFACE = "PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n";
  var T = { DATA: 0, HEADERS: 1, PRIORITY: 2, RST: 3, SETTINGS: 4, PUSH: 5, PING: 6, GOAWAY: 7, WINDOW: 8, CONT: 9 };
  var HOP = {};
  ["connection", "upgrade", "keep-alive", "proxy-connection", "transfer-encoding", "te", "trailer", "host"]
    .forEach(function (k) { HOP[k] = true; });

  var qt = {
    wantOn: false, kind: "quick", fixedToken: "", fixedHost: "",
    port: 0, creds: null, sock: null, h2: null, registered: false,
    backoff: 3000, reconnectTimer: null, pingTimer: null, attemptSeq: 0, edgeIdx: 0,
    startCb: null, onHost: null, onDown: null,
  };

  function fixedCreds() {
    // token = base64(JSON {"a":account_tag,"s":secret,"t":tunnel_id})
    var j;
    try { j = JSON.parse(Buffer.from(String(qt.fixedToken || "").trim(), "base64").toString("utf8")); }
    catch (e) { throw new Error("固定隧道 token 解析失败：应为 CF 后台给的隧道 token"); }
    if (!j.a || !j.s || !j.t) throw new Error("固定隧道 token 缺字段，请检查 token 是否完整");
    return { id: j.t, account_tag: j.a, secret: j.s, hostname: qt.fixedHost };
  }
  function provision(cb) {
    var req;
    try {
      req = https.request({
        host: "api.trycloudflare.com", path: "/tunnel", method: "POST", timeout: 15000,
        headers: { "content-type": "application/json", "user-agent": "cloudflared/2024.12.0", "content-length": 2 },
      }, function (res) {
        var b = "";
        res.on("data", function (d) { b += d; });
        res.on("end", function () {
          if (res.statusCode === 429 || /error code: 1015/i.test(b))
            return cb(new Error("申请被限流（HTTP " + res.statusCode + "）：短时间建了太多临时隧道，等 1~2 分钟再试"));
          try {
            var j = JSON.parse(b);
            if (j.result && j.result.hostname) cb(null, j.result);
            else cb(new Error("申请失败: " + b.slice(0, 200)));
          } catch (e) { cb(new Error("申请失败（HTTP " + res.statusCode + "）: " + b.slice(0, 120).replace(/\s+/g, " "))); }
        });
      });
    } catch (e) { return cb(e); }
    req.on("timeout", function () { req.destroy(new Error("申请隧道超时")); });
    req.on("error", cb);
    req.end("{}");
  }

  function findEdges(cb) {
    dns.resolveSrv("_v2-origintunneld._tcp.argotunnel.com", function (err, recs) {
      if (!err && recs && recs.length) {
        var rec = recs.sort(function (a, b) { return a.priority - b.priority; })[0];
        return dns.resolve4(rec.name, function (e2, ips) {
          if (!e2 && ips && ips.length) return cb(null, { name: rec.name, port: rec.port, ips: ips });
          fallback();
        });
      }
      fallback();
    });
    function fallback() {
      var names = ["region1.v2.argotunnel.com", "region2.v2.argotunnel.com"], i = 0;
      (function next() {
        if (i >= names.length) return cb(new Error("边缘发现失败（SRV/A 记录都拿不到）"));
        dns.resolve4(names[i], function (e, ips) {
          if (!e && ips && ips.length) return cb(null, { name: names[i], port: 7844, ips: ips });
          i++; next();
        });
      })();
    }
  }

  function uuidToBytes(uuid) {
    var hex = String(uuid).replace(/-/g, "");
    if (hex.length !== 32) throw new Error("UUID 格式不对: " + uuid);
    return Buffer.from(hex, "hex");
  }

  function frame(type, flags, sid, payload) {
    payload = payload || Buffer.alloc(0);
    var h = pxPoolAlloc(9);
    h.writeUIntBE(payload.length, 0, 3); h[3] = type; h[4] = flags;
    h.writeUInt32BE(sid & 0x7fffffff, 5);
    var out = pxPoolCopy([h, payload], 9 + payload.length);
    pxPoolRelease(h); pxPoolRelease(payload);
    return out;
  }
  function u32buf(n) { var b = pxPoolAlloc(4); b.writeUInt32BE(n >>> 0); return b; }

  function H2(socket) {
    this.sock = socket; this.buf = Buffer.alloc(0); this.preface = false;
    this.decoder = new Decoder();
    this.win = 65535;                 // 连接级发送窗口
    this.initWin = 65535;             // 对端 SETTINGS 初始流窗口
    this.streams = new Map();
    this.maxFrame = 16384;
    this.onRequest = null; this.onClose = null;
    var self = this;
    socket.on("data", function (d) {
      try { self._feed(d); } catch (e) { dbg("h2 解析错误:", e.message); try { socket.destroy(); } catch (e2) {} }
    });
    socket.on("error", function (e) { dbg("socket 错误:", e.message); });
    socket.on("drain", function () { self.streams.forEach(function (st, s2) { self._flush(s2); }); });
    socket.on("close", function () {
      self.buf = Buffer.alloc(0);
      self.streams.forEach(function (st) { st.queue = []; st.queueBytes = 0; st.onData = null; st.onReset = null; st.headBuf = null; });
      self.streams.clear();
      if (self.onClose) self.onClose();
    });
  }
  H2.prototype._write = function (buf) {
    // 池缓冲写完回调归还；socket 已坏直接归还，绝不复用未写完的块
    try {
      if (!this.sock.destroyed && this.sock.writable) this.sock.write(buf, function () { pxPoolRelease(buf); });
      else pxPoolRelease(buf);
    } catch (e) { pxPoolRelease(buf); }
  };
  H2.prototype._ack = function (sid, n) {
    this._ackConn = (this._ackConn || 0) + n;
    if (!this._ackStreams) this._ackStreams = new Map();
    this._ackStreams.set(sid, (this._ackStreams.get(sid) || 0) + n);
    if (this._ackConn >= 262144) return this._flushAck();
    if (!this._ackTimer) {
      var self = this;
      this._ackTimer = setImmediate(function () { self._ackTimer = null; self._flushAck(); });
    }
  };
  H2.prototype._flushAck = function () {
    if (!this._ackConn) return;
    var parts = [frame(T.WINDOW, 0, 0, u32buf(this._ackConn))];
    this._ackStreams.forEach(function (n, sid) { parts.push(frame(T.WINDOW, 0, sid, u32buf(n))); });
    this._ackConn = 0; this._ackStreams.clear();
    this._write(parts.length === 1 ? parts[0] : pxPoolCopy(parts, parts.reduce(function (a, b) { return a + b.length; }, 0)));
  };
  H2.prototype._feed = function (chunk) {
    if (this.buf.length) { var nb = Buffer.concat([this.buf, chunk]); pxPoolRelease(this.buf); this.buf = nb; } else this.buf = chunk;
    if (!this.preface) {
      if (this.buf.length < 24) return;
      if (this.buf.slice(0, 24).toString("latin1") !== PREFACE) throw new Error("preface 不匹配");
      this.buf = this.buf.slice(24); this.preface = true;
    }
    while (this.buf.length >= 9) {
      var len = this.buf.readUIntBE(0, 3);
      if (this.buf.length < 9 + len) break;
      var type = this.buf[3], flags = this.buf[4];
      var sid = this.buf.readUInt32BE(5) & 0x7fffffff;
      var payload = this.buf.slice(9, 9 + len); // 零拷贝，窗口/队列有界保留
      this.buf = this.buf.slice(9 + len);
      this._frame(type, flags, sid, payload);
    }
    if (this.buf.length && this.buf.length < 4096) this.buf = pxPoolCopy([this.buf], this.buf.length); // 小尾巴池拷贝释放大父缓冲
  };
  H2.prototype._st = function (sid) {
    var st = this.streams.get(sid);
    if (!st) { st = { win: this.initWin, queue: [], queueBytes: 0, closed: false }; this.streams.set(sid, st); }
    return st;
  };
  H2.prototype._frame = function (type, flags, sid, payload) {
    var self = this;
    if (type === T.SETTINGS) {
      if (!(flags & 1)) {
        for (var i = 0; i + 6 <= payload.length; i += 6) {
          var id = payload.readUInt16BE(i), val = payload.readUInt32BE(i + 2);
          if (id === 3) { // INITIAL_WINDOW_SIZE：已有流窗口按差值调整
            var delta = val - this.initWin; this.initWin = val;
            this.streams.forEach(function (st) { st.win += delta; });
            this.streams.forEach(function (st, s2) { self._flush(s2); });
          } else if (id === 5 && val >= 16384) this.maxFrame = val;
        }
        this._write(frame(T.SETTINGS, 1, 0));
      }
    } else if (type === T.PING) {
      if (flags & 1) { this.lastPong = Date.now(); }
      else this._write(frame(T.PING, 1, 0, payload));
    } else if (type === T.WINDOW) {
      if (payload.length < 4) return;
      var inc = payload.readUInt32BE(0) & 0x7fffffff;
      if (sid === 0) {
        this.win += inc;
        this.streams.forEach(function (st, s2) { self._flush(s2); });
      } else { var stw = this.streams.get(sid); if (stw) { stw.win += inc; this._flush(sid); } }
    } else if (type === T.HEADERS || type === T.CONT) {
      var st = this._st(sid), block = payload;
      if (type === T.HEADERS) {
        var pad = 0, off = 0;
        if (flags & 0x08) { pad = payload[0]; off = 1; }          // PADDED
        if (flags & 0x20) off += 5;                               // PRIORITY
        block = payload.slice(off, payload.length - pad);
        st.endStream = !!(flags & 0x01);
      }
      var hb = pxPoolCopy(st.headBuf ? [st.headBuf, block] : [block], (st.headBuf ? st.headBuf.length : 0) + block.length);
      pxPoolRelease(st.headBuf); st.headBuf = hb;
      if (flags & 0x04) {                                         // END_HEADERS
        var headers = [];
        try { headers = this.decoder.decode(st.headBuf); }
        catch (e) { dbg("HPACK 解码失败:", e.message); }
        pxPoolRelease(st.headBuf); st.headBuf = null;
        var obj = {};
        headers.forEach(function (kv) { obj[kv[0]] = kv[1]; });
        st.headers = obj;
        if (this.onRequest) this.onRequest(sid, obj, headers, !!st.endStream);
      }
    } else if (type === T.DATA) {
      var data = payload;
      if ((flags & 0x08) && payload.length) data = payload.slice(1, payload.length - payload[0]);
      var std = this.streams.get(sid);
      var acked = false, self2 = this, plen = payload.length;
      function ack() { // 回源消费完才补窗口；攒批合并写，免每帧两个小包打 CPU
        if (acked || !plen) return; acked = true;
        self2._ack(sid, plen);
      }
      if (std && std.onData) std.onData(data, !!(flags & 0x01), ack);
      else ack();
    } else if (type === T.RST) {
      var code = payload.length >= 4 ? payload.readUInt32BE(0) : 0;
      dbg("流 " + sid + " 被 RST，错误码=" + code);
      var str = this.streams.get(sid);
      if (str) { str.closed = true; this.totalQueue = Math.max(0, (this.totalQueue || 0) - str.queueBytes); str.queue = []; str.queueBytes = 0; if (this._pausedStreams) this._pausedStreams.delete(sid); if (str.onReset) str.onReset(code); str.onData = null; str.onReset = null; str.onResume = null; str.onDrained = null; }
      this.streams.delete(sid);
    } else if (type === T.GOAWAY) {
      dbg("收到 GOAWAY，断开重连");
      try { this.sock.destroy(); } catch (e) {}
    }
  };
  H2.prototype.start = function () { this._write(frame(T.SETTINGS, 0, 0)); };
  H2.prototype.sendHeaders = function (sid, headers, endStream) {
    var st = this.streams.get(sid);
    if (!st || st.closed) return;
    this._write(frame(T.HEADERS, 0x04 | (endStream ? 0x01 : 0), sid, encodeHeaders(headers)));
  };
  H2.prototype.sendData = function (sid, buf, endStream) {
    var st = this.streams.get(sid);
    if (!st || st.closed) return;
    st.queue.push({ buf: buf, endStream: !!endStream });
    st.queueBytes += buf.length;
    this.totalQueue = (this.totalQueue || 0) + buf.length;
    this._flush(sid);
    return Math.max(st.queueBytes, (this.totalQueue || 0) / 8);
  };
  H2.prototype._flush = function (sid) {
    var st = this.streams.get(sid);
    if (!st || st.closed) return;
    try { this.sock.cork(); } catch (e) {}
    while (st.queue.length) {
      if (this.sock.writableLength > 131072) break; // TCP 写缓冲背压，drain 后继续（阈值大不压速度）
      var item = st.queue[0];
      if (!item.buf.length) {
        if (item.endStream) this._write(frame(T.DATA, 0x01, sid, Buffer.alloc(0)));
        st.queue.shift(); continue;
      }
      var can = Math.min(this.win, st.win, this.maxFrame);
      if (can <= 0) break;
      var part = item.buf.slice(0, can);
      var last = part.length === item.buf.length;
      var fh = pxPoolAlloc(9); // 头走池子与数据分开写，免 concat 拷贝，写完归还
      fh.writeUIntBE(part.length, 0, 3); fh[3] = T.DATA;
      fh[4] = last && item.endStream ? 0x01 : 0; fh.writeUInt32BE(sid & 0x7fffffff, 5);
      this._write(fh); this._write(part);
      this.win -= part.length; st.win -= part.length; st.queueBytes -= part.length; this.totalQueue = Math.max(0, (this.totalQueue || 0) - part.length);
      if (last) st.queue.shift();
      else item.buf = item.buf.length - part.length < 4096 ? Buffer.from(item.buf.slice(part.length)) : item.buf.slice(part.length);
    }
    try { this.sock.uncork(); } catch (e) {}
    if (this._pausedStreams && this._pausedStreams.size) { // 只查被暂停的流，不再每包全表扫
      var self2 = this;
      this._pausedStreams.forEach(function (s2) {
        var st2 = self2.streams.get(s2);
        if (!st2 || st2.queueBytes < 16384) {
          self2._pausedStreams.delete(s2);
          if (st2 && st2.onResume) { var r = st2.onResume; st2.onResume = null; try { r(); } catch (e) {} }
        }
      });
    }
    if (!st.queue.length && st.onDrained) { var d = st.onDrained; st.onDrained = null; try { d(); } catch (e) {} }
  };
  H2.prototype.rst = function (sid, code) {
    this._write(frame(T.RST, 0, sid, u32buf(code || 8)));
    var st = this.streams.get(sid);
    if (st) { st.closed = true; this.totalQueue = Math.max(0, (this.totalQueue || 0) - st.queueBytes); st.queue = []; st.queueBytes = 0; if (this._pausedStreams) this._pausedStreams.delete(sid); st.onData = null; st.onReset = null; st.onResume = null; st.onDrained = null; }
    this.streams.delete(sid);
  };

  function streamDone(h2, sid) {
    var st = h2.streams.get(sid);
    if (st) { st.closed = true; h2.totalQueue = Math.max(0, (h2.totalQueue || 0) - st.queueBytes); st.queue = []; st.queueBytes = 0; if (h2._pausedStreams) h2._pausedStreams.delete(sid); st.onData = null; st.onReset = null; st.onResume = null; st.onDrained = null; st.headBuf = null; st.headers = null; }
    h2.streams.delete(sid);
  }

  function proxyHttp(sid, h, h2, endStream) {
    var method = h[":method"] || "GET";
    var reqPath = h[":path"] || "/";
    var host = h[":authority"] || h.host || ("127.0.0.1:" + qt.port);
    var reqHeaders = {};
    Object.keys(h).forEach(function (k) {
      if (k.charAt(0) === ":" || HOP[k] || k.indexOf("cf-cloudflared") === 0) return;
      reqHeaders[k] = h[k];
    });
    reqHeaders.host = host;
    reqHeaders["x-forwarded-for"] = h["cf-connecting-ip"] || h["x-forwarded-for"] || "";
    var finished = false;
    function done() { if (!finished) { finished = true; streamDone(h2, sid); } }
    var req = http.request({ host: "127.0.0.1", port: qt.port, method: method, path: reqPath, headers: reqHeaders, agent: pxOriginAgent }, function (res) {
      var outHeaders = [[":status", String(res.statusCode)]];
      Object.keys(res.headers).forEach(function (k) {
        if (HOP[k]) return;
        var v = res.headers[k];
        if (Array.isArray(v)) v.forEach(function (x) { outHeaders.push([k, x]); });
        else outHeaders.push([k, v]);
      });
      var noBody = method === "HEAD" || res.statusCode === 204 || res.statusCode === 304;
      h2.sendHeaders(sid, outHeaders, noBody);
      if (noBody) { res.resume(); return done(); }
      res.on("data", function (chunk) {
        if (h2.sendData(sid, chunk, false) > 65536) { // 队列背压暂停回源
          res.pause();
          var stq = h2.streams.get(sid);
          if (stq) { stq.onResume = function () { try { res.resume(); } catch (e) {} };
            (h2._pausedStreams = h2._pausedStreams || new Set()).add(sid); }
        }
      });
      res.on("end", function () {
        h2.sendData(sid, Buffer.alloc(0), true);
        var stq = h2.streams.get(sid);
        if (stq && stq.queue.length) stq.onDrained = done; else done();
      });
      res.on("error", function () { h2.rst(sid); done(); });
    });
    req.setTimeout(60000, function () { req.destroy(new Error("回源超时")); });
    req.on("error", function (e) {
      dbg("回源失败:", e.message);
      if (!finished) {
        h2.sendHeaders(sid, [[":status", "502"], ["content-type", "text/plain; charset=utf-8"]], false);
        h2.sendData(sid, Buffer.from("502 tunnel: 回源失败 " + e.message), true);
      }
      done();
    });
    var st = h2.streams.get(sid);
    if (st) {
      st.onData = function (chunk, end, ack) {
        var ok = true;
        if (chunk.length) { try { ok = req.write(chunk); } catch (e) {} }
        if (end) { try { req.end(); } catch (e) {} }
        if (ack) { if (ok) ack(); else req.once("drain", ack); }
      };
      st.onReset = function () { try { req.destroy(); } catch (e) {} done(); };
    }
    if (endStream) { try { req.end(); } catch (e) {} }
    dbg("→ " + method + " " + reqPath + " host=" + host);
  }

  function proxyWebSocket(sid, h, h2) {
    var key = h["sec-websocket-key"] || cryptoMod.randomBytes(16).toString("base64");
    var host = h[":authority"] || h.host || ("127.0.0.1:" + qt.port);
    var reqPath = h[":path"] || "/";
    var head = "GET " + reqPath + " HTTP/1.1\r\nHost: " + host +
      "\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
      "Sec-WebSocket-Key: " + key + "\r\n" +
      "Sec-WebSocket-Version: " + (h["sec-websocket-version"] || "13") + "\r\n";
    // 子协议里带 early data，必须透传给本地 mux
    if (h["sec-websocket-protocol"]) head += "Sec-WebSocket-Protocol: " + h["sec-websocket-protocol"] + "\r\n";
    head += "X-Forwarded-For: " + (h["cf-connecting-ip"] || "") + "\r\n";
    Object.keys(h).forEach(function (k) {
      if (k.charAt(0) === ":" || HOP[k] || k.indexOf("sec-websocket") === 0 ||
          k.indexOf("cf-cloudflared") === 0 || k === "x-forwarded-for") return;
      head += k + ": " + h[k] + "\r\n";
    });
    head += "\r\n";
    var sock = pxLowWater(net.connect(qt.port, "127.0.0.1"));
    sock.setNoDelay(true);
    sock.write(head);
    var upgraded = false, buf = Buffer.alloc(0), finished = false;
    function done(endStream) {
      if (finished) return; finished = true;
      if (endStream) h2.sendData(sid, Buffer.alloc(0), true);
      streamDone(h2, sid);
    }
    sock.on("data", function (chunk) {
      if (upgraded) {
        if (h2.sendData(sid, chunk, false) > 65536) {
          sock.pause();
          var stq = h2.streams.get(sid);
          if (stq) { stq.onResume = function () { try { sock.resume(); } catch (e) {} };
            (h2._pausedStreams = h2._pausedStreams || new Set()).add(sid); }
        }
        return;
      }
      buf = Buffer.concat([buf, chunk]);
      var idx = buf.indexOf("\r\n\r\n");
      if (idx < 0) return;
      var headTxt = buf.slice(0, idx).toString();
      var rest = buf.slice(idx + 4);
      var status = parseInt((headTxt.match(/^HTTP\/1\.[01] (\d{3})/) || [])[1] || "0", 10);
      if (status === 101) {
        upgraded = true;
        // h2 禁止 101：状态改 200，origin 响应头 base64 序列化进
        // cf-cloudflared-response-headers，边缘还原成 101 给客户端
        var userHeaders = headTxt.split("\r\n").slice(1).map(function (line) {
          var i = line.indexOf(":");
          if (i <= 0) return null;
          return [line.slice(0, i).trim().toLowerCase(), line.slice(i + 1).trim()];
        }).filter(Boolean).filter(function (kv) {
          return kv[0].charAt(0) !== ":" && kv[0].indexOf("cf-int-") !== 0 &&
            kv[0].indexOf("cf-cloudflared-") !== 0 && kv[0].indexOf("cf-proxy-") !== 0;
        });
        if (!userHeaders.some(function (kv) { return kv[0] === "sec-websocket-accept"; })) {
          userHeaders.push(["sec-websocket-accept", cryptoMod.createHash("sha1")
            .update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64")]);
        }
        var b64 = function (x) { return Buffer.from(x, "utf8").toString("base64").replace(/=+$/, ""); };
        var serialized = userHeaders.map(function (kv) { return b64(kv[0]) + ":" + b64(kv[1]); }).join(";");
        h2.sendHeaders(sid, [
          [":status", "200"],
          ["cf-cloudflared-response-meta", "{\"src\":\"origin\"}"],
          ["cf-cloudflared-response-headers", serialized],
        ], false);
        if (rest.length) h2.sendData(sid, rest, false);
        dbg("WebSocket 升级成功 stream=" + sid);
      } else {
        h2.sendHeaders(sid, [[":status", String(status || 502)], ["content-type", "text/plain"]], false);
        h2.sendData(sid, rest.length ? rest : Buffer.from("WS 升级失败"), true);
        try { sock.destroy(); } catch (e) {}
        done(false);
      }
    });
    sock.on("error", function (e) { dbg("WS 回源错误:", e.message); h2.rst(sid); done(false); });
    sock.on("close", function () {
      if (!upgraded) return done(false);
      h2.sendData(sid, Buffer.alloc(0), true);
      var stq = h2.streams.get(sid);
      if (stq && stq.queue.length) stq.onDrained = function () { done(false); };
      else done(false);
    });
    var st = h2.streams.get(sid);
    if (st) {
      // 升级完成前到达的帧也按序写给本地（同一 socket 顺序不乱）
      st.onData = function (chunk, end, ack) {
        var ok = true;
        if (chunk.length && !sock.destroyed) { try { ok = sock.write(chunk); } catch (e) {} }
        if (ack) { if (ok) ack(); else sock.once("drain", ack); }
      };
      st.onReset = function () { try { sock.destroy(); } catch (e) {} done(false); };
    }
  }

  function scheduleReconnect(reason) {
    if (!qt.wantOn || qt.reconnectTimer) return;
    var wait = qt.backoff;
    qt.backoff = Math.min(qt.backoff * 2, 15000);
    log("断开（" + reason + "），" + Math.round(wait / 1000) + " 秒后重连");
    qt.reconnectTimer = setTimeout(function () {
      qt.reconnectTimer = null;
      if (qt.wantOn) attempt();
    }, wait);
    if (qt.reconnectTimer.unref) qt.reconnectTimer.unref();
  }

  function attempt() {
    if (!qt.wantOn) return;
    var seq = ++qt.attemptSeq;
    function stale() { return seq !== qt.attemptSeq || !qt.wantOn; }
    function fail(err, dropCreds) {
      if (stale()) return;
      if (dropCreds && qt.kind !== "fixed") qt.creds = null;
      cleanupSocket();
      scheduleReconnect(err && err.message ? err.message : String(err));
    }
    function cleanupSocket() {
      if (qt.pingTimer) { clearInterval(qt.pingTimer); qt.pingTimer = null; }
      if (qt.sock) { try { qt.sock.destroy(); } catch (e) {} qt.sock = null; }
      qt.h2 = null;
      if (qt.registered) {
        qt.registered = false;
        if (qt.onDown) { try { qt.onDown(); } catch (e) {} }
      }
    }
    function withCreds(tun) {
      if (stale()) return;
      qt.creds = tun;
      findEdges(function (err, edge) {
        if (stale()) return;
        if (err) return fail(err, false);
        var ip = edge.ips[qt.edgeIdx % edge.ips.length];
        qt.edgeIdx++;
        dbg("边缘 " + edge.name + ":" + edge.port + " ip=" + ip);
        var raw = net.connect(edge.port, ip);
        raw.setNoDelay(true);
        raw.setTimeout(15000, function () { raw.destroy(new Error("连接边缘超时")); });
        var t = pxLowWater(tls.connect({ socket: raw, servername: "h2.cftunnel.com", rejectUnauthorized: false }));
        qt.sock = t;
        var regTimer = setTimeout(function () {
          if (!qt.registered && !stale()) fail(new Error("注册超时"), false);
        }, 30000);
        if (regTimer.unref) regTimer.unref();
        t.on("error", function (e) { clearTimeout(regTimer); fail(e, false); });
        t.on("secureConnect", function () {
          raw.setTimeout(0);
          if (stale()) { try { t.destroy(); } catch (e) {} return; }
          dbg("TLS " + t.getProtocol() + " alpn=" + t.alpnProtocol);
          var h2 = new H2(t);
          qt.h2 = h2;
          h2.start();
          var controlSid = null, acc = Buffer.alloc(0), qid = 2;
          h2.lastPong = Date.now();
          qt.pingTimer = setInterval(function () {
            if (Date.now() - (h2.lastPong || 0) > 40000) { // 半开连接：边缘无应答，主动断开重连，不等 TCP 超时
              dbg("边缘 ping 无应答，断开重连");
              try { t.destroy(); } catch (e) {}
              return;
            }
            h2._write(frame(T.PING, 0, 0, cryptoMod.randomBytes(8)));
          }, 15000);
          if (qt.pingTimer.unref) qt.pingTimer.unref();
          h2.onClose = function () { clearTimeout(regTimer); fail(new Error("边缘连接关闭"), false); };
          h2.onRequest = function (sid, h, headers, endStream) {
            var upgrade = String(h["cf-cloudflared-proxy-connection-upgrade"] || "").toLowerCase();
            var isControl = upgrade === "control-stream" ||
              String(h[":authority"] || "").indexOf("control-stream") === 0;
            if (isControl) {
              controlSid = sid;
              h2.sendHeaders(sid, [[":status", "200"], ["content-type", "application/octet-stream"]], false);
              var st = h2.streams.get(sid);
              if (st) st.onData = function (data) { acc = Buffer.concat([acc, data]); pumpRpc(); };
              h2.sendData(controlSid, buildBootstrap(1));
              dbg("控制流就绪，Bootstrap 已发");
              return;
            }
            if (!qt.registered) { h2.rst(sid, 1); return; }
            if (upgrade === "websocket" || String(h.upgrade || "").toLowerCase() === "websocket" || h["sec-websocket-key"])
              proxyWebSocket(sid, h, h2);
            else
              proxyHttp(sid, h, h2, endStream);
          };
          function pumpRpc() {
            while (acc.length >= 8) {
              var segs = acc.readUInt32LE(0) + 1;
              if (acc.length < 4 + segs * 4) return;
              var total = Math.ceil((4 + segs * 4) / 8) * 8;
              for (var i = 0; i < segs; i++) total += acc.readUInt32LE(4 + i * 4) * 8;
              if (acc.length < total) return;
              var one = Buffer.from(acc.slice(0, total)); acc = acc.length - total < 65536 ? Buffer.from(acc.slice(total)) : acc.slice(total);
              var msg;
              try { msg = parseMessage(one); } catch (e) { dbg("RPC 解析失败:", e.message); continue; }
              dbg("RPC " + JSON.stringify(msg).slice(0, 200));
              if (msg.kind === "return" && msg.answerId === 1) {
                h2.sendData(controlSid, buildRegisterConnection({
                  accountTag: tun.account_tag,
                  tunnelSecret: Buffer.from(tun.secret, "base64"),
                  tunnelId: uuidToBytes(tun.id),
                  clientId: cryptoMod.randomBytes(16),
                  arch: "linux_" + (process.arch === "arm64" ? "arm64" : "amd64"),
                  version: "2024.12.0",
                  questionId: qid,
                }));
                h2.sendData(controlSid, buildFinish(1));
              } else if (msg.kind === "return" && msg.answerId === qid) {
                if (msg.connectionResponse === "connectionDetails") {
                  clearTimeout(regTimer);
                  var wasRegistered = qt.registered;
                  qt.registered = true;
                  qt.backoff = 1000;
                  if (!qt.loggedOnline) { qt.loggedOnline = true; log("已上线 https://" + tun.hostname + (msg.location ? " POP=" + msg.location : "")); }
                  h2.sendData(controlSid, buildFinish(qid));
                  if (qt.onHost) { try { qt.onHost(tun.hostname, wasRegistered); } catch (e) {} }
                  if (qt.startCb) { var cb = qt.startCb; qt.startCb = null; cb(null, tun.hostname); }
                } else {
                  clearTimeout(regTimer);
                  fail(new Error("注册被拒: " + (msg.error || msg.reason || "未知")), true);
                }
              } else if (msg.kind === "abort") {
                clearTimeout(regTimer);
                fail(new Error("边缘 abort: " + (msg.reason || "")), true);
              }
            }
          }
        });
      });
    }
    if (qt.creds) withCreds(qt.creds);
    else if (qt.kind === "fixed") {
      try { withCreds(fixedCreds()); }
      catch (e) { fail(e, false); }
    }
    else provision(function (err, tun) {
      if (stale()) return;
      if (err) return fail(err, false);
      dbg("申请到隧道 " + tun.hostname);
      withCreds(tun);
    });
  }

  return {
    start: function (port, cb, onHost, onDown, opts) {
      opts = opts || {};
      var kind = opts.kind === "fixed" ? "fixed" : "quick";
      qt.port = port;
      if (onHost) qt.onHost = onHost;
      if (onDown) qt.onDown = onDown;
      if (qt.wantOn && qt.kind === kind &&
          (kind !== "fixed" || (qt.fixedToken === opts.token && qt.fixedHost === opts.host))) {
        if (qt.registered && qt.creds) return cb(null, qt.creds.hostname);
        qt.startCb = cb;
        return;
      }
      if (qt.wantOn) this.stop(); // 模式互斥：换模式先停旧隧道
      qt.kind = kind;
      qt.fixedToken = opts.token || "";
      qt.fixedHost = opts.host || "";
      qt.wantOn = true;
      qt.loggedOnline = false;
      qt.creds = null;
      qt.backoff = 1000;
      qt.startCb = cb;
      attempt();
    },
    stop: function () {
      qt.wantOn = false;
      qt.attemptSeq++;
      qt.startCb = null;
      if (qt.reconnectTimer) { clearTimeout(qt.reconnectTimer); qt.reconnectTimer = null; }
      if (qt.pingTimer) { clearInterval(qt.pingTimer); qt.pingTimer = null; }
      if (qt.sock) { try { qt.sock.destroy(); } catch (e) {} qt.sock = null; }
      qt.h2 = null;
      qt.registered = false;
      qt.creds = null;
    },
    isOn: function () { return qt.wantOn && qt.registered; },
    streams: function () { return qt.h2 && qt.h2.streams ? qt.h2.streams.size : 0; },
    kind: function () { return qt.wantOn ? qt.kind : ""; },
  };
})();

var originPort = parseInt(process.argv[2], 10);
var urlFile = process.argv[3] || "";
if (!originPort) { console.error("usage: node cf-tunnel.js <originPort> <urlFile>"); process.exit(2); }
pxQuickTunnel.start(originPort, function (err, host) {
  if (err) pxLog("tunnel start error: " + err.message);
}, function onHost(host) {
  var url = "https://" + host;
  pxLog("tunnel online " + url);
  if (urlFile) { try { fs.writeFileSync(urlFile, url); } catch (e) {} }
}, function onDown() {
  pxLog("tunnel down, reconnecting");
});
process.on("SIGTERM", function () { try { pxQuickTunnel.stop(); } catch (e) {} process.exit(0); });
process.on("SIGINT", function () { try { pxQuickTunnel.stop(); } catch (e) {} process.exit(0); });
setInterval(function () {}, 60000);
