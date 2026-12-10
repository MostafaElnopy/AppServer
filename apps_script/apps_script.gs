/**
 * QR NQAL v13.9 - نظام التفعيل والمستخدمين (Apps Script)
 * ====================================================
 * - التطبيق بيكلّم السيرفر ده عن طريق iframe مخفي + postMessage (الأساسي)، وJSONP احتياطي.
 *   الطلب:  ?action=...&mode=iframe&nonce=...&device=...
 *   والمثال البسيط للتجربة من المتصفح:  ?code=JN-TEST-123&device=TEST1&mode=iframe
 * - التطبيق ما بيقراش الشيت أبداً. التحقق والدخول والمستخدمين والمزامنة كلها هنا.
 *
 * التركيب:
 * 1) الأفضل تفتح الشيت (jn) > Extensions > Apps Script وتلصق الملف ده (سكربت مربوط بالشيت).
 *    ولو السكربت مشروع منفصل، حط ID الشيت في SHEET_ID تحت (جاهز بالفعل).
 * 2) شغّل setup() مرة واحدة وسمح بالصلاحيات.
 * 3) Deploy > Manage deployments > ✏️ > Version: New version > Deploy
 *    (Execute as: Me | Who has access: Anyone). الصق رابط /exec في ملف index.html (متغير API).
 *    لازم كل تعديل في الكود يتبعه "New version" وإلا السيرفر بيفضل بالكود القديم.
 * 4) افتح رابط /exec في المتصفح من غير أي حاجة: لازم يرد JSON فيه "ok":true وعدد التراخيص.
 *
 * إنشاء كود تفعيل لعميل جديد: من الشيت اضغط قايمة "🔑 QR NQAL" > "إنشاء كود تفعيل جديد".
 *   (بتظهر بعد ما تعمل Refresh للشيت. ولو السكربت منفصل شغّل الدالة newLicenseQuick من المحرر.)
 *
 * الورقتين:
 *   licenses: code | company | phone | email | max_devices | expires | active | devices
 *     email = إيميل المدير (بيسجّله المدير من التطبيق). الجرد بيتبعت له بإيميل مع ملف CSV.
 *     max_devices = أقصى عدد أجهزة للشركة، وأقصى عدد مستخدمين كمان (يعني 3 = 3 أجهزة بس).
 *     devices     = معرّفات الأجهزة المسموحة (بتتملا لوحدها). عشان تفضّي مكان جهاز: امسح معرّفه من الخلية (أو امسح الخلية كلها).
 *   users:    code | username | password | name | role | active   (بتتملا من التطبيق)
 *
 * أمان: الباسورد مُشفّر، التوكن موقّع، 5 محاولات غلط = قفل 10 دقايق، والأكواد الجديدة عشوائية.
 */
var SH_LIC = "licenses", SH_USR = "users";
var LIC_HEAD = ["code", "company", "phone", "email", "max_devices", "expires", "active", "devices"];
var ARCH_MAX = 30000;
var USR_HEAD = ["code", "username", "password", "name", "role", "active", "pk", "كلمة السر (ظاهرة للمالك)"];
var GEN = "تواصل مع المسؤول";
var TOKEN_DAYS = 30, MAX_FAILS = 5, LOCK_SEC = 600;
var VERSION = "13.9";
var SHEET_ID = "1HG0AsZT61zC8tDNTyrM8es1nbnYjJTMrunWkUbcCPvI";   // بيتستخدم بس لو السكربت مش مربوط بالشيت

function setup() { licSheet_(); sheet_(SH_USR, USR_HEAD); refreshUsersView(); }

function doGet(e) {
  var p = (e && e.parameter) || {};
  if (!p.action) p.action = p.code ? "check_code" : (p.token ? "session" : "ping");
  var r = run_(p, null);
  if (String(p.mode || "") === "iframe") return iframeOut_(r, p.nonce);
  return out_(safeCb_(p.callback), r);
}
function doPost(e) {
  var body = {};
  try { body = JSON.parse(e.postData.contents); } catch (x) {}
  return out_("", run_({ action: "sync" }, body));
}

function run_(p, body) {
  var r;
  try {
    switch (String(p.action || "")) {
      case "ping":        r = ping_(); break;
      case "check_code":  r = checkCode_(p); break;
      case "login":       r = login_(p); break;
      case "code_login":  r = codeLogin_(p); break;
      case "co_list":     r = coList_(p); break;
      case "co_user":     r = coUser_(p); break;
      case "co_dev":      r = coDev_(p); break;
      case "create_user": r = createUser_(p); break;
      case "session":     r = session_(p); break;
      case "list_users":  r = listUsers_(p); break;
      case "update_user": r = updateUser_(p); break;
      case "delete_user": r = deleteUser_(p); break;
      case "inv":         r = inv_(p); break;
      case "sync_info":   r = syncInfo_(p); break;
      case "set_email":   r = setEmail_(p); break;
      case "list_devices": r = listDevices_(p); break;
      case "remove_device": r = removeDevice_(p); break;
      case "sync":        r = sync_(body || {}); break;
      default:            r = { ok: false, reason: GEN };
    }
  } catch (err) {
    console.error(String(err));
    r = { ok: false, reason: GEN };
  }
  r.valid = !!r.ok;        // مفتاح valid علشان يتوافق مع الشكل القديم {valid:true,...}
  return r;
}

