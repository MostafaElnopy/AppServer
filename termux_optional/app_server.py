#!/usr/bin/env python3
"""
سيرفر واحد للتطبيقين (النقل + الجرد) من غير جيت هاب.

الاستخدام:
  python app_server.py          -> HTTPS على الشبكة (بورت 8443)
  python app_server.py local    -> HTTP على localhost (بورت 8000) لـ Termux

الصفحات:
  /      -> التطبيق الموحد (app.html) أو قايمة اختيار لو مش موجود
  /nqal  -> تطبيق النقل  (qr-nqal.html)
  /jard  -> تطبيق الجرد  (jard.html)
"""
import datetime
import http.server
import ipaddress
import os
import socket
import ssl
import subprocess
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
os.chdir(HERE)
PORT = 8443
CERT, KEY, IPF = "cert.pem", "key.pem", "cert.ip"


# المكتبات اللي التطبيق محتاجها - بتتحمل مرة واحدة وبعدها الشغل أوفلاين
LIBS = {
    "exceljs.min.js": [
        "https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js",
        "https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js",
    ],
    "jszip.min.js": [
        "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js",
        "https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js",
    ],
    "html5-qrcode.min.js": [
        "https://cdnjs.cloudflare.com/ajax/libs/html5-qrcode/2.3.8/html5-qrcode.min.js",
        "https://cdn.jsdelivr.net/npm/html5-qrcode@2.3.8/html5-qrcode.min.js",
    ],
}
CDN_PREFIX = {
    "exceljs.min.js": "https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/",
    "jszip.min.js": "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/",
    "html5-qrcode.min.js": "https://cdnjs.cloudflare.com/ajax/libs/html5-qrcode/2.3.8/",
}


def ensure_libs():
    os.makedirs("libs", exist_ok=True)
    for name, urls in LIBS.items():
        path = os.path.join("libs", name)
        if os.path.exists(path) and os.path.getsize(path) > 1000:
            continue
        print(f"بنزّل {name} (مرة واحدة)...")
        for u in urls:
            try:
                data = urllib.request.urlopen(u, timeout=30).read()
                if len(data) > 1000:
                    with open(path, "wb") as f:
                        f.write(data)
                    break
            except Exception:
                continue
        else:
            print(f"  ما قدرتش أنزل {name}. وصّل بالنت وشغّل تاني (مرة واحدة بس).")


def offline_html(page):
    html = open(page, encoding="utf-8").read()
    for name, prefix in CDN_PREFIX.items():
        if os.path.exists(os.path.join("libs", name)):
            html = html.replace(prefix + name, "/libs/" + name)
    return html.encode("utf-8")


ROUTES = {"/nqal": "qr-nqal.html", "/jard": "jard.html"}
HOME = """<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>QR NQAL</title><style>
:root{color-scheme:light dark}
body{margin:0;min-height:100vh;display:flex;flex-direction:column;justify-content:center;gap:14px;
padding:20px;max-width:480px;margin-inline:auto;font-family:system-ui,-apple-system,"Segoe UI",Tahoma,Arial,sans-serif}
h1{font-size:20px;text-align:center;margin:0 0 6px}
a{display:block;text-align:center;text-decoration:none;font-weight:700;font-size:20px;padding:22px;
border-radius:16px;background:#1d6fe0;color:#fff}
a.j{background:#16a34a}
p{text-align:center;font-size:13px;opacity:.7;margin:6px 0 0;line-height:1.7}
</style></head><body>
<h1>اختار التطبيق</h1>
<a href="/nqal">📦 النقل (مسح الباركود)</a>
<a class="j" href="/jard">📋 جرد المخزون</a>
<p>الكاميرا بتشتغل في تبويب واحد بس.<br>قفل تبويب التطبيق التاني قبل ما تفتح الجديد.</p>
</body></html>"""


def check_pages():
    if os.path.exists("app.html"):
        return
    found = [n for n in ROUTES.values() if os.path.exists(n)]
    if not found:
        sys.exit("مش لاقي app.html جنب السكربت.")
    print("تنبيه: app.html مش موجود، هتظهر قايمة اختيار بدالها.")


