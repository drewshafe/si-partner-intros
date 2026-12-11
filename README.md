# Partner Intros

One board per partner (Passport, Hawke, AfterShip, Faver, DigitalGenius) that reads and writes
**each partner's own intro sheet in its existing format**. The MAIN BUILD hub keeps pulling from
those sheets with IMPORTRANGE, so nothing about the hub changes.

- **Partner links, no login.** Each partner gets a private link (`…/#k=KEY`) that only opens their own intros.
- **Board** by stage: To do → Intro made → Demo → Live (→ No go). Cards keep the sheet's exact status (e.g. `Demo — Met, Please Re-Intro`). Dragging a card sets the matching status from the sheet's dropdown.
- **Two directions:** ShipInsure → partner, and partner → ShipInsure.
- **ShipInsure-only extras** (admin key): partner switcher, *Add from opt-in list*, *Sync from HubSpot* (fills Contact and Position, shows the deal stage and link), *Copy intro email + mark made*, and the partner links.

No data lives in this repo. With no key set, the page shows made-up demo data.

## What it writes where

| Partner | Sheet layout | Board reads |
|---|---|---|
| Passport | Logan's sheet: `Passport Wishlist Sync` (manual rows above the `[above = …]` marker), `ShipInsure Wishlist Sync`, `SI Pre Opted List_FULL` | ShipInsure → Passport = manual wishlist rows + opt-in rows with **In Wishlist?** ticked. Passport → ShipInsure = `ShipInsure Wishlist Sync`. *Add from opt-in list* ticks **In Wishlist?**, which feeds Logan's automated wishlist. |
| Hawke, AfterShip, Faver, DigitalGenius | One tab with three stacked blocks, each starting with a `Company` header row | Block 1 = partner → ShipInsure, block 2 = ShipInsure → partner, block 3 = opt-in list (on the board once it has a status or intro date). |

Columns are matched by header name, so `Notes`, `Notes (Drew)`, `Notes (Logan)`, `Intro Made` (checkbox) and `Intro Made Date` all work. Tab names and block order live in `PARTNERS` at the top of `Code.gs`. Sheet IDs are `SHEET_ID` placeholders here; keep the real ones out of git.

## One-time setup

1. Go to [script.google.com](https://script.google.com) → **New project** (a standalone script, signed in as the account that can edit all partner sheets).
2. Paste [`apps-script/Code.gs`](apps-script/Code.gs) into `Code.gs` and fill in each `SHEET_ID`. Save.
3. Pick **makeKeys** in the function menu → **Run** → approve permissions. This creates your admin key and one key per partner.
4. **Deploy → New deployment → Web app** → Execute as **Me**, Who has access **Anyone** → copy the Web app URL.
5. Open the board → **Settings** → paste the URL and your admin key (from the makeKeys log) → Save. Reopen Settings to get every partner's link, then send each partner their own.

`DEFAULT_API_URL` in `index.html` points at the deployed web app, so partner links only carry a key. If you ever create a new deployment (not a new version), update it there.

### HubSpot sync (optional)

1. HubSpot → **Settings → Integrations → Private Apps → Create**. Scopes: `crm.objects.deals.read`, `crm.objects.contacts.read`, `crm.objects.owners.read`.
2. In Apps Script **Project Settings → Script properties**, add `HUBSPOT_TOKEN`.

Keys and tokens stay in Script properties, never in this repo. Anyone with a partner link can edit that partner's intros; to revoke every link, run **makeKeys** again.
After editing `Code.gs`, use **Deploy → Manage deployments → Edit → New version** so the URL stays the same.