// رد الـ iframe: صفحة HTML صغيرة بتبعت النتيجة للصفحة الأم بـ postMessage
function iframeOut_(obj, nonce) {
  nonce = String(nonce || "");
  if (!/^[A-Za-z0-9]{8,64}$/.test(nonce)) nonce = "";
  var json = JSON.stringify({ __jn: nonce, r: obj })
    .replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  var OPEN_TAG = "<" + "script>", CLOSE_TAG = "<" + "/script>";
  var html = "<!DOCTYPE html><html><head><meta charset=\"utf-8\"></head><body>" + OPEN_TAG + "(function(){var m=" + json +
    ";try{window.top.postMessage(m,\"*\")}catch(e){}try{if(window.parent!==window.top)window.parent.postMessage(m,\"*\")}catch(e){}})();" + CLOSE_TAG + "</body></html>";
  return HtmlService.createHtmlOutput(html).setTitle("jn").setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function ping_() {
  try {
    var l = licSheet_(), n = Math.max(0, l.getLastRow() - 1);
    return { ok: true, v: VERSION, sheet: ss_().getName(), licensesTab: l.getName(), licenses: n, time: new Date().toISOString() };
  } catch (err) {
    return { ok: false, v: VERSION, error: String(err).slice(0, 200) };
  }
}

/* ---------- أدوات عامة ---------- */
function out_(cb, obj) {
  var s = JSON.stringify(obj);
  if (cb) return ContentService.createTextOutput(cb + "(" + s + ")").setMimeType(ContentService.MimeType.JAVASCRIPT);
  return ContentService.createTextOutput(s).setMimeType(ContentService.MimeType.JSON);
}
function safeCb_(c) { c = String(c || ""); return /^[A-Za-z_$][A-Za-z0-9_$.]{0,60}$/.test(c) ? c : ""; }
function norm_(s) { return String(s == null ? "" : s).trim().toUpperCase(); }
function low_(s) { return String(s == null ? "" : s).trim().toLowerCase(); }
function bool_(v) { if (v === true) return true; var s = String(v).trim().toUpperCase(); return s === "TRUE" || s === "1" || s === "YES" || s === "نعم"; }
function role_(r) { var s = String(r || "").trim().toLowerCase(); return (s === "manager" || s === "admin" || s === "مدير") ? "manager" : "worker"; }
function ss_() { return SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.openById(SHEET_ID); }
/* المدير بس: شوف اللي الموظفين بعتوه (جرد/نقل) - آخر إرسال لكل موظف */
function inv_(p) {
  var a = auth_(p.token, true);
  if (!a) return RELOGIN;
  var kind = String(p.kind) === "n" ? "n" : "j";
  var nm = (kind === "n" ? "نقل_" : "جرد_") + a.lic.code.replace(/[^A-Z0-9\-_]/g, "");
  var hist = String(p.op) === "hist" || (String(p.op) === "get" && p.sent);
  if (hist) nm = "سجل_" + nm;
  var sh = ss_().getSheetByName(nm);
  if (!sh || sh.getLastRow() < 2) return { ok: true, list: [], rows: [], never: neverSent_(a.lic.code, {}) };
  var cols = kind === "n" ? HEAD_N.length : HEAD_J.length;
  var vals = sh.getRange(2, 1, sh.getLastRow() - 1, Math.min(cols, sh.getLastColumn())).getValues();
  var tz = Session.getScriptTimeZone();
  function ts(v) { return (v instanceof Date) ? Utilities.formatDate(v, tz, "yyyy-MM-dd HH:mm") : String(v || ""); }
  function tk(v) { return (v instanceof Date) ? Utilities.formatDate(v, tz, "yyyy-MM-dd HH:mm:ss") : String(v || ""); }
  if (String(p.op) === "get") {
    var who = String(p.target || "*"), out = [];
    vals.forEach(function (r) {
      if (who !== "*" && String(r[2]) !== who) return;
      if (p.sent && tk(r[0]) !== String(p.sent)) return;
      if (kind === "j") out.push({ sent: ts(r[0]), name: String(r[1]), user: String(r[2]), code: String(r[3]), qty: Number(r[4]) || 0, loc: String(r[5]), time: String(r[6]), date: String(r[7]), note: String(r[9] || "") });
      else out.push({ sent: ts(r[0]), name: String(r[1]), user: String(r[2]), code: String(r[3]), time: String(r[4]), date: String(r[5]), loc: String(r[7] || "") });
    });
    return { ok: true, rows: out.slice(0, 20000) };
  }
  if (hist) {          // سجل الإرسالات: كل إرسال (موظف + وقت) سطر، الأحدث الأول
    var hm = {}, ho = [];
    vals.forEach(function (r) {
      var k = String(r[2]) + "|" + tk(r[0]);
      if (!hm[k]) { hm[k] = { user: String(r[2]), name: String(r[1]), n: 0, qty: 0, sent: ts(r[0]), key: tk(r[0]) }; ho.push(k); }
      hm[k].n++; if (kind === "j") hm[k].qty += Number(r[4]) || 0;
    });
    var hl = ho.map(function (k) { return hm[k]; }).filter(function (x) { return !p.target || x.user === String(p.target); });
    hl.sort(function (a, b) { return a.key < b.key ? 1 : -1; });
    return { ok: true, list: hl.slice(0, 200) };
  }
  var m = {}, ord = [];
  vals.forEach(function (r) {
    var u = String(r[2]);
    if (!m[u]) { m[u] = { user: u, name: String(r[1]), n: 0, qty: 0, sent: ts(r[0]), at: (r[0] instanceof Date) ? r[0].getTime() : 0 }; ord.push(u); }
    m[u].n++; if (kind === "j") m[u].qty += Number(r[4]) || 0;
  });
  return { ok: true, list: ord.map(function (u) { return m[u]; }), never: neverSent_(a.lic.code, m) };
}
// موظفين فعّالين في الشركة ومابعتوش أي حاجة (من النوع ده) لحد دلوقتي
function neverSent_(code, sentMap) {
  var out = [];
  usersAll_().list.forEach(function (u) { if (u.code === code && u.active && u.role !== "manager" && !sentMap[u.username]) out.push({ user: u.username, name: u.name }); });
  return out;
}
/* نسخة احتياطية يومية من الشيت كله (في درايف، بتتحفظ آخر 14 نسخة). شغّل «تفعيل النسخة اليومية» مرة واحدة من القايمة */
function installBackup() {
  ScriptApp.getProjectTriggers().forEach(function (tr) { if (tr.getHandlerFunction() === "dailyBackup") ScriptApp.deleteTrigger(tr); });
  ScriptApp.newTrigger("dailyBackup").timeBased().everyDays(1).atHour(3).create();
  dailyBackup();
  try { SpreadsheetApp.getUi().alert("تم تفعيل النسخة الاحتياطية اليومية (الساعة 3 الفجر). النسخ في درايف باسم «JN نسخة احتياطية»."); } catch (e) {}
}
function dailyBackup() {
  var f = DriveApp.getFileById(ss_().getId()), name = "JN نسخة احتياطية";
  var it = DriveApp.getFoldersByName(name), dir = it.hasNext() ? it.next() : DriveApp.createFolder(name);
  var tz = Session.getScriptTimeZone();
  f.makeCopy("نسخة " + Utilities.formatDate(new Date(), tz, "yyyy-MM-dd HH:mm"), dir);
  var files = dir.getFiles(), arr = [];
  while (files.hasNext()) arr.push(files.next());
  arr.sort(function (a, b) { return b.getDateCreated() - a.getDateCreated(); });
  arr.slice(14).forEach(function (x) { x.setTrashed(true); });
}
function sheet_(name, head) {
  var s = ss_().getSheetByName(name);
  if (!s) { s = ss_().insertSheet(name); s.getRange(1, 1, 1, head.length).setValues([head]); s.setFrozenRows(1); }
  return s;
}
function expOk_(e) {
  if (e === "" || e == null) return true;
  var d = (e instanceof Date) ? e : new Date(e);
  if (isNaN(d.getTime())) return false;
  return new Date().getTime() <= d.getTime() + 86400000;   // اليوم الأخير بيتحسب
}
function expStr_(e) {
  if (e === "" || e == null) return "";
  if (e instanceof Date) return Utilities.formatDate(e, Session.getScriptTimeZone(), "yyyy-MM-dd");
  return String(e);
}
function cellSafe_(v) { v = (v == null) ? "" : v; return (typeof v === "string" && /^[=+\-@]/.test(v)) ? "'" + v : v; }

/* ---------- التراخيص والمستخدمين ---------- */
function licSheet_() {      // بيلاقي ورقة التراخيص بالاسم، أو بأي ورقة أول عمودين فيها code | company
  var ss = ss_(), s = ss.getSheetByName(SH_LIC);
  if (s) return s;
  var all = ss.getSheets();
  for (var i = 0; i < all.length; i++) {
    var sh = all[i];
    if (sh.getLastRow() < 1 || sh.getLastColumn() < 2) continue;
    var h = sh.getRange(1, 1, 1, 2).getValues()[0];
    if (low_(h[0]) === "code" && low_(h[1]) === "company") return sh;
  }
  return sheet_(SH_LIC, LIC_HEAD);
}
function findLic_(code) {
  code = norm_(code); if (!code) return null;
  var sh = licSheet_(), n = sh.getLastRow(); if (n < 2) return null;
  var v = sh.getRange(2, 1, n - 1, 8).getValues();
  for (var i = 0; i < v.length; i++) {
    if (norm_(v[i][0]) === code) {
      return { code: code, company: String(v[i][1] || ""), max: Math.max(1, parseInt(v[i][4], 10) || 1), expires: v[i][5], active: bool_(v[i][6]), sh: sh, row: i + 2 };
    }
  }
  return null;
}
function licOk_(l) { return !!(l && l.active && expOk_(l.expires)); }
function usersAll_() {
  var sh = sheet_(SH_USR, USR_HEAD), n = sh.getLastRow(), out = [];
  if (sh.getMaxColumns() < 8) sh.insertColumnsAfter(sh.getMaxColumns(), 8 - sh.getMaxColumns());
  if (sh.getLastColumn() < 7) sh.getRange(1, 7).setValue("pk");
  if (!String(sh.getRange(1, 8).getValue() || "")) sh.getRange(1, 8).setValue(USR_HEAD[7]);
  if (n >= 2) {
    var v = sh.getRange(2, 1, n - 1, 8).getValues();
    for (var i = 0; i < v.length; i++) {
      out.push({ sh: sh, row: i + 2, code: norm_(v[i][0]), username: low_(v[i][1]), pw: v[i][2], name: String(v[i][3] || ""), role: role_(v[i][4]), active: bool_(v[i][5]), pk: String(v[i][6] || ""), pt: String(v[i][7] || "") });
    }
  }
  return { sh: sh, list: out };
}
// اسم المستخدم بيتكرر بين الشركات عادي: لو معاك الكود بيدوّر جوه الشركة دي بس.
function findUser_(un, code) {
  un = low_(un); if (!un) return null;
  code = code ? norm_(code) : "";
  var l = usersAll_().list;
  for (var i = 0; i < l.length; i++) if (l[i].username === un && (!code || l[i].code === code)) return l[i];
  return null;
}
// بصمة كلمة السر (للمقارنة بس): بتمنع إن مستخدمين يختاروا نفس كلمة السر
function pkOk_(pk) { return /^[a-f0-9]{64}$/.test(String(pk || "")); }
function pkTaken_(pk, exceptUn) {
  if (!pkOk_(pk)) return false;
  exceptUn = low_(exceptUn);
  return usersAll_().list.some(function (u) {
    if (u.username === exceptUn) return false;
    if (u.pk === pk) return true;
    var st = String(u.pw == null ? "" : u.pw);
    return !!st && st.indexOf("h1$") !== 0 && sha_("pk1:" + st) === pk;
  });
}
var PW_TAKEN = "كلمة السر ضعيفة، اختار كلمة سر أقوى (حروف وأرقام ورموز)";
function usersNamed_(un, code) {
  un = low_(un); code = code ? norm_(code) : "";
  return usersAll_().list.filter(function (u) { return u.username === un && (!code || u.code === code); });
}

/* ---------- كلمات السر ---------- */
function sha_(s) {
  var b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8);
  return b.map(function (x) { return ("0" + ((x < 0 ? x + 256 : x).toString(16))).slice(-2); }).join("");
}
function hashPw_(cred) { var salt = Utilities.getUuid().replace(/-/g, "").slice(0, 16); return "h1$" + salt + "$" + sha_(salt + ":" + cred); }
function checkPw_(u, cred) {
  var st = String(u.pw == null ? "" : u.pw);
  if (st.indexOf("h1$") === 0) { var p = st.split("$"); return p.length === 3 && sha_(p[1] + ":" + cred) === p[2]; }
  if (!st) return false;
  return sha_("jn1:" + u.username + ":" + st) === cred;   // باسورد مكتوب عادي في الشيت
}

