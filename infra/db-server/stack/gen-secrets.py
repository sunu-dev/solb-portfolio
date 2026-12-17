# 서버 안에서 한 번만 실행: 비밀값을 만들어 .env에 쓴다(화면에 출력하지 않음).
import base64, hashlib, hmac, json, os, secrets, sys, time
path = sys.argv[1]
if os.path.exists(path):
    print("이미 있음 — 덮어쓰지 않음"); sys.exit(0)
b64 = lambda b: base64.urlsafe_b64encode(b).rstrip(b"=").decode()
jwt_secret = secrets.token_urlsafe(48)
def jwt(role):
    now = int(time.time())
    head = b64(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode())
    body = b64(json.dumps({"role": role, "iss": "supabase", "iat": now, "exp": now + 10 * 365 * 86400}, separators=(",", ":")).encode())
    sig = b64(hmac.new(jwt_secret.encode(), f"{head}.{body}".encode(), hashlib.sha256).digest())
    return f"{head}.{body}.{sig}"
lines = {
    "POSTGRES_PASSWORD": secrets.token_hex(32),
    "JWT_SECRET": jwt_secret,
    "JWT_EXPIRY": "3600",
    "ANON_KEY": jwt("anon"),
    "SERVICE_ROLE_KEY": jwt("service_role"),
    "API_EXTERNAL_URL": "http://127.0.0.1:8000/auth/v1",
    "SITE_URL": "https://joobi.kr",
    "ADDITIONAL_REDIRECT_URLS": "https://joobi.kr/**,https://www.joobi.kr/**",
    "KAKAO_ENABLED": "false",
}
fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
with os.fdopen(fd, "w") as f:
    f.write("".join(f"{k}={v}\n" for k, v in lines.items()))
print("만듦:", ", ".join(lines))
