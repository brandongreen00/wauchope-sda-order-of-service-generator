# Order of Service generator

The Order of Service generator for Wauchope SDA church. Two copies: the public one on GitHub Pages, and a private one at brandongreen.app/order-of-service-generator that fills itself in from emails, on Cloudflare's free tier.

## This repo is public
- Never commit a secret, a real email, a forwarding address, or a church member's details. Real samples stay in the git-ignored test/fixtures-private/ folder.
- Commit with the owner's GitHub no-reply address, not a personal email. Check `git config user.email` in any new worktree or clone.
- Merging to main publishes the public site. Ask before merging, and before deploying the Cloudflare Worker.
- Open the app's private routes only once Cloudflare Access is protecting them.

## Working here
- Use a git worktree of your own.
