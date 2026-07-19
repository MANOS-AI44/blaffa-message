# Blaffa Message

Messagerie clients unifiée — les messages WhatsApp et Telegram de tes clients arrivent dans une seule interface, accessible de partout, et tes réponses repartent vers leur application d'origine.

## Architecture

- **Interface web** (`index.html`) : application une-page, mobile d'abord, installable sur l'écran d'accueil (PWA). Hébergeable sur GitHub Pages, Netlify, Railway ou n'importe quel hébergement statique.
- **Supabase** (projet `blaffa-message`) : base de données PostgreSQL (contacts, conversations, messages), authentification de l'équipe, temps réel, et edge functions :
  - `telegram-webhook` — reçoit les messages Telegram (Bot API)
  - `whatsapp-webhook` — reçoit les messages WhatsApp (Cloud API Meta) + accusés de livraison/lecture
  - `send-message` — envoie les réponses vers le bon canal (réservé aux utilisateurs connectés)
  - `admin-users` — création des comptes de l'équipe (admin uniquement)

Le code source des edge functions est dans `supabase/functions/`.

## Configuration (table `app_config`)

| Clé | Rôle |
|---|---|
| `tg_bot_token` | Jeton du bot Telegram (via @BotFather) |
| `tg_webhook_secret` | Secret de vérification du webhook Telegram |
| `wa_access_token` | Jeton d'accès WhatsApp Cloud API |
| `wa_phone_number_id` | ID du numéro WhatsApp Business |
| `wa_verify_token` | Jeton de vérification du webhook Meta |

## Branchement des canaux

**Telegram** : créer un bot via @BotFather, enregistrer le jeton dans `app_config`, puis appeler `setWebhook` vers `https://<projet>.supabase.co/functions/v1/telegram-webhook` avec le `secret_token`.

**WhatsApp** : dans Meta for Developers, configurer le webhook vers `https://<projet>.supabase.co/functions/v1/whatsapp-webhook` avec le `wa_verify_token`, puis s'abonner au champ `messages`.
