# Cloudflare setup

## Part 1: email

This sets up a private mailbox address that only the app reads. Nothing here is published, and the address is never written in the repo or in chat.

### 1. Give the PC access to Cloudflare

Pick one.

- **Easiest:** on the PC, open a terminal in the project folder and run `npx wrangler login`. Sign in to Cloudflare in the browser tab that opens. Done once.
- **Or an API token:** Cloudflare dashboard, My Profile, API Tokens, Create Token, use the "Edit Cloudflare Workers" template. Limit it to this account and the brandongreen.app zone. Save it on the PC in the file `%USERPROFILE%\.oos-cloudflare.env` as one line: `CLOUDFLARE_API_TOKEN=` followed by the token. Never paste the token in chat or put it in the repo.

### 2. What the agent does next

You do not need to do any of this. The agent will:

1. Create the KV namespace (the small storage the Worker writes to).
2. Deploy the spike Worker, named order-of-service.
3. Set the two secrets, INBOUND_ADDRESS and OWNER_ADDRESS.
4. Make the random address and give it to you (in the terminal only).

### 3. Cloudflare dashboard

1. Open the brandongreen.app zone, then Email, then Email Routing.
2. Click enable. It adds MX and SPF records; nothing else uses mail on this domain today.
3. Destination addresses: add your Gmail address. Open the verification email in Gmail and click the link.
4. Routing rules: Create address. Custom address = the random address the agent gave you.
5. Action = "Send to a Worker", then choose order-of-service.
6. Catch-all address: set it to Drop.

### 4. Gmail

1. Gmail, Settings, See all settings, Forwarding and POP/IMAP.
2. Add a forwarding address: the random address.
3. Gmail sends a confirmation to it. The Worker passes it on to your Gmail. Click the link in that email.
4. Create a filter: From = the bulletin sender OR the pastor's address. Choose "Forward it to" the random address. Leave "Keep Gmail's copy" as it is.

### 5. Send the samples

Forward the latest bulletin and the pastor's latest worship email by hand, each twice:

1. Once normally.
2. Once with "Forward as attachment".

### 6. Tell the agent "sent"

The agent reads the logs and fills in the findings below.

### Findings (the agent fills this in)

- Authentication-Results seen, per class (bulletin, pastor, forwarded by you):
  - _pending_
- Signing domains (header.d):
  - _pending_
- CPU time per message:
  - _pending_
- Decision-gate outcome:
  - _pending_

### If the address ever leaks

1. Ask the agent for a new random address.
2. In Gmail, remove the old forwarding address, add the new one (confirm it as in step 4), and edit the filter to forward to the new one.
3. The agent updates the INBOUND_ADDRESS secret on the Worker.
4. In Cloudflare, Email Routing, delete the old routing rule and add one for the new address (same Worker action).
