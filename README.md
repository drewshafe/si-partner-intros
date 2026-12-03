# Partner Intros

A one-page board for tracking partner intros (Passport and any future partner).
The Google Sheet is still the database — this page just makes it faster to work.

- **Board** grouped by status: Requested → Approved → Intro Sent → Meeting Held → Re-Intro → Won / Dead
- **Two directions:** *We intro → partner* and *Partner intros → us*
- **Add from opt-in list:** pulls from the `SI Pre Opted List_FULL` tab, hides anyone already on the board
- **Copy intro email + mark sent:** fills your template, copies it, sets status and intro date
- **Sync from HubSpot** (in each intro): finds the deal by company name, lets you pick the contact, and fills Contact, Title, Email, Owner and Deal Stage
- **Drag cards** between columns to change status
- **Stats:** active intros, intros sent this month, meetings held, gift cards owed

No data lives in this repo. With no connection set, the page shows made-up demo data.

## Sheet layout

Everything reads and writes the **Intros** tab:

| ID | Partner | Direction | Company | Contact | Title | Source | Status | Intro Date | Gift Card | Owner | Notes (ShipInsure) | Notes (Partner) | Updated | Email | HubSpot Deal ID | Deal Stage |

Logan can keep editing the sheet directly; the board picks up changes on Refresh.

## One-time setup (about 5 minutes)

1. Open the **Drew//Logan | Partner Intros** sheet → **Extensions → Apps Script**.
2. Replace the contents of `Code.gs` with [`apps-script/Code.gs`](apps-script/Code.gs). Save.
3. **Project Settings (gear) → Script properties → Add**: `TOKEN` = a long random string.
4. **Deploy → New deployment → Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
   - Deploy, approve the Google permissions prompt, copy the **Web app URL**.
5. Open the board → **Settings** → paste the URL and the token → Save.

### HubSpot sync (optional)

1. HubSpot → **Settings → Integrations → Private Apps → Create a private app**.
   Scopes: `crm.objects.deals.read`, `crm.objects.contacts.read`, `crm.objects.owners.read`.
2. Copy its access token → in Apps Script **Script properties** add `HUBSPOT_TOKEN` = that token.
3. Deploy a new version (Manage deployments → Edit → New version).

The token stays in Apps Script; the board never sees it. Sync fills the form only — nothing is saved until you click **Save**.

Anyone who uses the board needs the URL **and** the token; share them directly, not in this repo.
After editing `Code.gs`, use **Deploy → Manage deployments → Edit → New version** so the URL stays the same.