/* ---------- حماية من التخمين ---------- */
function failCount_(k) { return parseInt(CacheService.getScriptCache().get(k) || "0", 10); }
function addFail_(k, ttl) { CacheService.getScriptCache().put(k, String(failCount_(k) + 1), ttl); }
function clearFail_(k) { CacheService.getScriptCache().remove(k); }

/* ---------- التوكن ---------- */
function secret_() {
  var P = PropertiesService.getScriptProperties(), s = P.getProperty("SECRET");
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid(); P.setProperty("SECRET", s); }
  return s;
}
function mkToken_(u) {
  var pay = { u: u.username, c: u.code, e: Date.now() + TOKEN_DAYS * 86400000 };
  var b = Utilities.base64EncodeWebSafe(JSON.stringify(pay), Utilities.Charset.UTF_8);
  return b + "." + Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(b, secret_()));
}
function readToken_(t) {
  t = String(t || ""); var i = t.indexOf("."); if (i < 1) return null;
  var b = t.slice(0, i), sig = t.slice(i + 1);
  if (Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(b, secret_())) !== sig) return null;
  var pay = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(b)).getDataAsString());
  return (pay && pay.e >= Date.now()) ? pay : null;
}
// بيرجّع {u, lic} لو التوكن سليم واليوزر فعّال والاشتراك ساري، وإلا null
function auth_(token, needManager) {
  var pay = readToken_(token); if (!pay) return null;
  var lic = findLic_(pay.c); if (!licOk_(lic)) return null;
  var u = findUser_(pay.u, pay.c);
  if (!u || !u.active || u.code !== norm_(pay.c)) return null;
  if (needManager && u.role !== "manager") return null;
  return { u: u, lic: lic };
}
function sessionOut_(u, lic) {
  return { ok: true, token: mkToken_(u), user: { username: u.username, name: u.name, role: u.role }, company: lic.company, expires: expStr_(lic.expires) };
}
var RELOGIN = { ok: false, reason: GEN, relogin: true };

/* ---------- الأوامر ---------- */
function checkCode_(p) {
  if (failCount_("cc") >= 60) return { ok: false, reason: GEN };
  var lic = findLic_(p.code);
  if (!licOk_(lic)) { addFail_("cc", LOCK_SEC); return { ok: false, reason: GEN }; }
  var mine = usersAll_().list.filter(function (u) { return u.code === lic.code; });
  return { ok: true, company: lic.company, hasManager: mine.some(function (u) { return u.role === "manager"; }), users: mine.length, max: lic.max,
    list: mine.map(function (u) { return { username: u.username, name: u.name, role: u.role, active: u.active }; }) };
}

function login_(p) {
  var un = low_(p.username), cred = String(p.cred || "");
  if (!un || !/^[a-f0-9]{64}$/.test(cred)) return { ok: false, reason: GEN };
  var k = "f:" + un;
  if (failCount_(k) >= MAX_FAILS) return { ok: false, reason: GEN };
  // الاسم ممكن يتكرر بين الشركات: بنختار الحساب اللي كلمة سره تطابق (من غير ما العميل يحس بحاجة)
  var u = null, named = usersNamed_(un, p.code);
  for (var i = 0; i < named.length; i++) { if (named[i].active && checkPw_(named[i], cred)) { u = named[i]; break; } }
  if (!u) { addFail_(k, LOCK_SEC); return { ok: false, reason: GEN }; }
  var lic = findLic_(u.code);
  if (!licOk_(lic)) return { ok: false, reason: GEN };
  clearFail_(k);
  pruneDevices_(lic);
  if (!deviceOk_(lic, p.device, p.dname, u.name, true, u.username)) return DEVFULL_(lic);
  // الباسورد المكتوب عادي في الشيت بيفضل ظاهر (مش بيتشفّر تلقائي) عشان تقدر تغيّره بإيدك
  return sessionOut_(u, lic);
}

/* دخول بكود الشركة: صاحب الكود يختار أي مستخدم (موظف أو مدير) ويحط له كلمة سر جديدة ويدخل بيه.
 * بيرجّع الحساب لو الجهاز اتشال أو الباسورد اتنسى، من غير ما يتعمل مدير جديد. */
function codeLogin_(p) {
  if (failCount_("cl") >= 40) return { ok: false, reason: GEN };
  var lic = findLic_(p.code), un = low_(p.username), cred = String(p.cred || "");
  if (!licOk_(lic) || !un || !/^[a-f0-9]{64}$/.test(cred)) { addFail_("cl", LOCK_SEC); return { ok: false, reason: GEN }; }
  var u, lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    u = findUser_(un, lic.code);
    if (!u || u.code !== lic.code) { addFail_("cl", LOCK_SEC); return { ok: false, reason: GEN }; }
    if (pkTaken_(p.pk, u.username)) return { ok: false, reason: PW_TAKEN };
    u.sh.getRange(u.row, 3).setValue(hashPw_(cred));
    u.sh.getRange(u.row, 7).setValue(pkOk_(p.pk) ? p.pk : "");
    u.sh.getRange(u.row, 6).setValue(true);
    clearFail_("f:" + un);
  } finally { try { lock.releaseLock(); } catch (e) {} }
  pruneDevices_(lic);
  if (!deviceOk_(lic, p.device, p.dname, u.name, true, u.username)) return DEVFULL_(lic);
  return sessionOut_(u, lic);
}

