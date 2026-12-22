# Roadmap

This is what is being worked on and what is deliberately not, in the order the gaps would be closed. Nothing here is dated, because a date this project cannot keep is worse than no date. Nothing here is marked done: the changelog is the record of what shipped.

The list is short on purpose. OpenCandle is a self-hosted charting page, not a platform, and most of what a platform adds would make it a worse version of what it is.

## Now

The next release is about the rough edges a new user hits in the first ten minutes.

- [ ] A mobile layout: the sidebar collapses today, but the chart, the tool rail and the order buttons do not reflow for a phone
- [ ] Linked crosshair and synchronised zoom across the four panes
- [ ] A saved-drawings export that can be re-imported on another machine, so a layout is not trapped in one browser profile
- [ ] A second pass on the token security panel's chain coverage, and a clear "not checkable" state for tokens with no pair

## Next

- [ ] Parallel channels and pitchforks in the drawing rail
- [ ] More aggregate-trade history for tick replay, from a provider that actually serves it
- [ ] Optional authentication for people who want to bind the server to a LAN address instead of loopback
- [ ] A published package, so install is one command instead of a clone

## Later, if it earns its place

- [ ] A second locale for the interface itself (the README is in seven languages; the UI is English and Arabic)
- [ ] Workspace-level persistence behind an opt-in flag, with the file you can read and back up
- [ ] A plugin surface for indicators, if the script runner stops being enough for real users

## Not planned

Saying no is part of the roadmap.

- **Real order placement.** The paper ledger is the point. Connecting an exchange would turn a safe tool into one that can lose money on a bug.
- **Accounts, cloud sync or a hosted version.** The app is a file you run. There is no server of ours to lose your data.
- **Telemetry and analytics.** Nothing about your usage leaves the machine.
- **A Pine Script-compatible language.** The script runner is deliberately small; a full language is a different project.
- **A community Discord, forum or mailing list.** There is none today, and this roadmap does not promise one. Issues are the channel.
- **Paid tiers or a hosted SaaS.** MIT, no revenue attached.

## How a request reaches this list

Open an issue. A request that names the problem it solves, and what you tried instead, is easier to place on the roadmap than a feature name. Changes that keep the zero-dependency rule and come with a test move fastest; see [CONTRIBUTING.md](CONTRIBUTING.md).
