# Mail

The API sends mail through `src/mail/mailer.ts`. Code depends only on the `Mailer` interface, so a provider can be swapped without touching callers.

## Development

`compose.yaml` runs **Mailpit**, a fake mail server. It accepts every message over SMTP and never delivers it.

- Web UI: http://127.0.0.1:8025 (published to the host only)
- SMTP: `mailpit:1025` on the compose network. The API reaches it through `MAIL_SMTP_HOST` and `MAIL_SMTP_PORT`, which compose sets.

## Settings

| Variable           | Default                | Notes                                                      |
| ------------------ | ---------------------- | ---------------------------------------------------------- |
| `MAIL_SMTP_HOST`   | `localhost`            | Compose sets `mailpit` for the API.                        |
| `MAIL_SMTP_PORT`   | `1025`                 | Mailpit's SMTP port.                                       |
| `MAIL_SMTP_SECURE` | `false`                | `true` or `false` only. Use `true` for implicit TLS (465). |
| `MAIL_FROM`        | `no-reply@praza.local` | Must be an email address.                                  |

## Production (planned)

Add a provider such as Postmark as another `Mailer` implementation. Select it in `createMailerFromEnv` from a `MAIL_PROVIDER` setting. Nothing else changes for callers.
