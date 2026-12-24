# PTPL Command Centre

One private page for bills, renewals, payments, cloud costs, code security and clients. It runs free on GitHub Pages.

## Deploy

You need [Node 20 or newer](https://nodejs.org), [git](https://git-scm.com) and the [GitHub CLI](https://cli.github.com).

```
gh auth login --scopes repo,workflow
npm run setup
```

Sign in with the company GitHub account. Setup creates the repository, shows you a passphrase, turns on GitHub Pages, asks for each API key and prints the address of the site. Run it in an ordinary terminal, not inside Claude Code, because it asks for secrets.

To look at it first with invented data, run `npm run demo` and unlock with `demo`.

## Commands

| Command | What it does |
| --- | --- |
| `npm run connect` | Add or replace API keys. Name services to do only those: `npm run connect razorpay claude` |
| `npm run usage` | Record Claude Code token usage from this computer |
| `npm run connect claude` | Turn on the daily job: Claude usage, renewal date and Claude's plan |
| `npm run rotate` | Replace the passphrase, for example when someone leaves |
| `npm test` | Run the tests |

`npm run connect claude` turns on a daily job on a Mac, at 9 pm or when it next wakes. macOS blocks background jobs from Downloads and Documents, so the job runs from a copy in `~/Library/Application Support/ptpl-command-centre`, which also holds the passphrase, readable only by your user. To turn it off, delete `~/Library/LaunchAgents/tech.polysia.command-centre.usage.plist` and that folder, then log out and in.

On Linux, run `crontab -e` and add this line with your own paths:

```
0 21 * * * cd /path/to/ptpl-command-centre && /path/to/node scripts/claude-usage.mjs
```

## The CEO page

It opens first and answers three questions: are we okay, what changed, and what must I decide? Tap any number to see its source, age and working.

- **Verdict.** The first rule that matches wins. *Not okay*: a leaked secret, an open critical vulnerability, a bill more than 7 days late, or under 3 months of cash. *Can't say yet*: no cash figure, or GitHub or Razorpay is missing, failing or more than 48 hours old. *On track, but*: a decision is waiting. *On track*: none of these.
- **Decisions.** Security first, then late or expiring payments, then revenue. "Assign to CTO" hides an item until its deadline. It sends no message.
- **Cash.** Type in the bank balance with its date. Months left is cash divided by monthly spend, as if no money comes in. Add salaries and rent as bills, or it will look too good.
- **INR and USD** stay apart until you enter an exchange rate.
- **History.** Each sync saves one encrypted row a day. Trend lines appear after three days. A failed source is left blank, not zero.
- **Print** makes one A4 page. Paper and PDFs are not encrypted.
- **Search** opens with Ctrl+K or Cmd+K. It never looks in the vault.

The rules and limits are at the top of `site/ceo.js`.

## Where each number comes from

| Item | Source | Key |
| --- | --- | --- |
| Client leads | Freelancer.com and Hacker News "Who is hiring" | None |
| LinkedIn | Search links only. LinkedIn has no API for this | None |
| AWS cost, forecast, free tier, credits | AWS Cost Explorer and Free Tier | IAM user with `docs/aws-policy.json` |
| Payments and settlements | Razorpay API, read by the 9 pm job on your Mac because Razorpay's IP whitelist blocks GitHub | Key ID and secret, kept in the Mac's Keychain |
| Hostinger expiry | Hostinger API | API token |
| Vulnerabilities, leaked secrets | GitHub Dependabot, code and secret scanning | Read-only fine-grained token |
| Cash, bank transfers, exchange rate | Typed in on the Money page | None |
| Claude tokens | Claude Code logs on your computer | None |
| Claude renewal date | Worked out from the plan's start date in Claude Code's settings, using the bill's "Repeats" setting. A date you type in wins. The price is typed in | None |
| Airtel bill | Typed in once, then "Mark paid" moves the date on. Airtel has no public API for this | None |

The sync runs daily just before 7 am in India. AWS charges $0.01 for each Cost Explorer request, so expect about $0.60 a month.

## Claude's plan

The daily job on your Mac asks Claude Code who to contact and which clients suit each of the next six months. It uses your Claude plan, not an API key. It sends the public leads, your open clients (name, stage, value, follow-up) and your goals. Claude gets no tools, and only answers that match a real lead or client are kept.

## Account risk

This page combines your data with each service's published rules, listed in `site/account-risk.js`. Items it cannot see, such as KYC, are for you to confirm every 90 days. It is not a compliance audit.

To add accounts without typing them on the site, put them in `private/company.json`, which is never published, and run `npm run connect`.

## Who can open it

The page is public but shows nothing without the passphrase. Once a phone code is set up, a new device also needs a code from your authenticator app. The page enforces that rule, so someone technical who has the passphrase could still decrypt the company files themselves. The passphrase is the real lock. The vault is never uploaded; its phrase encrypts it, and the page asks for a phone code before showing, copying or editing anything in it.

If you lose the phone, add the setup key you saved to a new authenticator app.

## Security

- The repository and site are public. Company data is encrypted with AES-256-GCM before it is published, under a random 120-bit passphrase. Without the passphrase, visitors see only the code, file sizes and update times.
- API keys live in GitHub's encrypted secrets. They are never in the code, the site or the logs.
- The vault is separate. It is encrypted with its own phrase and stays in one browser. It is never uploaded.
- Everyone with the passphrase sees everything except the vault. There are no separate roles.
- `private/` and `.passphrase` hold readable data and are never committed. Setup stops if they are about to be.
- Old versions stay in the git history. If the passphrase leaks, run `npm run rotate` and also replace the API keys.
- Anyone with write access to the repository could change the page to capture the passphrase. Keep 2FA on and do not add collaborators you would not trust with the data.
- Hostinger and Razorpay keys can do more than read. Rotate them every 90 days.
