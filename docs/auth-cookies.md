# Staff auth cookies

This page covers the cookies, environment variables and key rotation for the staff auth API. The contract is in [`docs/openapi/staff-auth.yaml`](openapi/staff-auth.yaml).

## Cookie table

| Cookie                                     | Flags                                 | Path                 | Max-Age                                                                                                      | Purpose                                                                                  |
| ------------------------------------------ | ------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `bp_s_at` (`__Host-bp_s_at` in production) | HttpOnly; Secure; SameSite=Lax        | `/`                  | 900 (STAFF_ACCESS_TTL_SECONDS)                                                                               | Short-lived access token, sent on every API call                                         |
| `bp_s_rt`                                  | HttpOnly; Secure; SameSite=Strict     | `/api/v1/staff/auth` | 43200 (panel, STAFF_REFRESH_TTL_SECONDS) or 604800 (remembered device, STAFF_REMEMBERED_REFRESH_TTL_SECONDS) | Opaque refresh token. Only sent to the auth routes                                       |
| `bp_csrf` (`__Host-bp_csrf` in production) | not HttpOnly; Secure; SameSite=Strict | `/`                  | Same as `bp_s_rt` for the same session                                                                       | Double-submit CSRF value. JavaScript reads it and echoes it in the `X-CSRF-Token` header |

`bp_csrf` must be readable by the front end, so it is the only one of the three that is not HttpOnly. The access and refresh cookies are never readable from JavaScript.

The Secure flag on every cookie comes from `COOKIE_SECURE`, which defaults to `true`. Set it to `false` only through an explicit environment variable. It must never be false by default.

## `__Host-` prefix rules

Browsers accept a cookie name starting with `__Host-` only when all of these hold:

- the cookie has the `Secure` attribute;
- `Path` is `/`;
- there is no `Domain` attribute.

This is why `bp_s_at` and `bp_csrf` get the `__Host-` prefix in production. Their path is `/`, so they meet the rules. `bp_s_rt` has Path `/api/v1/staff/auth`, which breaks the rule, so it keeps the plain name and is protected by its narrow path and SameSite=Strict instead.

`COOKIE_NAME_PREFIX` controls the prefix. It defaults to `__Host-` when the environment is production and to an empty string otherwise. The OpenAPI security scheme names follow the same rule.

## Flow: login, me, refresh, logout

1. **Login.** `POST /api/v1/staff/auth/login` with email and password (plus `remember_device` if the device should be remembered). On success the server sets `bp_s_at`, `bp_s_rt` and `bp_csrf`. The response body is the staff session, sent with `Cache-Control: no-store`.
2. **Me.** `GET /api/v1/staff/auth/me` sends `bp_s_at` automatically. It returns the staff member, role and permissions with `Cache-Control: no-store`.
3. **Refresh.** Before or after `bp_s_at` expires, `POST /api/v1/staff/auth/refresh` sends `bp_s_rt` and the `X-CSRF-Token` header. The server rotates the refresh token, sets new `bp_s_at` and `bp_s_rt` cookies, and marks the old refresh token as used. If an already-used token comes back, the whole family is revoked and the response is `refresh_reuse` (401). The user must log in again.
4. **Logout.** `POST /api/v1/staff/auth/logout` with the CSRF header clears the three cookies and revokes the current session. Add `?all=true` to revoke every session of the staff member.

Refresh tokens are opaque random strings. The database stores only their SHA-256 hash (`identity_refresh_tokens.token_hash`). Access tokens are JWTs signed with the keys below.

## Environment variables

| Variable                               | Default                                 | Notes                                                                                          |
| -------------------------------------- | --------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `JWT_SIGNING_KEYS`                     | none (required)                         | Comma-separated `kid:secret` list. Holds every key that may still verify an access token       |
| `JWT_ACTIVE_KID`                       | none (required)                         | The `kid` used to sign new access tokens. Must be in `JWT_SIGNING_KEYS`                        |
| `STAFF_ACCESS_TTL_SECONDS`             | `900`                                   | Access token lifetime                                                                          |
| `STAFF_REFRESH_TTL_SECONDS`            | `43200`                                 | Panel refresh token lifetime                                                                   |
| `STAFF_REMEMBERED_REFRESH_TTL_SECONDS` | `604800`                                | Fixed lifetime of a session opened from a remembered device (7 days). Refresh never extends it |
| `COOKIE_SECURE`                        | `true`                                  | `false` only with an explicit setting, never by default                                        |
| `COOKIE_NAME_PREFIX`                   | `__Host-` in production, `""` otherwise | Prefix for all three cookie names                                                              |
| `CSRF_ALLOWED_ORIGINS`                 | none                                    | Comma-separated origins allowed to call mutating routes                                        |
| `JWT_ISSUER`                           | `bar-praza-api`                         | Expected `iss` claim                                                                           |
| `JWT_AUDIENCE_STAFF`                   | `staff`                                 | Expected `aud` claim for staff access tokens                                                   |
| `JWT_CLOCK_SKEW_SECONDS`               | `30`                                    | Leeway applied to `exp` and `nbf` checks                                                       |

## Key rotation

Access tokens are signed with one key at a time, and each token carries its `kid` in the header. Rotate keys as follows:

1. Generate the new key. Append it to `JWT_SIGNING_KEYS`, keeping the old key in the list.
2. Set `JWT_ACTIVE_KID` to the new key's `kid`. Deploy.
3. Wait at least the maximum access token lifetime, `STAFF_ACCESS_TTL_SECONDS` (900 seconds, 15 minutes). After that, no token signed with the old key is still valid.
4. Remove the old key from `JWT_SIGNING_KEYS`. Deploy.

Refresh tokens are opaque and are not signed with these keys, so rotation does not affect them and does not log anyone out.
