/**
 * QR NQAL v7 - نظام التفعيل والمستخدمين (Apps Script)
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
 *     max_devices = أقصى عدد مستخدمين للشركة (مدير + موظفين، يعني 3 = مدير + 2 موظف).
 *     devices     = بيتملا لوحده بمعرّفات الأجهزة اللي دخلت بالكود (للمتابعة بس).
 *   users:    code | username | password | name | role | active   (بتتملا من التطبيق)
 *
 * أمان: الباسورد مُشفّر، التوكن موقّع، 5 محاولات غلط = قفل 10 دقايق، والأكواد الجديدة عشوائية.
 */
var SH_LIC = "licenses", SH_USR = "users";
var LIC_HEAD = ["code", "company", "phone", "email", "max_devices", "expires", "active", "devices"];
var USR_HEAD = ["code", "username", "password", "name", "role", "active"];
var GEN = "تواصل مع المسؤول";
var TOKEN_DAYS = 30, MAX_FAILS = 5, LOCK_SEC = 600;
var VERSION = "7";
var SHEET_ID = "1HG0AsZT61zC8tDNTyrM8es1nbnYjJTMrunWkUbcCPvI";   // بيتستخدم بس لو السكربت مش مربوط بالشيت

function setup() { licSheet_(); sheet_(SH_USR, USR_HEAD); }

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
      case "create_user": r = createUser_(p); break;
      case "session":     r = session_(p); break;
      case "list_users":  r = listUsers_(p); break;
      case "update_user": r = updateUser_(p); break;
      case "delete_user": r = deleteUser_(p); break;
      case "sync_info":   r = syncInfo_(p); break;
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
  if (n >= 2) {
    var v = sh.getRange(2, 1, n - 1, 6).getValues();
    for (var i = 0; i < v.length; i++) {
      out.push({ sh: sh, row: i + 2, code: norm_(v[i][0]), username: low_(v[i][1]), pw: v[i][2], name: String(v[i][3] || ""), role: role_(v[i][4]), active: bool_(v[i][5]) });
    }
  }
  return { sh: sh, list: out };
}
function findUser_(un) {
  un = low_(un); if (!un) return null;
  var l = usersAll_().list;
  for (var i = 0; i < l.length; i++) if (l[i].username === un) return l[i];
  return null;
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
  var u = findUser_(pay.u);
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
  return { ok: true, company: lic.company, hasManager: mine.some(function (u) { return u.role === "manager"; }), users: mine.length, max: lic.max };
}

function login_(p) {
  var un = low_(p.username), cred = String(p.cred || "");
  if (!un || !/^[a-f0-9]{64}$/.test(cred)) return { ok: false, reason: GEN };
  var k = "f:" + un;
  if (failCount_(k) >= MAX_FAILS) return { ok: false, reason: GEN };
  var u = findUser_(un);
  if (!u || !u.active || !checkPw_(u, cred)) { addFail_(k, LOCK_SEC); return { ok: false, reason: GEN }; }
  var lic = findLic_(u.code);
  if (!licOk_(lic)) return { ok: false, reason: GEN };
  clearFail_(k);
  noteDevice_(lic, p.device);
  if (String(u.pw).indexOf("h1$") !== 0) u.sh.getRange(u.row, 3).setValue(hashPw_(cred));   // ترقية الباسورد القديم
  return sessionOut_(u, lic);
}

function session_(p) {
  var a = auth_(p.token, false);
  return a ? sessionOut_(a.u, a.lic) : RELOGIN;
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
    if (all.list.some(function (u) { return u.username === un; })) return { ok: false, reason: "اسم المستخدم مستخدم، اختار غيره" };
    var used = all.list.filter(function (u) { return u.code === code; }).length;
    if (used >= lic.max) return { ok: false, reason: "وصلت للحد الأقصى (" + lic.max + " مستخدمين)" };
    all.sh.appendRow([code, un, hashPw_(cred), name, role, true]);
    var nu = { username: un, name: name, role: role, code: code };
    if (bootstrap) noteDevice_(lic, p.device);
    return bootstrap ? sessionOut_(nu, lic) : { ok: true, user: { username: un, name: name, role: role } };
  } finally { try { lock.releaseLock(); } catch (e) {} }
}

function listUsers_(p) {
  var a = auth_(p.token, true);
  if (!a) return RELOGIN;
  var list = usersAll_().list.filter(function (u) { return u.code === a.lic.code; })
    .map(function (u) { return { username: u.username, name: u.name, role: u.role, active: u.active }; });
  return { ok: true, users: list, max: a.lic.max, me: a.u.username };
}

function activeManagersExcept_(code, un) {
  return usersAll_().list.filter(function (u) { return u.code === code && u.role === "manager" && u.active && u.username !== un; }).length;
}