/* ---------- لوحة الإدارة بكود الشركة (من غير تسجيل دخول) ----------
 * صاحب كود الشركة يشوف كل المديرين والموظفين والأجهزة، ويوقف/يفعّل/يحذف مستخدم، ويشيل جهاز أو كل الأجهزة.
 * (تغيير الحد الأقصى max_devices بيفضل من الشيت بس.) */
function coLic_(p) {
  if (failCount_("co") >= 40) return null;
  var lic = findLic_(p.code);
  if (!licOk_(lic)) { addFail_("co", LOCK_SEC); return null; }
  return lic;
}
function coList_(p) {
  var lic = coLic_(p); if (!lic) return { ok: false, reason: GEN };
  var users = usersAll_().list.filter(function (u) { return u.code === lic.code; })
    .map(function (u) { return { username: u.username, name: u.name, role: u.role, active: u.active }; });
  pruneDevices_(lic);
  var meta = devMeta_(lic.code);
  var devs = devList_(lic).map(function (id) { var m = meta[id] || {}; return { id: id, name: m.n || "", user: m.u || "", last: m.t || 0 }; });
  return { ok: true, company: lic.company, users: users, devices: devs, max: lic.max };
}
function coUser_(p) {
  var lic = coLic_(p); if (!lic) return { ok: false, reason: GEN };
  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    var t = findUser_(p.target, lic.code);
    if (!t || t.code !== lic.code) return { ok: false, reason: GEN };
    var op = String(p.op || "");
    if (op === "delete") t.sh.deleteRow(t.row);
    else if (op === "active") t.sh.getRange(t.row, 6).setValue(bool_(p.active));
    else if (op === "role") t.sh.getRange(t.row, 5).setValue(role_(p.role));
    else return { ok: false, reason: "بيانات غير صحيحة" };
    refreshUsersView();
    return { ok: true };
  } finally { try { lock.releaseLock(); } catch (e) {} }
}
function coDev_(p) {
  var lic = coLic_(p); if (!lic) return { ok: false, reason: GEN };
  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    var cur = devList_(lic), nx;
    if (String(p.target) === "*") nx = [];
    else { var id = String(p.target || ""); nx = cur.filter(function (x) { return x !== id; }); if (nx.length === cur.length) return { ok: false, reason: "الجهاز ده مش موجود" }; }
    lic.sh.getRange(lic.row, 8).setNumberFormat("@").setValue(nx.join(","));
    var m = devMeta_(lic.code); cur.forEach(function (x) { if (nx.indexOf(x) < 0) delete m[x]; }); devMetaSave_(lic.code, m);
    return { ok: true };
  } finally { try { lock.releaseLock(); } catch (e) {} }
}

function session_(p) {
  var a = auth_(p.token, false);
  if (!a) return RELOGIN;
  if (!deviceOk_(a.lic, p.device, p.dname, a.u.name, false, a.u.username)) return { ok: false, reason: "الجهاز ده اتشال من الشركة. سجّل دخول تاني.", relogin: true };
  return sessionOut_(a.u, a.lic);
}

function createUser_(p) {
  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    var un = low_(p.username), cred = String(p.cred || ""), name = String(p.name || "").trim().slice(0, 60), role, lic, code;
    if (!/^(?=.*[a-z])[a-z0-9._-]{3,30}$/.test(un) || !/^[a-f0-9]{64}$/.test(cred) || !name) return { ok: false, reason: "بيانات غير صحيحة" };
    var bootstrap = !p.token;
    if (bootstrap) {                       // أول مدير للشركة: بكود الشركة بس، ولو مفيش مدير
      lic = findLic_(p.code);
      if (!licOk_(lic)) return { ok: false, reason: GEN };
      var mine = usersAll_().list.filter(function (u) { return u.code === lic.code; });
      if (mine.some(function (u) { return u.role === "manager"; })) return { ok: false, reason: GEN };
      role = "manager"; code = lic.code;
    } else {                               // باقي المستخدمين: المدير بس
      var a = auth_(p.token, true);
      if (!a) return RELOGIN;
      lic = a.lic; code = lic.code; role = role_(p.role);
    }
    var all = usersAll_();
    if (bootstrap && !deviceOk_(lic, p.device, p.dname, name, true, un)) return DEVFULL_(lic);
    if (all.list.some(function (u) { return u.username === un; })) return { ok: false, reason: "اسم المستخدم مستخدم، اختار غيره" };
    if (pkTaken_(p.pk, un)) return { ok: false, reason: PW_TAKEN };
    var used = all.list.filter(function (u) { return u.code === code; }).length;
    if (used >= lic.max) return { ok: false, reason: "وصلت للحد الأقصى (" + lic.max + " مستخدمين)" };
    all.sh.appendRow([code, un, hashPw_(cred), name, role, true, pkOk_(p.pk) ? p.pk : "", ptOk_(p.pt)]);
    var nu = { username: un, name: name, role: role, code: code };
    refreshUsersView();
    return bootstrap ? sessionOut_(nu, lic) : { ok: true, user: { username: un, name: name, role: role } };
  } finally { try { lock.releaseLock(); } catch (e) {} }
}

function listUsers_(p) {
  var a = auth_(p.token, true);
  if (!a) return RELOGIN;
  var list = usersAll_().list.filter(function (u) { return u.code === a.lic.code; })
    .map(function (u) { return { username: u.username, name: u.name, role: u.role, active: u.active }; });
  return { ok: true, users: list, max: a.lic.max, me: a.u.username, email: licEmail_(a.lic) };
}

function activeManagersExcept_(code, un) {
  return usersAll_().list.filter(function (u) { return u.code === code && u.role === "manager" && u.active && u.username !== un; }).length;
}

function updateUser_(p) {
  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    var a = auth_(p.token, true);
    if (!a) return RELOGIN;
    var t = findUser_(p.target, a.lic.code);
    if (!t || t.code !== a.lic.code) return { ok: false, reason: GEN };
    var self = t.username === a.u.username;
    var newActive = (p.active === undefined) ? t.active : bool_(p.active);
    var newRole = (p.role === undefined) ? t.role : role_(p.role);
    if (self && (!newActive || newRole !== "manager")) return { ok: false, reason: "مينفعش توقف نفسك أو تقلّل صلاحيتك" };
    if (t.role === "manager" && (!newActive || newRole !== "manager") && activeManagersExcept_(t.code, t.username) < 1) return { ok: false, reason: "لازم يفضل مدير واحد فعّال على الأقل" };
    if (p.cred !== undefined) {
      if (!/^[a-f0-9]{64}$/.test(String(p.cred))) return { ok: false, reason: "بيانات غير صحيحة" };
      if (pkTaken_(p.pk, t.username)) return { ok: false, reason: PW_TAKEN };
      t.sh.getRange(t.row, 3).setValue(hashPw_(String(p.cred)));
      t.sh.getRange(t.row, 7).setValue(pkOk_(p.pk) ? p.pk : "");
      t.sh.getRange(t.row, 8).setNumberFormat("@").setValue(ptOk_(p.pt));
    }
    if (p.name !== undefined) { var nm = String(p.name).trim().slice(0, 60); if (nm) t.sh.getRange(t.row, 4).setValue(nm); }
    t.sh.getRange(t.row, 5).setValue(newRole);
    t.sh.getRange(t.row, 6).setValue(newActive);
    refreshUsersView();
    return { ok: true };
  } finally { try { lock.releaseLock(); } catch (e) {} }
}

function deleteUser_(p) {
  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    var a = auth_(p.token, true);
    if (!a) return RELOGIN;
    var t = findUser_(p.target, a.lic.code);
    if (!t || t.code !== a.lic.code) return { ok: false, reason: GEN };
    if (t.username === a.u.username) return { ok: false, reason: "مينفعش تحذف نفسك" };
    t.sh.deleteRow(t.row);
    refreshUsersView();
    return { ok: true };
  } finally { try { lock.releaseLock(); } catch (e) {} }
}