def lan_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


def make_cert(ip):
    # لو الشهادة موجودة لنفس الـ IP مانعملش جديدة
    if os.path.exists(CERT) and os.path.exists(KEY) and os.path.exists(IPF):
        if open(IPF).read().strip() == ip:
            return True
    try:
        from cryptography import x509
        from cryptography.hazmat.primitives import hashes, serialization
        from cryptography.hazmat.primitives.asymmetric import rsa
        from cryptography.x509.oid import NameOID

        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "qrnqal")])
        now = datetime.datetime.utcnow()
        cert = (
            x509.CertificateBuilder()
            .subject_name(name)
            .issuer_name(name)
            .public_key(key.public_key())
            .serial_number(x509.random_serial_number())
            .not_valid_before(now - datetime.timedelta(days=1))
            .not_valid_after(now + datetime.timedelta(days=825))
            .add_extension(
                x509.SubjectAlternativeName(
                    [
                        x509.IPAddress(ipaddress.ip_address(ip)),
                        x509.IPAddress(ipaddress.ip_address("127.0.0.1")),
                        x509.DNSName("localhost"),
                    ]
                ),
                critical=False,
            )
            .sign(key, hashes.SHA256())
        )
        with open(KEY, "wb") as f:
            f.write(
                key.private_bytes(
                    serialization.Encoding.PEM,
                    serialization.PrivateFormat.TraditionalOpenSSL,
                    serialization.NoEncryption(),
                )
            )
        with open(CERT, "wb") as f:
            f.write(cert.public_bytes(serialization.Encoding.PEM))
    except ImportError:
        try:
            subprocess.run(
                [
                    "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
                    "-keyout", KEY, "-out", CERT, "-days", "825",
                    "-subj", "/CN=qrnqal",
                    "-addext", f"subjectAltName=IP:{ip},IP:127.0.0.1,DNS:localhost",
                ],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        except (OSError, subprocess.CalledProcessError):
            return False
    with open(IPF, "w") as f:
        f.write(ip)
    return True


class Handler(http.server.SimpleHTTPRequestHandler):
    def send_html(self, body, code=200):
        self.send_response(code)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = self.path.split("?")[0].split("#")[0]
        if path in ("/", "/index.html"):
            if os.path.exists("app.html"):
                return self.send_html(offline_html("app.html"))
            return self.send_html(HOME.encode("utf-8"))
        if path in ROUTES:
            if not os.path.exists(ROUTES[path]):
                return self.send_html(("الملف %s مش موجود في الفولدر" % ROUTES[path]).encode("utf-8"), 404)
            return self.send_html(offline_html(ROUTES[path]))
        # ما نعرضش ملفات الشهادة أو السكربتات
        if path.lower().endswith((".pem", ".ip", ".py")):
            return self.send_html(b"Not found", 404)
        return super().do_GET()

    def log_message(self, *a):
        pass


def main():
    check_pages()
    ensure_libs()
    local = len(sys.argv) > 1 and sys.argv[1].lower() in ("local", "localhost")

    if local:
        httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 8000), Handler)
        print("\nشغّال. افتح في متصفح الموبايل:\n  http://localhost:8000\n")
        print("(الكاميرا بتشتغل على localhost من غير شهادة)\nوقف السيرفر: Ctrl+C\n")
    else:
        ip = lan_ip()
        if not make_cert(ip):
            sys.exit(
                "ماقدرتش أعمل شهادة HTTPS. نزّل المكتبة وجرب تاني:\n"
                "  pip install cryptography"
            )
        httpd = http.server.ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(CERT, KEY)
        httpd.socket = ctx.wrap_socket(httpd.socket, server_side=True)
        print("\nشغّال. على الموبايل (نفس الواي فاي) افتح:\n")
        print(f"  https://{ip}:{PORT}\n")
        print("هيظهر تحذير أمان -> متقدم -> متابعة (مرة واحدة)، وبعدها الكاميرا تشتغل.")
        print("وقف السيرفر: Ctrl+C\n")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nتم الإيقاف.")


if __name__ == "__main__":
    main()