function updateUser_(p) {
  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    var a = auth_(p.token, true);
    if (!a) return RELOGIN;
    var t = findUser_(p.target);
    if (!t || t.code !== a.lic.code) return { ok: false, reason: GEN };
    var self = t.username === a.u.username;
    var newActive = (p.active === undefined) ? t.active : bool_(p.active);
    var newRole = (p.role === undefined) ? t.role : role_(p.role);
    if (self && (!newActive || newRole !== "manager")) return { ok: false, reason: "مينفعش توقف نفسك أو تقلّل صلاحيتك" };
    if (t.role === "manager" && (!newActive || newRole !== "manager") && activeManagersExcept_(t.code, t.username) < 1) return { ok: false, reason: "لازم يفضل مدير واحد فعّال على الأقل" };
    if (p.cred !== undefined) {
      if (!/^[a-f0-9]{64}$/.test(String(p.cred))) return { ok: false, reason: "بيانات غير صحيحة" };
      t.sh.getRange(t.row, 3).setValue(hashPw_(String(p.cred)));
    }
    if (p.name !== undefined) { var nm = String(p.name).trim().slice(0, 60); if (nm) t.sh.getRange(t.row, 4).setValue(nm); }
    t.sh.getRange(t.row, 5).setValue(newRole);
    t.sh.getRange(t.row, 6).setValue(newActive);
    return { ok: true };
  } finally { try { lock.releaseLock(); } catch (e) {} }
}

function deleteUser_(p) {
  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    var a = auth_(p.token, true);
    if (!a) return RELOGIN;
    var t = findUser_(p.target);
    if (!t || t.code !== a.lic.code) return { ok: false, reason: GEN };
    if (t.username === a.u.username) return { ok: false, reason: "مينفعش تحذف نفسك" };
    t.sh.deleteRow(t.row);
    return { ok: true };
  } finally { try { lock.releaseLock(); } catch (e) {} }
}

/* ---------- المزامنة (كتابة بس، التطبيق ما بيقراش الشيت) ---------- */
function sync_(body) {
  var a = auth_(body.token, false);
  if (!a) return RELOGIN;
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var code = a.lic.code, un = a.u.username;
    var n = Array.isArray(body.n) ? body.n.slice(0, 5000) : [], j = Array.isArray(body.j) ? body.j.slice(0, 5000) : [];
    var head = ["وقت الإرسال", "الموظف", "اسم المستخدم", "التطبيق", "الباركود", "العدد", "المكان", "الوقت", "التاريخ", "المعرّف"];
    var sh = sheet_("data_" + code.replace(/[^A-Z0-9\-_]/g, ""), head);
    var keep = [];
    if (sh.getLastRow() > 1) keep = sh.getRange(2, 1, sh.getLastRow() - 1, head.length).getValues().filter(function (r) { return String(r[2]) !== un; });
    var now = new Date(), rows = [];
    n.forEach(function (r) { rows.push([now, a.u.name, un, "نقل", cellSafe_(r.code), "", "", cellSafe_(r.time), cellSafe_(r.date), cellSafe_(r.id)]); });
    j.forEach(function (r) { rows.push([now, a.u.name, un, "جرد", cellSafe_(r.code), Number(r.qty) || 0, cellSafe_(r.loc), cellSafe_(r.time), cellSafe_(r.date), cellSafe_(r.id)]); });
    var all = [head].concat(keep, rows);
    sh.clearContents();
    sh.getRange(1, 1, all.length, head.length).setValues(all);
    sh.setFrozenRows(1);
    PropertiesService.getScriptProperties().setProperty("sync:" + code + ":" + un, JSON.stringify({ sid: String(body.sid || ""), at: Date.now(), n: n.length, j: j.length }));
    return { ok: true };
  } finally { try { lock.releaseLock(); } catch (e) {} }
}
function syncInfo_(p) {
  var a = auth_(p.token, false);
  if (!a) return RELOGIN;
  var v = PropertiesService.getScriptProperties().getProperty("sync:" + a.lic.code + ":" + a.u.username);
  return { ok: true, info: v ? JSON.parse(v) : null };
}

/* ---------- الأجهزة ---------- */
// بنسجّل معرّف كل جهاز دخل بالكود في عمود devices (للمتابعة بس، الحد الفعلي هو max_devices = عدد المستخدمين)
function noteDevice_(lic, dev) {
  dev = String(dev || "");
  if (!lic || !/^[A-Za-z0-9_-]{4,40}$/.test(dev)) return;
  try {
    var cell = lic.sh.getRange(lic.row, 8);
    var cur = String(cell.getValue() || "").split(",").map(function (x) { return x.trim(); }).filter(Boolean);
    if (cur.indexOf(dev) >= 0) return;
    cur.push(dev); if (cur.length > 30) cur = cur.slice(-30);
    cell.setNumberFormat("@").setValue(cur.join(","));
  } catch (e) {}
}

/* ---------- توليد كود تفعيل لعميل جديد ---------- */
function onOpen() {
  try {
    SpreadsheetApp.getUi().createMenu("🔑 QR NQAL")
      .addItem("➕ إنشاء كود تفعيل جديد", "newLicenseUi")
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