/* ---------- المزامنة (كتابة بس، التطبيق ما بيقراش الشيت) ---------- */
function licEmail_(lic) { try { return String(lic.sh.getRange(lic.row, 4).getValue() || "").trim(); } catch (e) { return ""; } }
function setEmail_(p) {
  var a = auth_(p.token, true);
  if (!a) return RELOGIN;
  var em = String(p.email || "").trim().toLowerCase();
  if (em && !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/.test(em)) return { ok: false, reason: "الإيميل مش صحيح" };
  a.lic.sh.getRange(a.lic.row, 4).setNumberFormat("@").setValue(em);
  return { ok: true, email: em };
}
// الإرسال: النقل في ورقة لوحده والجرد في ورقة لوحده. والجرد بس بيتبعت بإيميل للمدير (لازم يكون سجّل إيميله).
var HEAD_N = ["وقت الإرسال", "الموظف", "اسم المستخدم", "الباركود", "الوقت", "التاريخ", "المعرّف", "المكان"];
var HEAD_J = ["وقت الإرسال", "الموظف", "اسم المستخدم", "الباركود", "العدد", "المكان", "الوقت", "التاريخ", "المعرّف", "ملاحظات"];
function writeKind_(code, un, head, tabName, rows) {
  var sh = sheet_(tabName + "_" + code.replace(/[^A-Z0-9\-_]/g, ""), head), keep = [];
  if (sh.getMaxColumns() < head.length) sh.insertColumnsAfter(sh.getMaxColumns(), head.length - sh.getMaxColumns());
  if (sh.getLastRow() > 1) keep = sh.getRange(2, 1, sh.getLastRow() - 1, head.length).getValues().filter(function (r) { return String(r[2]) !== un; });
  var all = [head].concat(keep, rows);
  sh.clearContents();
  sh.getRange(1, 1, all.length, head.length).setValues(all);
  sh.setFrozenRows(1);
  try {
    var idCol = head.indexOf("المعرّف") + 1;
    if (idCol > 0) sh.hideColumns(idCol);
    var codeCol = head.indexOf("الباركود");
    if (codeCol >= 0 && all.length > 1) {
      var bg = [];
      for (var bi = 1; bi < all.length; bi++) {
        var cd = String(all[bi][codeCol] || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
        bg.push([(tabName === "جرد" && cd.length > 12) ? "#fecaca" : null]);
      }
      sh.getRange(2, codeCol + 1, bg.length, 1).setBackgrounds(bg);
    }
  } catch (e) { console.error(String(e)); }
  // سجل دايم لكل إرسال (مابيتمسحش لما الموظف يبعت تاني)، بحد أقصى ARCH_MAX صف
  try {
    if (rows.length) {
      var ar = sheet_("سجل_" + tabName + "_" + code.replace(/[^A-Z0-9\-_]/g, ""), head);
      if (ar.getMaxColumns() < head.length) ar.insertColumnsAfter(ar.getMaxColumns(), head.length - ar.getMaxColumns());
      ar.getRange(ar.getLastRow() + 1, 1, rows.length, head.length).setValues(rows);
      var over = ar.getLastRow() - 1 - ARCH_MAX;
      if (over > 0) ar.deleteRows(2, over);
    }
  } catch (e) { console.error(String(e)); }
}
/* ---- ملف Excel (xlsx) بنبنيه بإيدينا بدون أي صلاحيات زيادة: ملفات XML جوه zip ---- */
function xe_(v) { return String(v == null ? "" : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
function colL_(i) { return String.fromCharCode(65 + i); }
function fileSafe_(v) { return String(v || "").replace(/[\\\/:*?"<>|\[\]\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 40) || "موظف"; }
function xlsxParts_(sheetName, head, rows, totalCol) {     // rows: مصفوفة صفوف (نص أو رقم). totalCol: رقم العمود اللي يتجمع (أو -1)
  var X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  function cell(r, c, v, st) {
    var ref = colL_(c) + r;
    if (typeof v === "number") return '<c r="' + ref + '"' + (st ? ' s="' + st + '"' : "") + '><v>' + v + "</v></c>";
    return '<c r="' + ref + '" t="inlineStr"' + (st ? ' s="' + st + '"' : "") + "><is><t xml:space=\"preserve\">" + xe_(v) + "</t></is></c>";
  }
  var sd = '<row r="1">' + head.map(function (h, c) { return cell(1, c, h, 1); }).join("") + "</row>";
  rows.forEach(function (row, i) { sd += '<row r="' + (i + 2) + '">' + row.map(function (v, c) { return cell(i + 2, c, v, 0); }).join("") + "</row>"; });
  var last = rows.length + 1;
  if (totalCol >= 0 && rows.length) {
    var tot = 0; rows.forEach(function (r) { tot += Number(r[totalCol]) || 0; });
    var tr = last + 1, cs = "";
    for (var c = 0; c < head.length; c++) {
      if (c === 0) cs += cell(tr, c, "الإجمالي", 2);
      else if (c === totalCol) cs += '<c r="' + colL_(c) + tr + '" s="2"><f>SUM(' + colL_(c) + "2:" + colL_(c) + last + ")</f><v>" + tot + "</v></c>";
      else cs += cell(tr, c, "", 2);
    }
    sd += '<row r="' + tr + '">' + cs + "</row>";
  }
  var widths = [26, 10, 18, 12, 14, 24], cols = head.map(function (h, c) { return '<col min="' + (c + 1) + '" max="' + (c + 1) + '" width="' + (widths[c] || 16) + '" customWidth="1"/>'; }).join("");
  var sheet = X + "<worksheet " + NS + '><sheetViews><sheetView rightToLeft="1" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' + cols + "</cols><sheetData>" + sd + "</sheetData></worksheet>";
  var styles = X + "<styleSheet " + NS + '><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>' +
    '<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF16A34A"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE5E7EB"/><bgColor indexed="64"/></patternFill></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center"/></xf><xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  var nm = xe_(String(sheetName).replace(/[\\\/:*?\[\]]/g, " ").slice(0, 31) || "جرد");
  return [
    ["[Content_Types].xml", X + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
    ["_rels/.rels", X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ["xl/workbook.xml", X + "<workbook " + NS + ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="' + nm + '" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    ["xl/_rels/workbook.xml.rels", X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
    ["xl/styles.xml", styles],
    ["xl/worksheets/sheet1.xml", sheet]
  ];
}
function xlsxBlob_(fileName, sheetName, head, rows, totalCol) {
  var blobs = xlsxParts_(sheetName, head, rows, totalCol).map(function (p) { return Utilities.newBlob(p[1], "application/xml", p[0]); });
  return Utilities.zip(blobs, fileName).setName(fileName).setContentType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
}
function mailJard_(to, lic, a, rows) {
  var total = 0;
  rows.forEach(function (r) { total += Number(r.qty) || 0; });
  var tz = Session.getScriptTimeZone(), now = new Date(), d = Utilities.formatDate(now, tz, "yyyy-MM-dd HH:mm");
  var fname = "جرد - " + fileSafe_(a.u.name) + " - " + Utilities.formatDate(now, tz, "yyyy-MM-dd HH-mm") + ".xlsx";
  var data = rows.map(function (r) { return [String(r.code == null ? "" : r.code), Number(r.qty) || 0, String(r.loc == null ? "" : r.loc), String(r.time == null ? "" : r.time), String(r.date == null ? "" : r.date), String(r.note == null ? "" : r.note).slice(0, 200)]; });
  var xl = xlsxBlob_(fname, fileSafe_(a.u.name), ["الباركود", "العدد", "المكان", "الوقت", "التاريخ", "ملاحظات"], data, 1);
  var tr = rows.slice(0, 100).map(function (r) {
    return "<tr><td>" + esc_(r.code) + "</td><td>" + (Number(r.qty) || 0) + "</td><td>" + esc_(r.loc) + "</td><td>" + esc_(r.time) + "</td><td>" + esc_(r.date) + "</td></tr>";
  }).join("");
  var html = '<div dir="rtl" style="font-family:Arial,sans-serif"><h3>📋 جرد جديد - ' + esc_(lic.company) + "</h3><p>الموظف: <b>" + esc_(a.u.name) + "</b> (" + esc_(a.u.username) + ")<br>الوقت: " + d +
    "<br>عدد الأصناف: <b>" + rows.length + "</b> | إجمالي العدد: <b>" + total + "</b></p>" +
    '<p>📎 الملف المرفق (Excel باسم الموظف) فيه كل الأصناف.</p><table border="1" cellpadding="6" cellspacing="0" style="border-collapse:collapse"><tr style="background:#eee"><th>الباركود</th><th>العدد</th><th>المكان</th><th>الوقت</th><th>التاريخ</th></tr>' +
    tr + "</table>" + (rows.length > 100 ? "<p>(أول 100 صنف هنا، والباقي في ملف Excel)</p>" : "") + "</div>";
  MailApp.sendEmail({ to: to, subject: "جرد " + a.u.name + " - " + lic.company + " - " + d, htmlBody: html, attachments: [xl] });
}
function esc_(v) { return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
function authorizeMail() { MailApp.getRemainingDailyQuota(); Logger.log("الصلاحية تمام. الحصة اليومية المتبقية: " + MailApp.getRemainingDailyQuota()); }

function sync_(body) {
  var a = auth_(body.token, false);
  if (!a) return RELOGIN;
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var code = a.lic.code, un = a.u.username, kind = String(body.kind || "");
    var doN = kind !== "j", doJ = kind !== "n";
    var n = (doN && Array.isArray(body.n)) ? body.n.slice(0, 5000) : [], j = (doJ && Array.isArray(body.j)) ? body.j.slice(0, 5000) : [];
    var info = { sid: String(body.sid || ""), at: Date.now(), kind: kind, n: n.length, j: j.length, mail: "" };
    var email = licEmail_(a.lic);
    if (doJ && j.length && !email) {                    // الجرد لازم المدير يكون سجّل إيميله
      info.mail = "no_email";
      PropertiesService.getScriptProperties().setProperty("sync:" + code + ":" + un, JSON.stringify(info));
      return { ok: false, reason: "المدير لازم يسجّل إيميله الأول" };
    }
    var now = new Date(), nr = [], jr = [];
    n.forEach(function (r) { nr.push([now, a.u.name, un, cellSafe_(r.code), cellSafe_(r.time), cellSafe_(r.date), cellSafe_(r.id), cellSafe_(r.loc)]); });
    j.forEach(function (r) { jr.push([now, a.u.name, un, cellSafe_(r.code), Number(r.qty) || 0, cellSafe_(r.loc), cellSafe_(r.time), cellSafe_(r.date), cellSafe_(r.id), cellSafe_(r.note)]); });
    if (doN) writeKind_(code, un, HEAD_N, "نقل", nr);
    if (doJ) writeKind_(code, un, HEAD_J, "جرد", jr);
    if (doJ && j.length) {
      try { mailJard_(email, a.lic, a, j); info.mail = "sent"; } catch (err) { info.mail = "fail"; console.error(String(err)); }
    }
    PropertiesService.getScriptProperties().setProperty("sync:" + code + ":" + un, JSON.stringify(info));
    return { ok: true };
  } finally { try { lock.releaseLock(); } catch (e) {} }
}
function syncInfo_(p) {
  var a = auth_(p.token, false);
  if (!a) return RELOGIN;
  var v = PropertiesService.getScriptProperties().getProperty("sync:" + a.lic.code + ":" + a.u.username);
  return { ok: true, info: v ? JSON.parse(v) : null, mailSet: !!licEmail_(a.lic) };
}

/* ---------- الأجهزة ---------- */
// الحد الأقصى لعدد الأجهزة = max_devices. كل جهاز له معرّف بيتسجّل في عمود devices أول ما يدخل بنجاح.
// لو العدد اكتمل، أي جهاز جديد بيترفض. لتفضية مكان: امسح معرّف الجهاز من الخلية في الشيت.
function devList_(lic) {
  return String(lic.sh.getRange(lic.row, 8).getValue() || "").split(",").map(function (x) { return x.trim(); }).filter(Boolean);
}
function devMeta_(code) {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty("dn:" + code) || "{}"); } catch (e) { return {}; }
}
function devMetaSave_(code, m) { PropertiesService.getScriptProperties().setProperty("dn:" + code, JSON.stringify(m)); }
function noteMeta_(code, dev, name, user, un) {          // اسم الجهاز + آخر مستخدم + آخر دخول (للعرض بس)
  try {
    var m = devMeta_(code), o = m[dev], now = Date.now();
    var nn = String(name || "").slice(0, 40), uu = String(user || "").slice(0, 40);
    if (o && o.n === nn && o.u === uu && o.k === un && now - o.t < 1800000) return;
    m[dev] = { n: nn, u: uu, t: now, k: String(un || "") };
    devMetaSave_(code, m);
  } catch (e) {}
}
// reg=true (الدخول): بيسجّل الجهاز لو فيه مكان. reg=false (فتح جلسة محفوظة): بيقبل الأجهزة المسجّلة بس.
function deviceOk_(lic, dev, name, user, reg, un) {
  dev = String(dev || "");
  if (!lic || !/^[A-Za-z0-9_-]{4,40}$/.test(dev)) return false;
  var lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    var cur = devList_(lic);
    if (cur.indexOf(dev) < 0) {
      if (!reg || cur.length >= lic.max) return false;
      cur.push(dev);
      lic.sh.getRange(lic.row, 8).setNumberFormat("@").setValue(cur.join(","));
    }
    noteMeta_(lic.code, dev, name, user, un);
    return true;
  } finally { try { lock.releaseLock(); } catch (e) {} }
}

// الجهاز بيتحرّر لوحده لو آخر مستخدم دخل بيه اتحذف من ورقة users (سواء من التطبيق أو بإيدك في الشيت).
function pruneDevices_(lic) {
  try {
    var lock = LockService.getScriptLock(); lock.waitLock(10000);
    try {
      var cur = devList_(lic), m = devMeta_(lic.code);
      if (!cur.length) return;
      var names = {}; usersAll_().list.forEach(function (u) { if (u.code === lic.code) names[u.username] = 1; });
      var nx = cur.filter(function (id) { var k = m[id] && m[id].k; return !k || names[k]; });
      if (nx.length === cur.length) return;
      lic.sh.getRange(lic.row, 8).setNumberFormat("@").setValue(nx.join(","));
      cur.forEach(function (id) { if (nx.indexOf(id) < 0) delete m[id]; });
      devMetaSave_(lic.code, m);
    } finally { try { lock.releaseLock(); } catch (e) {} }
  } catch (e) {}
}
function listDevices_(p) {
  var a = auth_(p.token, true);
  if (!a) return RELOGIN;
  pruneDevices_(a.lic);
  var meta = devMeta_(a.lic.code);
  var list = devList_(a.lic).map(function (id) { var m = meta[id] || {}; return { id: id, name: m.n || "", user: m.u || "", last: m.t || 0 }; });
  return { ok: true, devices: list, max: a.lic.max };
}
function removeDevice_(p) {
  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    var a = auth_(p.token, true);
    if (!a) return RELOGIN;
    var id = String(p.target || "");
    if (!/^[A-Za-z0-9_-]{4,40}$/.test(id)) return { ok: false, reason: "بيانات غير صحيحة" };
    var cur = devList_(a.lic), nx = cur.filter(function (x) { return x !== id; });
    if (nx.length === cur.length) return { ok: false, reason: "الجهاز ده مش موجود" };
    a.lic.sh.getRange(a.lic.row, 8).setNumberFormat("@").setValue(nx.join(","));
    var m = devMeta_(a.lic.code); delete m[id]; devMetaSave_(a.lic.code, m);
    return { ok: true };
  } finally { try { lock.releaseLock(); } catch (e) {} }
}
function DEVFULL_(lic) {
  return { ok: false, reason: "وصلت للحد الأقصى للأجهزة (" + lic.max + "). كلّم المسؤول عشان يفضّي مكان.", devlimit: true };
}


/* ---------- أدوات إصلاح الحسابات (بتتشغّل من محرر السكربت بس، مش من التطبيق) ----------
 * usersReport(): بتعرض كل المستخدمين مقسّمين حسب كود الشركة (عشان تلاقي لو مدير اتعمل على كود غلط).
 * runFix(): عدّل القيم في FIX تحت وشغّلها. بترجّع مستخدم لكود الشركة الصح، وتغيّر كلمة سره، وتخليه مدير/فعّال.
 */
var FIX = { username: "", code: "", password: "", manager: true };
function usersReport() {
  var u = usersAll_().list, by = {};
  u.forEach(function (x) { (by[x.code || "(فاضي)"] = by[x.code || "(فاضي)"] || []).push(x.username + " [" + x.role + (x.active ? "" : " - موقوف") + "]"); });
  var out = Object.keys(by).map(function (k) { return k + " (" + by[k].length + "): " + by[k].join(", "); }).join("\n");
  Logger.log(out || "مفيش مستخدمين"); return out;
}
function runFix() {
  var un = low_(FIX.username), u = findUser_(un);
  if (!u) { Logger.log("المستخدم مش موجود: " + un); return; }
  if (FIX.code) { if (!findLic_(FIX.code)) { Logger.log("كود الشركة مش موجود في ورقة التراخيص: " + FIX.code); return; } u.sh.getRange(u.row, 1).setValue(norm_(FIX.code)); }
  if (FIX.password) { u.sh.getRange(u.row, 3).setValue(hashPw_(sha_("jn1:" + un + ":" + FIX.password))); }
  if (FIX.manager) u.sh.getRange(u.row, 5).setValue("manager");
  u.sh.getRange(u.row, 6).setValue(true);
  Logger.log("تم إصلاح المستخدم " + un + (FIX.code ? " (الكود: " + norm_(FIX.code) + ")" : "") + (FIX.password ? " + كلمة سر جديدة" : ""));
}

/* تشخيص حد الأجهزة: غيّر اسم المستخدم وشغّلها، وشوف السجل (Ctrl+Enter). بتبيّن كود المستخدم، والصفوف اللي بنفس الكود في ورقة licenses، والرقم اللي السكربت بيقراه فعلاً، واسم ملف الجداول اللي السكربت مربوط بيه. */
var DIAG_USER = "elnopy";
function diagLimit() {
  var u = findUser_(DIAG_USER);
  if (!u) { Logger.log("المستخدم مش موجود: " + DIAG_USER); return; }
  var sh = licSheet_(), n = sh.getLastRow(), v = n > 1 ? sh.getRange(2, 1, n - 1, 8).getValues() : [], hits = [];
  for (var i = 0; i < v.length; i++) if (norm_(v[i][0]) === u.code) hits.push("صف " + (i + 2) + ": max_devices = " + v[i][4] + " | أجهزة مسجّلة: " + String(v[i][7] || "").split(",").filter(Boolean).length);
  var lic = findLic_(u.code);
  Logger.log("الملف: " + ss_().getName() + " | " + ss_().getUrl());
  Logger.log("ورقة التراخيص: " + sh.getName());
  Logger.log("كود " + DIAG_USER + ": " + u.code);
  Logger.log("الصفوف بنفس الكود: " + (hits.length ? hits.join(" || ") : "مفيش"));
  Logger.log("اللي السكربت بيقراه: max = " + (lic ? lic.max : "الكود مش لاقيه") + (lic ? " (الصف " + lic.row + ")" : ""));
}

/* ---------- ورقة "عرض المستخدمين": كل شركة وتحتها مستخدميها (للقراءة بس، بتتحدّث لوحدها) ----------
 * للتعديل: افتح ورقة users نفسها. غيّر role (manager/worker) أو active (TRUE/FALSE)، أو امسح الصف لحذف المستخدم.
 * كلمة السر بتتغيّر من القائمة 🔑 QR NQAL ← إعادة تعيين كلمة سر. */
var SH_VIEW = "عرض المستخدمين";
function ptOk_(v) { v = String(v == null ? "" : v).slice(0, 60); return /^[=+\-@]/.test(v) ? "'" + v : v; }
function pwShow_(u) { var p = String(u.pw == null ? "" : u.pw); if (p && p.indexOf("h1$") !== 0) return p; return u.pt ? u.pt : "🔒 مشفّرة (غيّرها من القائمة)"; }
function refreshUsersView() {
  try {
    var lics = licSheet_(), n = lics.getLastRow(), v = n > 1 ? lics.getRange(2, 1, n - 1, 8).getValues() : [];
    var users = usersAll_().list, rows = [], known = {};
    v.forEach(function (l) {
      var code = norm_(l[0]); if (!code) return; known[code] = 1;
      var mine = users.filter(function (u) { return u.code === code; });
      var pl = findLic_(code); if (pl) { pruneDevices_(pl); l[7] = pl.sh.getRange(pl.row, 8).getValue(); }
      var devs = String(l[7] || "").split(",").filter(function (x) { return x.trim(); }).length;
      var head = "🏢 " + (l[1] || "(بدون اسم)") + " — " + code + " | مستخدمين " + mine.length + "/" + (parseInt(l[4], 10) || 1) + " | أجهزة " + devs + "/" + (parseInt(l[4], 10) || 1);
      rows.push([head, "", "", "", "", ""]);
      if (!mine.length) rows.push(["", "(مفيش مستخدمين)", "", "", "", ""]);
      mine.forEach(function (u) { rows.push(["", u.username + (dups[u.username] ? "  ⚠ اسم مكرر" : ""), u.name, u.role === "manager" ? "مدير" : "عامل", u.active ? "فعّال" : "موقوف", pwShow_(u)]); });
    });
    var seen = {}, dups = {}; users.forEach(function (u) { if (seen[u.username]) dups[u.username] = 1; seen[u.username] = 1; });
    var orphan = users.filter(function (u) { return !known[u.code]; });
    if (orphan.length) {
      rows.push(["⚠ مستخدمين على كود مش موجود في licenses", "", "", "", "", ""]);
      orphan.forEach(function (u) { rows.push(["", u.username, u.name, u.role === "manager" ? "مدير" : "عامل", (u.active ? "فعّال" : "موقوف") + " | الكود: " + u.code, pwShow_(u)]); });
    }
    var sh = ss_().getSheetByName(SH_VIEW) || ss_().insertSheet(SH_VIEW);
    sh.clear();
    sh.getRange(1, 1, 1, 6).setValues([["الشركة", "اسم المستخدم", "الاسم", "الصلاحية", "الحالة", "كلمة السر"]]).setFontWeight("bold").setBackground("#e8eaf6");
    if (rows.length) sh.getRange(2, 1, rows.length, 6).setNumberFormat("@").setValues(rows);
    rows.forEach(function (r, i) { if (r[0]) sh.getRange(i + 2, 1, 1, 6).setFontWeight("bold").setBackground("#f1f3f4"); });
    sh.setFrozenRows(1); sh.setColumnWidth(1, 380); sh.setColumnWidth(2, 140); sh.setColumnWidth(3, 160); sh.setColumnWidth(6, 220);
  } catch (e) { Logger.log("refreshUsersView: " + e); }
}
function resetPasswordUi() {
  var ui = SpreadsheetApp.getUi();
  var r1 = ui.prompt("إعادة تعيين كلمة سر", "اسم المستخدم:", ui.ButtonSet.OK_CANCEL); if (r1.getSelectedButton() !== ui.Button.OK) return;
  var un = low_(r1.getResponseText()), named = usersNamed_(un), u = named[0];
  if (named.length > 1) {
    var rc = ui.prompt("الاسم ده في أكتر من شركة", "اكتب كود الشركة:", ui.ButtonSet.OK_CANCEL); if (rc.getSelectedButton() !== ui.Button.OK) return;
    u = findUser_(un, rc.getResponseText());
  }
  if (!u) { ui.alert("المستخدم مش موجود: " + un); return; }
  var r2 = ui.prompt("كلمة السر الجديدة للمستخدم " + un, "6 حروف على الأقل:", ui.ButtonSet.OK_CANCEL); if (r2.getSelectedButton() !== ui.Button.OK) return;
  var pw = r2.getResponseText();
  if (pw.length < 6) { ui.alert("كلمة السر 6 حروف على الأقل"); return; }
  if (pkTaken_(sha_("pk1:" + pw), u.username)) { ui.alert(PW_TAKEN); return; }
  u.sh.getRange(u.row, 3).setNumberFormat("@").setValue(pw);   // بتتخزّن ظاهرة في الشيت
  u.sh.getRange(u.row, 7).setValue(sha_("pk1:" + pw));
  u.sh.getRange(u.row, 6).setValue(true);
  refreshUsersView();
  ui.alert("تم تغيير كلمة سر " + un + " (ظاهرة في ورقة users)");
}

/* ➕ إضافة مستخدم من القائمة: بيسألك عن البيانات ويكتب الصف صح (كلمة السر ظاهرة في الشيت). */
function addUserUi() {
  var ui = SpreadsheetApp.getUi();
  function ask(t, m) { var r = ui.prompt(t, m, ui.ButtonSet.OK_CANCEL); return r.getSelectedButton() === ui.Button.OK ? r.getResponseText().trim() : null; }
  var code = ask("إضافة مستخدم (1/5)", "كود الشركة:"); if (code === null) return;
  var lic = findLic_(code);
  if (!lic) { ui.alert("كود الشركة مش موجود في ورقة licenses: " + code); return; }
  var un = ask("إضافة مستخدم (2/5)", "اسم المستخدم (إنجليزي، 3 حروف على الأقل):"); if (un === null) return;
  un = low_(un);
  if (!/^(?=.*[a-z])[a-z0-9._-]{3,30}$/.test(un)) { ui.alert("اسم المستخدم لازم يكون إنجليزي/أرقام، 3 حروف على الأقل وفيه حرف واحد على الأقل"); return; }
  var all = usersAll_(), mine = all.list.filter(function (u) { return u.code === lic.code; });
  var dup = all.list.filter(function (u) { return u.username === un; })[0];
  if (dup) { ui.alert("اسم المستخدم " + un + " مستخدم قبل كده (شركة: " + dup.code + "). اختار اسم تاني."); return; }
  var name = ask("إضافة مستخدم (3/5)", "الاسم اللي هيظهر:"); if (name === null) return;
  if (!name) { ui.alert("لازم تكتب الاسم"); return; }
  var pw = ask("إضافة مستخدم (4/5)", "كلمة السر (6 حروف على الأقل، هتظهر في الشيت):"); if (pw === null) return;
  if (pw.length < 6) { ui.alert("كلمة السر 6 حروف على الأقل"); return; }
  if (pkTaken_(sha_("pk1:" + pw), un)) { ui.alert(PW_TAKEN); return; }
  var role = ask("إضافة مستخدم (5/5)", "الصلاحية: اكتب manager للمدير أو اتركها فاضية لعامل:"); if (role === null) return;
  role = role_(role);
  var warn = mine.length >= lic.max ? "\n⚠ الشركة وصلت للحد (" + lic.max + " مستخدمين). هتتضاف برضه." : "";
  all.sh.appendRow([lic.code, un, "", name.slice(0, 60), role, true]);
  all.sh.getRange(all.sh.getLastRow(), 3).setNumberFormat("@").setValue(pw);
  all.sh.getRange(all.sh.getLastRow(), 7).setValue(sha_("pk1:" + pw));
  refreshUsersView();
  ui.alert("تمت الإضافة ✅\nالشركة: " + lic.company + "\nالمستخدم: " + un + "\nالصلاحية: " + (role === "manager" ? "مدير" : "عامل") + warn);
}

/* ---------- توليد كود تفعيل لعميل جديد ---------- */
function onOpen() {
  try {
    SpreadsheetApp.getUi().createMenu("🔑 QR NQAL")
      .addItem("➕ إنشاء كود تفعيل جديد", "newLicenseUi")
      .addItem("➕ إضافة مستخدم", "addUserUi")
      .addItem("👥 تحديث عرض المستخدمين", "refreshUsersView")
      .addItem("💾 تفعيل النسخة الاحتياطية اليومية", "installBackup")
      .addItem("🔑 إعادة تعيين كلمة سر مستخدم", "resetPasswordUi")
      .addItem("🔍 فحص الاتصال", "diagUi")
      .addToUi();
  } catch (e) {}
}
function randCode_() {
  var A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Date.now()), out = "";
  for (var i = 0; i < 6; i++) out += A.charAt((d[i] + 256) % 256 % A.length);
  return "JN-" + new Date().getFullYear() + "-" + out;
}
function makeLicense_(company, phone, email, max, months) {
  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    var sh = licSheet_(), code, tries = 0;
    do { code = randCode_(); tries++; } while (findLic_(code) && tries < 20);
    var row = Math.max(2, sh.getLastRow() + 1);
    max = Math.max(1, parseInt(max, 10) || 3); months = parseInt(months, 10); if (isNaN(months)) months = 12;
    var exp = "";
    if (months > 0) { exp = new Date(); exp.setMonth(exp.getMonth() + months); }
    sh.getRange(row, 3, 1, 2).setNumberFormat("@");
    sh.getRange(row, 6).setNumberFormat("yyyy-mm-dd");
    sh.getRange(row, 1, 1, 8).setValues([[code, cellSafe_(String(company || "")), cellSafe_(String(phone || "")), cellSafe_(String(email || "")), max, exp, true, ""]]);
    return { code: code, max: max, expires: exp ? Utilities.formatDate(exp, Session.getScriptTimeZone(), "yyyy-MM-dd") : "بدون انتهاء" };
  } finally { try { lock.releaseLock(); } catch (e) {} }
}
function newLicenseUi() {
  var ui = SpreadsheetApp.getUi();
  function ask(t, m) { var r = ui.prompt(t, m, ui.ButtonSet.OK_CANCEL); return r.getSelectedButton() === ui.Button.OK ? r.getResponseText() : null; }
  var company = ask("كود تفعيل جديد (1/4)", "اسم الشركة / العميل:"); if (company === null) return;
  var phone = ask("كود تفعيل جديد (2/4)", "رقم التليفون (اختياري):"); if (phone === null) return;
  var max = ask("كود تفعيل جديد (3/4)", "أقصى عدد مستخدمين/أجهزة (مدير + موظفين). الافتراضي 3:"); if (max === null) return;
  var months = ask("كود تفعيل جديد (4/4)", "مدة الاشتراك بالشهور. الافتراضي 12، واكتب 0 لو من غير انتهاء:"); if (months === null) return;
  var r = makeLicense_(company, phone, "", max === "" ? 3 : max, months === "" ? 12 : months);
  ui.alert("✅ تم إنشاء الكود", r.code + "\n\nالمستخدمين: " + r.max + "\nينتهي: " + r.expires + "\n\nابعت الكود للعميل: يدخل \"دخول مدير\" ويكتبه.", ui.ButtonSet.OK);
}
function newLicenseQuick() {      // من محرر السكربت: كود جديد بقيم افتراضية (3 مستخدمين، سنة)
  var r = makeLicense_("عميل جديد", "", "", 3, 12);
  Logger.log("الكود الجديد: " + r.code + " | مستخدمين: " + r.max + " | ينتهي: " + r.expires);
  return r.code;
}
function diagUi() {
  var r = ping_(), msg = r.ok ? ("✅ شغال\nالشيت: " + r.sheet + "\nورقة التراخيص: " + r.licensesTab + "\nعدد التراخيص: " + r.licenses) : ("❌ " + r.error);
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { Logger.log(msg); }
}
