# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in **MotionCopy**, please **do not** disclose it in a public GitHub Issue before it has been addressed.

Instead, please report it privately via **GitHub Security Advisories** ("Report a vulnerability" under the repository's **Security** tab), including:
- Affected component or endpoint
- Reproduction steps or proof of concept
- Potential impact and any suggested remediation

We aim to acknowledge reports within 72 hours and provide a fix or mitigation plan promptly.

---

## Production Deployment Hardening Checklist

When deploying MotionCopy on a public network, always review the following settings:

1. **Disable Public Admin Bootstrap**: Set `ALLOW_PUBLIC_ADMIN_BOOTSTRAP=false` and pre-configure `SEED_ADMIN_PASSWORD` (with a strong password) so the first public visitor cannot register as `admin`.
2. **Set a Strong `JWT_SECRET`**: Provide at least 32+ bytes of cryptographically random entropy via environment variables rather than relying on the local fallback file.
3. **Restrict `CORS_ORIGINS`**: Set `CORS_ORIGINS` strictly to your trusted frontend domain(s) (never `*` with credentials enabled).
4. **Use HTTPS & Reverse Proxy**: Terminate TLS at Nginx / Caddy / Cloudflare and add rate limiting on `/api/v1/auth/login`, `/api/v1/auth/register`, and `/api/v1/workbench/upload`.
5. **Never Commit Secrets**: Keep `.env`, `backend/.env`, `backend/data/.jwt_secret`, and `backend/data/*.db` strictly out of version control.
